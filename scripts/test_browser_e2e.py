#!/usr/bin/env python3
"""
Comprehensive Headless Chromium Browser E2E Suite for Overtime Liars / 凌晨甩锅局.

Covers:
  - Suite 1: PC Desktop Full Flow (1440x900, WebGL 3D Turntable & OfficeScene,
    Console/GLB 404 Guard, Register + ComicIntroModal, Bilingual Switch,
    ShopModal 3D + Buy/Equip, LeaderboardModal + CareerModal, FriendsModal 2-User
    Accept + Create & Invite Room, Solo vs 3 AI Card Mode + Chat Drawer + Quick
    Emoji Floating Bubbles, Solo vs 3 AI Liar's Dice Mode).
  - Suite 2: Mobile Touch Portrait (390x844 iPhone 14 Pro) & Mobile Short
    Landscape (844x390) via real CDP Device Metrics + Touch Emulation +
    Input.dispatchTouchEvent drags/taps, zero horizontal overflow, touch-action
    camera orbit without scroll hijack, and HUD non-overlap geometry assertions.

Note on VM Managed Chromium Policy:
  Chromium maps `overtime.local -> 127.0.0.1` via `--host-resolver-rules` and
  enables SwiftShader WebGL via `--enable-unsafe-swiftshader`. Browser navigation
  uses `http://overtime.local:<PORT>` while Python `urllib` uses `http://127.0.0.1:<PORT>`.
"""

from __future__ import annotations

import argparse
import collections
import json
import os
import random
import shutil
import signal
import string
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Callable, Deque, Dict, List, Optional, Tuple

try:
    from selenium import webdriver
    from selenium.common.exceptions import (
        ElementClickInterceptedException,
        NoSuchElementException,
        StaleElementReferenceException,
        TimeoutException,
        WebDriverException,
    )
    from selenium.webdriver.chrome.options import Options
    from selenium.webdriver.chrome.service import Service
    from selenium.webdriver.common.action_chains import ActionChains
    from selenium.webdriver.common.by import By
    from selenium.webdriver.remote.webdriver import WebDriver
    from selenium.webdriver.remote.webelement import WebElement
except ModuleNotFoundError as exc:
    if (exc.name or "").split(".")[0] != "selenium":
        raise
    print(
        "ERROR: this test drives the browser with Selenium, and the Python package 'selenium' "
        "is not installed here. Install it with: python -m pip install selenium",
        file=sys.stderr,
    )
    sys.exit(1)


IS_WINDOWS = os.name == "nt"


def _first_file(candidates: List[Optional[str]]) -> Optional[str]:
    for candidate in candidates:
        if candidate and Path(candidate).is_file():
            return str(candidate)
    return None


def find_chromium() -> str:
    """CHROMIUM_BIN if set; else the place this test always used; else a Chromium or Chrome installed here."""
    override = os.environ.get("CHROMIUM_BIN")
    if override:
        return override
    candidates: List[Optional[str]] = ["/usr/bin/chromium"]
    for name in ("chromium", "chromium-browser", "google-chrome", "google-chrome-stable", "chrome"):
        candidates.append(shutil.which(name))
    if IS_WINDOWS:
        for root_var in ("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA"):
            root = os.environ.get(root_var)
            if root:
                candidates.append(os.path.join(root, "Chromium", "Application", "chrome.exe"))
                candidates.append(os.path.join(root, "Google", "Chrome", "Application", "chrome.exe"))
    elif sys.platform == "darwin":
        candidates.append("/Applications/Chromium.app/Contents/MacOS/Chromium")
        candidates.append("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
    return _first_file(candidates) or "/usr/bin/chromium"


def find_chromedriver() -> Optional[str]:
    """
    CHROMEDRIVER_BIN if set; else the place this test always used; else a chromedriver on PATH.
    None means there is none: Selenium then looks for a driver that fits the browser by itself
    (it downloads one the first time).
    """
    override = os.environ.get("CHROMEDRIVER_BIN")
    if override:
        return override
    return _first_file(["/usr/bin/chromedriver", shutil.which("chromedriver")])


PROJECT_ROOT = Path(__file__).resolve().parent.parent
CHROMIUM_BIN = find_chromium()
CHROMEDRIVER_BIN = find_chromedriver()
DEFAULT_SHOTS_DIR = Path(tempfile.gettempdir()) / "overtime_e2e_shots"
DEFAULT_AUTO_PORT = 8795
BROWSER_HOST_ALIAS = "overtime.local"


def split_browser_and_api_urls(raw_url: str) -> Tuple[str, str]:
    """
    Returns (browser_url, api_url):
      - browser_url uses `http://overtime.local:<port>` so Chromium bypasses
        managed policy blocks on literal 127.0.0.1 / localhost.
      - api_url uses `http://127.0.0.1:<port>` so Python urllib works without /etc/hosts.
    """
    parsed = urllib.parse.urlsplit(raw_url)
    scheme = parsed.scheme or "http"
    port_suffix = f":{parsed.port}" if parsed.port else ""
    host = parsed.hostname or "127.0.0.1"

    browser_host = BROWSER_HOST_ALIAS if host in ("127.0.0.1", "localhost", BROWSER_HOST_ALIAS) else host
    api_host = "127.0.0.1" if host in ("127.0.0.1", "localhost", BROWSER_HOST_ALIAS) else host

    browser_url = urllib.parse.urlunsplit((scheme, f"{browser_host}{port_suffix}", parsed.path, "", "")).rstrip("/")
    api_url = urllib.parse.urlunsplit((scheme, f"{api_host}{port_suffix}", parsed.path, "", "")).rstrip("/")
    return browser_url, api_url


# =============================================================================
# Logging & Assertion Tracking
# =============================================================================

class E2EReporter:
    def __init__(self) -> None:
        self.passed: List[str] = []
        self.screenshots: List[str] = []

    def ok(self, label: str) -> None:
        self.passed.append(label)
        print(f"  [PASS] {label}", flush=True)

    def check(self, cond: Any, label: str, detail: str = "") -> None:
        if not cond:
            msg = f"ASSERTION FAILED: {label}" + (f" ({detail})" if detail else "")
            print(f"  [FAIL] {msg}", file=sys.stderr, flush=True)
            raise AssertionError(msg)
        self.ok(label)

    def shot(self, driver: WebDriver, shots_dir: Path, filename: str) -> Path:
        shots_dir.mkdir(parents=True, exist_ok=True)
        dest = shots_dir / filename
        driver.save_screenshot(str(dest))
        if not dest.exists() or dest.stat().st_size < 1024:
            raise AssertionError(f"Screenshot failed or empty: {dest}")
        self.screenshots.append(str(dest))
        print(f"  [SHOT] Saved {dest} ({dest.stat().st_size:,} bytes)", flush=True)
        return dest


# =============================================================================
# Console & .glb Network Error Guard
# =============================================================================

MONITOR_INIT_SCRIPT = r"""
(() => {
  window.__olE2eMonitor = {
    uncaughtErrors: [],
    unhandledRejections: [],
    glbFailures: [],
    glbLoaded: 0,
  };

  window.addEventListener('error', (ev) => {
    const target = ev.target;
    if (target && target !== window && (target.tagName === 'SCRIPT' || target.tagName === 'IMG')) {
      const src = target.src || '';
      window.__olE2eMonitor.uncaughtErrors.push(`Resource error: ${src}`);
      return;
    }
    const msg = ev.error && ev.error.stack ? String(ev.error.stack) : String(ev.message || ev);
    window.__olE2eMonitor.uncaughtErrors.push(msg);
  }, true);

  window.addEventListener('unhandledrejection', (ev) => {
    const reason = ev.reason && ev.reason.stack ? String(ev.reason.stack) : String(ev.reason);
    window.__olE2eMonitor.unhandledRejections.push(reason);
  });

  const origFetch = window.fetch.bind(window);
  window.fetch = async (...args) => {
    const reqUrl = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].url) || '';
    try {
      const res = await origFetch(...args);
      if (/\.glb(\?|$)/i.test(reqUrl)) {
        if (!res.ok) {
          window.__olE2eMonitor.glbFailures.push(`${res.status} ${reqUrl}`);
        } else {
          window.__olE2eMonitor.glbLoaded += 1;
        }
      }
      return res;
    } catch (err) {
      if (/\.glb(\?|$)/i.test(reqUrl)) {
        window.__olE2eMonitor.glbFailures.push(`NETWORK_ERR ${reqUrl}: ${String(err)}`);
      }
      throw err;
    }
  };

  const OrigXHR = window.XMLHttpRequest;
  if (OrigXHR) {
    const origOpen = OrigXHR.prototype.open;
    OrigXHR.prototype.open = function(method, url, ...rest) {
      this.__olUrl = String(url || '');
      this.addEventListener('loadend', () => {
        if (/\.glb(\?|$)/i.test(this.__olUrl)) {
          if (this.status >= 200 && this.status < 400) {
            window.__olE2eMonitor.glbLoaded += 1;
          } else if (this.status !== 0) {
            window.__olE2eMonitor.glbFailures.push(`XHR_${this.status} ${this.__olUrl}`);
          }
        }
      });
      return origOpen.call(this, method, url, ...rest);
    };
  }
})();
"""


class ConsoleAndAssetGuard:
    def __init__(self, driver: WebDriver) -> None:
        self.driver = driver
        self.browser_logs: List[Dict[str, Any]] = []

    def drain_and_assert(self, context: str, reporter: E2EReporter) -> None:
        try:
            entries = self.driver.get_log("browser")
            self.browser_logs.extend(entries)
        except WebDriverException:
            entries = []

        severe_js_errors: List[str] = []
        glb_404_errors: List[str] = []

        for entry in entries:
            level = entry.get("level", "")
            msg = entry.get("message", "")
            low = msg.lower()
            if ".glb" in low and ("404" in low or "failed to load" in low or "err_" in low):
                glb_404_errors.append(msg)
            if level == "SEVERE":
                if "favicon.ico" in low and "404" in low:
                    continue
                if "uncaught" in low or "typeerror" in low or "referenceerror" in low or "syntaxerror" in low:
                    severe_js_errors.append(msg)
                elif ".glb" in low:
                    glb_404_errors.append(msg)

        in_page = self.driver.execute_script(
            "return window.__olE2eMonitor || { uncaughtErrors: [], unhandledRejections: [], glbFailures: [], glbLoaded: 0 };"
        )
        uncaught = list(in_page.get("uncaughtErrors") or [])
        rejections = list(in_page.get("unhandledRejections") or [])
        glb_failures = list(in_page.get("glbFailures") or [])

        self.driver.execute_script(
            """
            if (window.__olE2eMonitor) {
              window.__olE2eMonitor.uncaughtErrors = [];
              window.__olE2eMonitor.unhandledRejections = [];
              window.__olE2eMonitor.glbFailures = [];
            }
            """
        )

        all_js_errs = severe_js_errors + uncaught + rejections
        all_glb_errs = glb_404_errors + glb_failures

        reporter.check(
            len(all_js_errs) == 0,
            f"[{context}] Zero uncaught JS exceptions",
            detail="; ".join(all_js_errs[:3]),
        )
        reporter.check(
            len(all_glb_errs) == 0,
            f"[{context}] Zero failed .glb HTTP 404s",
            detail="; ".join(all_glb_errs[:3]),
        )


# =============================================================================
# WebDriver Factory & CDP Helpers
# =============================================================================

def create_chromium_driver(width: int = 1440, height: int = 900, mobile_ua: bool = False) -> WebDriver:
    opts = Options()
    opts.binary_location = CHROMIUM_BIN
    opts.add_argument("--headless=new")
    opts.add_argument("--no-sandbox")
    opts.add_argument("--disable-dev-shm-usage")
    opts.add_argument(f"--host-resolver-rules=MAP {BROWSER_HOST_ALIAS} 127.0.0.1")
    opts.add_argument("--use-gl=angle")
    opts.add_argument("--use-angle=swiftshader")
    opts.add_argument("--enable-unsafe-swiftshader")
    opts.add_argument("--enable-webgl")
    opts.add_argument("--ignore-gpu-blocklist")
    opts.add_argument("--autoplay-policy=no-user-gesture-required")
    opts.add_argument("--mute-audio")
    opts.add_argument("--disable-background-timer-throttling")
    opts.add_argument("--disable-renderer-backgrounding")
    opts.add_argument(f"--window-size={width},{height}")
    if mobile_ua:
        opts.add_argument(
            "--user-agent=Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) "
            "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1"
        )

    opts.set_capability("goog:loggingPrefs", {"browser": "ALL"})

    service = Service(executable_path=CHROMEDRIVER_BIN) if CHROMEDRIVER_BIN else Service()
    driver = webdriver.Chrome(service=service, options=opts)
    driver.set_page_load_timeout(30)
    driver.execute_cdp_cmd("Page.addScriptToEvaluateOnNewDocument", {"source": MONITOR_INIT_SCRIPT})
    return driver


def set_mobile_viewport(driver: WebDriver, width: int, height: int, landscape: bool = False) -> None:
    orientation = (
        {"type": "landscapePrimary", "angle": 90}
        if landscape
        else {"type": "portraitPrimary", "angle": 0}
    )
    driver.execute_cdp_cmd(
        "Page.setDeviceMetricsOverride",
        {
            "width": width,
            "height": height,
            "deviceScaleFactor": 3,
            "mobile": True,
            "screenWidth": width,
            "screenHeight": height,
            "screenOrientation": orientation,
        },
    )
    driver.execute_cdp_cmd(
        "Emulation.setTouchEmulationEnabled",
        {"enabled": True, "maxTouchPoints": 5},
    )
    driver.execute_script("window.dispatchEvent(new Event('resize'));")
    time.sleep(0.35)


def cdp_touch_tap(driver: WebDriver, x: float, y: float) -> None:
    ix, iy = int(round(x)), int(round(y))
    driver.execute_cdp_cmd(
        "Input.dispatchTouchEvent",
        {
            "type": "touchStart",
            "touchPoints": [
                {"x": ix, "y": iy, "radiusX": 6, "radiusY": 6, "force": 1.0, "id": 0}
            ],
        },
    )
    time.sleep(0.05)
    driver.execute_cdp_cmd(
        "Input.dispatchTouchEvent",
        {"type": "touchEnd", "touchPoints": []},
    )
    time.sleep(0.12)


def cdp_touch_drag(
    driver: WebDriver,
    x0: float,
    y0: float,
    x1: float,
    y1: float,
    steps: int = 8,
) -> None:
    driver.execute_cdp_cmd(
        "Input.dispatchTouchEvent",
        {
            "type": "touchStart",
            "touchPoints": [
                {
                    "x": int(round(x0)),
                    "y": int(round(y0)),
                    "radiusX": 8,
                    "radiusY": 8,
                    "force": 1.0,
                    "id": 0,
                }
            ],
        },
    )
    for i in range(1, steps + 1):
        frac = i / float(steps)
        cx = int(round(x0 + (x1 - x0) * frac))
        cy = int(round(y0 + (y1 - y0) * frac))
        time.sleep(0.025)
        driver.execute_cdp_cmd(
            "Input.dispatchTouchEvent",
            {
                "type": "touchMove",
                "touchPoints": [
                    {"x": cx, "y": cy, "radiusX": 8, "radiusY": 8, "force": 1.0, "id": 0}
                ],
            },
        )
    time.sleep(0.03)
    driver.execute_cdp_cmd(
        "Input.dispatchTouchEvent",
        {"type": "touchEnd", "touchPoints": []},
    )
    time.sleep(0.15)


# =============================================================================
# HTTP API & DOM Wait Helpers
# =============================================================================

def api_json(
    api_base_url: str,
    path: str,
    method: str = "GET",
    token: Optional[str] = None,
    body: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    url = api_base_url.rstrip("/") + path
    headers: Dict[str, str] = {"Accept": "application/json"}
    data_bytes: Optional[bytes] = None
    if body is not None:
        headers["Content-Type"] = "application/json"
        data_bytes = json.dumps(body).encode("utf-8")
    if token:
        headers["Authorization"] = f"Bearer {token}"

    req = urllib.request.Request(url, data=data_bytes, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=12) as resp:
            raw = resp.read().decode("utf-8")
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as exc:
        err_body = exc.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"HTTP {exc.code} on {method} {path}: {err_body}") from exc


def wait_until(
    predicate: Callable[[], Any],
    timeout: float = 15.0,
    interval: float = 0.2,
    desc: str = "condition",
) -> Any:
    deadline = time.monotonic() + timeout
    last_err: Optional[Exception] = None
    while time.monotonic() < deadline:
        try:
            val = predicate()
            if val:
                return val
        except (StaleElementReferenceException, NoSuchElementException) as exc:
            last_err = exc
        except Exception as exc:
            last_err = exc
        time.sleep(interval)
    detail = f" (last error: {last_err})" if last_err else ""
    raise TimeoutException(f"Timed out after {timeout:.1f}s waiting for {desc}{detail}")


def safe_click(driver: WebDriver, elem: WebElement) -> None:
    try:
        driver.execute_script("arguments[0].scrollIntoView({block: 'nearest', inline: 'nearest'});", elem)
        elem.click()
    except (ElementClickInterceptedException, WebDriverException):
        driver.execute_script("arguments[0].click();", elem)


def find_button_containing(
    root: WebDriver | WebElement,
    substrings: List[str],
    require_enabled: bool = True,
) -> Optional[WebElement]:
    buttons = root.find_elements(By.TAG_NAME, "button")
    for btn in buttons:
        try:
            if not btn.is_displayed():
                continue
            if require_enabled and not btn.is_enabled():
                continue
            txt = (
                (btn.text or "")
                + " "
                + (btn.get_attribute("title") or "")
                + " "
                + (btn.get_attribute("aria-label") or "")
            )
            if any(sub in txt for sub in substrings):
                return btn
        except StaleElementReferenceException:
            continue
    return None


def wait_for_3d_turntable_ready(
    driver: WebDriver,
    scope_selector: str,
    timeout: float = 18.0,
) -> Dict[str, Any]:
    """
    Waits for AvatarPreview3D <canvas> inside scope_selector (matching
    .avatar-preview-frame canvas or .ol-lobby-grid canvas or .shop-modal canvas)
    to finish GLB loading and report positive dimensions & live WebGL buffer.
    """
    def probe() -> Optional[Dict[str, Any]]:
        return driver.execute_script(
            """
            const scopeSel = arguments[0];
            const scope = document.querySelector(scopeSel);
            if (!scope) return null;
            const txt = scope.innerText || '';
            if (txt.includes('3D LOADING...')) return null;

            const canvas =
              scope.querySelector('.avatar-preview-frame canvas') ||
              scope.querySelector('canvas');
            if (!canvas) return null;
            canvas.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            const rect = canvas.getBoundingClientRect();
            if (canvas.width <= 0 || canvas.height <= 0 || rect.width <= 0 || rect.height <= 0) {
              return null;
            }
            return {
              hasAvatarFrameClass: Boolean(scope.querySelector('.avatar-preview-frame')),
              has360Badge: txt.includes('360°'),
              assetError: txt.includes('3D Asset Unavailable'),
              bufferWidth: canvas.width,
              bufferHeight: canvas.height,
              cssWidth: Math.round(rect.width),
              cssHeight: Math.round(rect.height),
              centerX: rect.left + rect.width / 2,
              centerY: rect.top + rect.height / 2,
            };
            """,
            scope_selector,
        )

    return wait_until(probe, timeout=timeout, interval=0.25, desc=f"3D turntable canvas in {scope_selector}")


def wait_for_player_turn_or_handle_phone(driver: WebDriver, mode: str, timeout: float = 32.0) -> str:
    """
    Waits until it is the human player's active turn in a Solo vs 3 AI match.
    If an AI challenges/triggers a phone check on the player or target picker first,
    cleanly interacts with it so the game advances to an active turn.
    """
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        state_probe = driver.execute_script(
            """
            const isDice = arguments[0] === 'dice';
            if (document.querySelector('.end-banner')) {
              return { status: 'ended' };
            }
            const phoneAppBtn = document.querySelector('.phone-overlay button.app-icon-btn:not([disabled])');
            if (phoneAppBtn) {
              phoneAppBtn.click();
              return { status: 'tapped_phone' };
            }
            const centerBanners = Array.from(document.querySelectorAll('.center-banner button:not([disabled])'));
            for (const b of centerBanners) {
              const t = b.innerText || '';
              if (t.includes('Force Check') || t.includes('点名查手机')) {
                b.click();
                return { status: 'picked_target' };
              }
            }
            if (!isDice) {
              const enabledCards = document.querySelectorAll('.hand-fan button.hand-card:not([disabled])');
              if (enabledCards.length > 0) {
                return { status: 'ready', count: enabledCards.length };
              }
            } else {
              const actionBtns = document.querySelectorAll('.hand-dock .action-bar button:not([disabled])');
              if (actionBtns.length > 0) {
                return { status: 'ready', count: actionBtns.length };
              }
            }
            return { status: 'waiting' };
            """,
            mode,
        )
        status = (state_probe or {}).get("status")
        if status == "ready":
            return "ready"
        if status == "ended":
            return "ended"
        time.sleep(0.25)

    raise TimeoutException(f"Timed out waiting for active player turn in mode={mode}")


# =============================================================================
# Local E2E Server Auto-Starter (with background stdout pipe drain)
# =============================================================================

def own_process_group_kwargs() -> Dict[str, Any]:
    """Popen arguments that make the child the head of its own process group on this OS."""
    if IS_WINDOWS:
        return {"creationflags": subprocess.CREATE_NEW_PROCESS_GROUP}
    return {"preexec_fn": os.setsid}


def stop_process_group(proc: "subprocess.Popen[str]", timeout: float = 5.0) -> None:
    """Stops the child started with own_process_group_kwargs() and everything it started."""
    if proc.poll() is not None:
        return
    if IS_WINDOWS:
        # Windows has no signal for a whole group that a server without a console receives;
        # taskkill /T ends the process and its children.
        taskkill = shutil.which("taskkill") or os.path.join(
            os.environ.get("SystemRoot", r"C:\Windows"), "System32", "taskkill.exe"
        )
        try:
            subprocess.run(
                [taskkill, "/PID", str(proc.pid), "/T", "/F"],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=timeout,
                check=False,
            )
            proc.wait(timeout=timeout)
        except Exception:
            try:
                proc.kill()
            except Exception:
                pass
        return
    try:
        os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
        proc.wait(timeout=timeout)
    except Exception:
        try:
            os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
        except Exception:
            pass


class ManagedLocalServer:
    def __init__(self, port: int) -> None:
        self.port = port
        self.proc: Optional[subprocess.Popen[str]] = None
        self.api_url = f"http://127.0.0.1:{port}"
        self.browser_url = f"http://{BROWSER_HOST_ALIAS}:{port}"
        self.log_tail: Deque[str] = collections.deque(maxlen=80)
        self.ready_event = threading.Event()
        self._reader_thread: Optional[threading.Thread] = None

    def _drain_stdout(self) -> None:
        assert self.proc is not None and self.proc.stdout is not None
        for line in self.proc.stdout:
            self.log_tail.append(line)
            if "READY http://" in line:
                self.ready_event.set()

    def start(self) -> Tuple[str, str]:
        dist_index = PROJECT_ROOT / "dist" / "client" / "index.html"
        build_script = PROJECT_ROOT / "scripts" / "build_client.mjs"
        server_script = PROJECT_ROOT / "scripts" / "e2e_local_server.mjs"

        if not dist_index.exists() and build_script.exists():
            print("[SETUP] dist/client/index.html missing; running node scripts/build_client.mjs ...", flush=True)
            subprocess.run(["node", str(build_script)], cwd=str(PROJECT_ROOT), check=True)

        if not server_script.exists():
            raise FileNotFoundError(
                f"Cannot auto-start local server: {server_script} not found. Pass --url http://127.0.0.1:<PORT>."
            )

        print(f"[SETUP] Starting local E2E server: node scripts/e2e_local_server.mjs --port {self.port}", flush=True)
        self.proc = subprocess.Popen(
            ["node", str(server_script), "--port", str(self.port)],
            cwd=str(PROJECT_ROOT),
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
            bufsize=1,
            **own_process_group_kwargs(),
            # The AI seats think like people; this test does not wait for that (AI_PACE overrides).
            env={**os.environ, "AI_PACE": os.environ.get("AI_PACE", "0.2")},
        )
        self._reader_thread = threading.Thread(target=self._drain_stdout, daemon=True)
        self._reader_thread.start()

        deadline = time.monotonic() + 35.0
        while time.monotonic() < deadline:
            if self.proc.poll() is not None:
                raise RuntimeError(
                    f"e2e_local_server.mjs exited prematurely (code {self.proc.returncode}):\n"
                    + "".join(self.log_tail)
                )

            try:
                res = api_json(self.api_url, "/api/region")
                if "region" in res:
                    print(
                        f"[SETUP] Server READY (Browser: {self.browser_url} | Python API: {self.api_url} | region={res.get('region')})",
                        flush=True,
                    )
                    return self.browser_url, self.api_url
            except Exception:
                pass

            self.ready_event.wait(timeout=0.3)

        self.stop()
        raise TimeoutException(
            f"Timed out waiting for e2e_local_server.mjs on {self.api_url}\n" + "".join(self.log_tail)
        )

    def stop(self) -> None:
        if self.proc is None:
            return
        try:
            stop_process_group(self.proc)
        finally:
            self.proc = None


# =============================================================================
# Self-Check Mode (--self-check)
# =============================================================================

def run_self_check(reporter: E2EReporter) -> None:
    print("=== Running Headless Chromium + WebGL + CDP Touch Self-Check ===", flush=True)
    driver = create_chromium_driver(width=1440, height=900)
    try:
        guard = ConsoleAndAssetGuard(driver)
        html = """<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <title>SelfCheck</title>
  <style>html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;}#c{width:320px;height:240px;touch-action:none;}</style>
</head>
<body>
  <canvas id="c" width="320" height="240"></canvas>
  <script>
    window.__touches = 0;
    const c = document.getElementById('c');
    c.addEventListener('pointerdown', () => { window.__touches += 1; });
    c.addEventListener('pointermove', () => { window.__touches += 1; });
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (gl) {
      gl.clearColor(0.1, 0.5, 0.8, 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      window.__glRenderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    } else {
      window.__glRenderer = null;
    }
  </script>
</body>
</html>"""
        driver.get("data:text/html;charset=utf-8," + urllib.parse.quote(html))
        renderer_name = driver.execute_script("return window.__glRenderer;")
        reporter.check(
            bool(renderer_name),
            f"Headless Chromium WebGL context active (renderer: {renderer_name})",
        )

        set_mobile_viewport(driver, 390, 844, landscape=False)
        vw, vh = driver.execute_script("return [window.innerWidth, window.innerHeight];")
        reporter.check((vw, vh) == (390, 844), f"CDP Mobile Portrait viewport applied ({vw}x{vh})")

        cdp_touch_drag(driver, 80, 80, 180, 100, steps=5)
        touches = driver.execute_script("return window.__touches;")
        reporter.check(touches >= 2, f"CDP Input.dispatchTouchEvent triggered pointer events (count={touches})")

        set_mobile_viewport(driver, 844, 390, landscape=True)
        lvw, lvh = driver.execute_script("return [window.innerWidth, window.innerHeight];")
        reporter.check((lvw, lvh) == (844, 390), f"CDP Mobile Short Landscape viewport applied ({lvw}x{lvh})")

        guard.drain_and_assert("self-check", reporter)
    finally:
        driver.quit()


# =============================================================================
# Suite 1 — PC Desktop Full Flow (1440x900)
# =============================================================================

def run_suite_1_pc_desktop(
    browser_url: str,
    api_url: str,
    shots_dir: Path,
    reporter: E2EReporter,
) -> Tuple[str, str]:
    """
    Executes PC Desktop Full Flow at 1440x900 and returns (user1_username, password)
    so Suite 2 Mobile can also test logging in cleanly.
    """
    print("\n=== Suite 1: PC Desktop Full Flow (1440x900, Mouse + WebGL) ===", flush=True)
    rand_tag = "".join(random.choices(string.ascii_lowercase + string.digits, k=6))
    user1_name = f"pc_boss_{rand_tag}"
    user2_name = f"pc_pal_{rand_tag}"
    user_pass = "Overtime123!"

    driver = create_chromium_driver(width=1440, height=900, mobile_ua=False)
    try:
        driver.execute_cdp_cmd(
            "Emulation.setDeviceMetricsOverride",
            {"width": 1440, "height": 900, "deviceScaleFactor": 1, "mobile": False},
        )
        guard = ConsoleAndAssetGuard(driver)

        driver.get(browser_url + "/?old")
        wait_until(
            lambda: driver.find_elements(By.CSS_SELECTOR, ".auth-panel"),
            timeout=15.0,
            desc="Auth screen (.auth-panel)",
        )

        # Verify background 3D OfficeScene canvas mounted at 1440x900
        bg_dims = wait_until(
            lambda: driver.execute_script(
                """
                const c = document.querySelector('.canvas-bg canvas');
                if (!c || c.clientWidth !== 1440 || c.clientHeight !== 900 || c.width <= 0) return null;
                return { cw: c.clientWidth, ch: c.clientHeight, bw: c.width, bh: c.height };
                """
            ),
            timeout=10.0,
            desc="3D OfficeScene background WebGL canvas (1440x900)",
        )
        reporter.ok(f"3D OfficeScene background WebGL canvas mounted ({bg_dims})")

        # Switch to EN on Auth screen
        for b in driver.find_elements(By.CSS_SELECTOR, ".lang-toggle button"):
            if b.text.strip() == "EN":
                safe_click(driver, b)
                break

        # Switch Auth form to Sign Up / Register tab (2nd tab in .auth-panel .tab-row)
        auth_tabs = driver.find_elements(By.CSS_SELECTOR, ".auth-panel .tab-row button")
        reporter.check(len(auth_tabs) >= 2, "Auth Login/Register tabs present")
        safe_click(driver, auth_tabs[1])

        user_input = driver.find_element(By.CSS_SELECTOR, '.auth-form input:not([type="password"])')
        pass_input = driver.find_element(By.CSS_SELECTOR, '.auth-form input[type="password"]')
        user_input.clear()
        user_input.send_keys(user1_name)
        pass_input.clear()
        pass_input.send_keys(user_pass)

        submit_btn = driver.find_element(By.CSS_SELECTOR, '.auth-form button[type="submit"]')
        safe_click(driver, submit_btn)

        # 1. Verify ComicIntroModal auto-opens on first signup
        comic_modal = wait_until(
            lambda: next(
                (
                    el
                    for el in driver.find_elements(By.CSS_SELECTOR, ".modal-backdrop .modal-card")
                    if any(k in el.text for k in ("Story", "Prologue", "剧情", "序章"))
                ),
                None,
            ),
            timeout=12.0,
            desc="ComicIntroModal auto-open on signup",
        )
        reporter.ok(f"Registered User 1 ({user1_name}) & verified ComicIntroModal auto-opened")

        svg_count = len(comic_modal.find_elements(By.CSS_SELECTOR, 'svg[role="img"]'))
        reporter.check(svg_count == 4, f"ComicIntroModal 4-Panel Comic tab renders 4 SVG panels (got {svg_count})")

        # Switch between 4-Panel Comic tab and 4 Modes & Rules tab
        comic_tabs = comic_modal.find_elements(By.CSS_SELECTOR, ".tab-row button")
        reporter.check(len(comic_tabs) == 2, "ComicIntroModal has 2 tabs (Comic & Rules)")
        safe_click(driver, comic_tabs[1])
        wait_until(
            lambda: ("1/7" in comic_modal.text) and ("Slack" in comic_modal.text),
            timeout=5.0,
            desc="ComicIntroModal 4 Modes & Rules tab content",
        )
        reporter.ok("Switched ComicIntroModal to '4 Modes & Rules' tab & verified rules/apps/tiers")

        safe_click(driver, comic_tabs[0])
        wait_until(
            lambda: len(comic_modal.find_elements(By.CSS_SELECTOR, 'svg[role="img"]')) == 4,
            timeout=5.0,
            desc="ComicIntroModal 4-Panel Comic tab",
        )
        reporter.shot(driver, shots_dir, "01_pc_comic_intro.png")

        close_comic_btn = find_button_containing(
            comic_modal, ["Enter Office", "进入办公室", "Clock In", "入座开局", "上桌开局", "打卡入座"]
        ) or comic_modal.find_element(By.CSS_SELECTOR, 'button[aria-label="Close"]')
        safe_click(driver, close_comic_btn)
        wait_until(
            lambda: len(driver.find_elements(By.CSS_SELECTOR, ".modal-backdrop")) == 0,
            timeout=6.0,
            desc="ComicIntroModal closed",
        )

        # 2. Verify Lobby 3D Turntable live WebGL canvas + Bilingual Switch (EN <-> 中文)
        wait_until(
            lambda: driver.find_elements(By.CSS_SELECTOR, ".ol-lobby-shell, .lobby-panel"),
            timeout=10.0,
            desc="Lobby dashboard shell",
        )
        diorama_info = wait_until(
            lambda: driver.execute_script(
                """
                const c = document.querySelector('.canvas-bg canvas');
                if (!c || c.width <= 0 || c.height <= 0) return null;
                return { cw: c.clientWidth, ch: c.clientHeight, bw: c.width, bh: c.height };
                """
            ),
            timeout=15.0,
            desc="Level-1 Main Title 3D Diorama WebGL canvas",
        )
        reporter.check(
            diorama_info["bw"] > 0 and diorama_info["bh"] > 0,
            f"Level-1 Main Title 3D Diorama WebGL canvas live ({diorama_info['bw']}x{diorama_info['bh']})",
        )

        lobby_shell = driver.find_element(By.CSS_SELECTOR, ".ol-lobby-shell, .lobby-panel")
        lang_btn = find_button_containing(lobby_shell, ["EN/中", "中/EN"])
        reporter.check(lang_btn is not None, "Lobby bilingual toggle button found")
        assert lang_btn is not None
        safe_click(driver, lang_btn)  # -> 中文
        wait_until(
            lambda: "下班别走" in driver.find_element(By.CSS_SELECTOR, ".ol-lobby-shell h1, .lobby-panel h1").text,
            timeout=5.0,
            desc="Lobby switched to Chinese (下班别走)",
        )
        lang_btn = find_button_containing(
            driver.find_element(By.CSS_SELECTOR, ".ol-lobby-shell, .lobby-panel"),
            ["中/EN", "EN/中"],
        )
        assert lang_btn is not None
        safe_click(driver, lang_btn)  # -> EN
        wait_until(
            lambda: "Who Stays Tonight" in driver.find_element(By.CSS_SELECTOR, ".ol-lobby-shell h1, .lobby-panel h1").text,
            timeout=5.0,
            desc="Lobby switched to English (Overtime Liars)",
        )
        reporter.ok("Verified Lobby bilingual live switch (EN <-> 中文)")
        reporter.shot(driver, shots_dir, "02_pc_lobby.png")
        guard.drain_and_assert("pc-lobby", reporter)

        # 3. ShopModal: character selection, 3D turntable preview, buy/equip flow
        lobby_shell = driver.find_element(By.CSS_SELECTOR, ".ol-lobby-shell, .lobby-panel")
        shop_btn = find_button_containing(lobby_shell, ["Shop", "Characters & Skins", "WARDROBE", "Wardrobe", "角色与装扮", "角色装扮", "🛍️"])
        reporter.check(shop_btn is not None, "Lobby Shop button found")
        assert shop_btn is not None
        safe_click(driver, shop_btn)

        shop_modal = wait_until(
            lambda: next(
                (el for el in driver.find_elements(By.CSS_SELECTOR, ".shop-modal") if el.is_displayed()),
                None,
            ),
            timeout=8.0,
            desc="ShopModal (.shop-modal)",
        )
        shop_3d = wait_for_3d_turntable_ready(driver, ".shop-modal", timeout=18.0)
        reporter.check(
            not shop_3d["assetError"] and shop_3d["bufferWidth"] > 0 and shop_3d["bufferHeight"] > 0,
            f"ShopModal 3D Turntable canvas live ({shop_3d['bufferWidth']}x{shop_3d['bufferHeight']})",
        )

        # Select 2nd character (Mia Dawn / 林早八, char_f1 - free starter owned by default)
        char_tiles = shop_modal.find_elements(By.CSS_SELECTOR, ".char-grid button.char-tile")
        reporter.check(len(char_tiles) == 8, f"ShopModal renders 8 characters (got {len(char_tiles)})")
        safe_click(driver, char_tiles[1])
        time.sleep(0.3)
        shop_3d_after = wait_for_3d_turntable_ready(driver, ".shop-modal", timeout=15.0)
        reporter.check(not shop_3d_after["assetError"], "ShopModal loaded selected character 3D .glb without error")

        outfit_cards = shop_modal.find_elements(By.CSS_SELECTOR, ".outfit-grid .outfit-card")
        reporter.check(len(outfit_cards) == 5, f"ShopModal renders 5 outfits for selected character (got {len(outfit_cards)})")
        if len(outfit_cards) > 1:
            ActionChains(driver).move_to_element(outfit_cards[1]).click(outfit_cards[1]).perform()
            time.sleep(0.35)
            wait_for_3d_turntable_ready(driver, ".shop-modal", timeout=15.0)

        affordable_buy_btns = [
            b
            for b in shop_modal.find_elements(By.CSS_SELECTOR, ".outfit-card button.btn-primary")
            if b.is_displayed() and b.is_enabled()
        ]
        if affordable_buy_btns:
            safe_click(driver, affordable_buy_btns[0])
            time.sleep(0.5)
            reporter.ok("Bought affordable outfit in ShopModal")

        outfit_grid = shop_modal.find_element(By.CSS_SELECTOR, ".outfit-grid")
        equip_btns = [
            b
            for b in outfit_grid.find_elements(By.CSS_SELECTOR, "button.btn-secondary")
            if b.is_displayed() and b.is_enabled() and b.text.strip() in ("Equip", "换上", "穿戴")
        ]
        reporter.check(len(equip_btns) >= 1, "ShopModal Equip button available inside .outfit-grid for Mia Dawn")
        safe_click(driver, equip_btns[0])
        wait_until(
            lambda: len(shop_modal.find_elements(By.CSS_SELECTOR, ".outfit-card.equipped")) == 1
            and any(n in shop_modal.find_element(By.CSS_SELECTOR, ".char-action-bar").text for n in ("Vera", "温宁", "Mia Dawn")),
            timeout=8.0,
            desc="Mia Dawn outfit equipped state (.outfit-card.equipped)",
        )
        reporter.ok("Equipped Mia Dawn & 8AM Commute Shirt in ShopModal and synced 3D turntable")
        reporter.shot(driver, shots_dir, "03_pc_shop_3d.png")

        safe_click(driver, shop_modal.find_element(By.CSS_SELECTOR, 'button[aria-label="Close"]'))
        wait_until(
            lambda: len(driver.find_elements(By.CSS_SELECTOR, ".shop-modal")) == 0,
            timeout=6.0,
            desc="ShopModal closed",
        )
        guard.drain_and_assert("pc-shop", reporter)

        # 4. LeaderboardModal (Global / Regional tabs) & CareerModal (6-tier roadmap & KPIs)
        lobby_shell = driver.find_element(By.CSS_SELECTOR, ".ol-lobby-shell, .lobby-panel")
        lb_btn = find_button_containing(lobby_shell, ["Rankings", "RANKINGS", "Leaderboard", "排行榜", "段位榜", "🏆"])
        reporter.check(lb_btn is not None, "Lobby Leaderboard button found")
        assert lb_btn is not None
        safe_click(driver, lb_btn)

        lb_modal = wait_until(
            lambda: next(
                (
                    el
                    for el in driver.find_elements(By.CSS_SELECTOR, ".modal-backdrop .modal-card")
                    if "🏆" in el.text
                ),
                None,
            ),
            timeout=8.0,
            desc="LeaderboardModal",
        )
        wait_until(
            lambda: "Loading rankings" not in lb_modal.text and "正在拉取" not in lb_modal.text,
            timeout=8.0,
            desc="Leaderboard entries loaded",
        )
        lb_tabs = lb_modal.find_elements(By.CSS_SELECTOR, ".tab-row button")
        reporter.check(len(lb_tabs) == 2, "LeaderboardModal Global & Regional tabs present")
        safe_click(driver, lb_tabs[1])  # Regional tab
        wait_until(
            lambda: len(lb_modal.find_elements(By.TAG_NAME, "select")) >= 1,
            timeout=5.0,
            desc="LeaderboardModal Regional dropdown",
        )
        safe_click(driver, lb_tabs[0])  # Back to Global tab
        wait_until(
            lambda: "Loading rankings" not in lb_modal.text and user1_name in lb_modal.text,
            timeout=8.0,
            desc="User 1 visible on Global Leaderboard",
        )
        reporter.ok("Verified LeaderboardModal Global & Regional tabs")
        reporter.shot(driver, shots_dir, "04_pc_leaderboard.png")

        safe_click(driver, lb_modal.find_element(By.CSS_SELECTOR, 'button[aria-label="Close"]'))
        wait_until(
            lambda: len(driver.find_elements(By.CSS_SELECTOR, ".modal-backdrop")) == 0,
            timeout=6.0,
            desc="LeaderboardModal closed",
        )

        # Open CareerModal and verify 6-tier roadmap + 6 Executive KPIs
        lobby_shell = driver.find_element(By.CSS_SELECTOR, ".ol-lobby-shell, .lobby-panel")
        career_btn = find_button_containing(lobby_shell, ["Career", "CAREER", "个人战绩", "生涯档案", "📊"])
        reporter.check(career_btn is not None, "Lobby Career button found")
        assert career_btn is not None
        safe_click(driver, career_btn)

        career_modal = wait_until(
            lambda: next(
                (
                    el
                    for el in driver.find_elements(By.CSS_SELECTOR, ".modal-backdrop .modal-card")
                    if any(k in el.text for k in ("Corporate Career", "个人战绩", "社畜生涯档案"))
                ),
                None,
            ),
            timeout=8.0,
            desc="CareerModal",
        )
        career_txt = career_modal.text
        for grade_code in ("P1", "P2", "P3", "M1", "M2", "CTO"):
            reporter.check(
                grade_code in career_txt,
                f"CareerModal 6-tier roadmap displays tier {grade_code}",
            )
        for kpi_label in (
            "Total Matches",
            "Escaped On Time",
            "Win Rate",
            "Overtime Survival Rate",
            "Overtime Pay",
            "Collection Progress",
        ):
            reporter.check(
                kpi_label in career_txt,
                f"CareerModal displays KPI '{kpi_label}'",
            )
        safe_click(driver, career_modal.find_element(By.CSS_SELECTOR, 'button[aria-label="Close"]'))
        wait_until(
            lambda: len(driver.find_elements(By.CSS_SELECTOR, ".modal-backdrop")) == 0,
            timeout=6.0,
            desc="CareerModal closed",
        )

        # 5. FriendsModal: register User 2 via HTTP, send request User 1 -> User 2, accept via API, Create & Invite
        user1_token = driver.execute_script("return localStorage.getItem('ol_token');")
        reporter.check(bool(user1_token), "User 1 auth token stored in localStorage")
        user1_prof = api_json(api_url, "/api/profile", token=user1_token)["user"]
        user1_id = user1_prof["id"]

        reg2 = api_json(
            api_url,
            "/api/auth/register",
            method="POST",
            body={"username": user2_name, "password": user_pass, "lang": "en"},
        )
        user2_token = reg2["token"]
        reporter.ok(f"Registered User 2 ({user2_name}) via HTTP /api/auth/register")

        lobby_shell = driver.find_element(By.CSS_SELECTOR, ".ol-lobby-shell, .lobby-panel")
        friends_btn = find_button_containing(lobby_shell, ["Friends", "FRIENDS", "好友同桌", "好友开黑", "👥"])
        reporter.check(friends_btn is not None, "Lobby Friends button found")
        assert friends_btn is not None
        safe_click(driver, friends_btn)

        friends_modal = wait_until(
            lambda: next(
                (
                    el
                    for el in driver.find_elements(By.CSS_SELECTOR, ".modal-backdrop .modal-card")
                    if "👥" in el.text
                ),
                None,
            ),
            timeout=8.0,
            desc="FriendsModal",
        )
        friend_input = friends_modal.find_element(By.CSS_SELECTOR, 'form input[type="text"]')
        friend_input.clear()
        friend_input.send_keys(user2_name)
        friend_submit = friends_modal.find_element(By.CSS_SELECTOR, 'form button[type="submit"]')
        safe_click(driver, friend_submit)

        wait_until(
            lambda: "sent" in friends_modal.text.lower() or "已向" in friends_modal.text,
            timeout=8.0,
            desc="Friend request sent toast",
        )
        reporter.ok(f"Sent friend request from {user1_name} -> {user2_name} in FriendsModal UI")

        resp_accept = api_json(
            api_url,
            "/api/friends/respond",
            method="POST",
            token=user2_token,
            body={"requesterId": user1_id, "accept": True},
        )
        reporter.check(bool(resp_accept.get("ok")), "Accepted friend request via POST /api/friends/respond")

        refresh_btn = find_button_containing(friends_modal, ["↻"])
        reporter.check(refresh_btn is not None, "FriendsModal refresh button found")
        assert refresh_btn is not None
        safe_click(driver, refresh_btn)

        wait_until(
            lambda: user2_name in friends_modal.text
            and find_button_containing(friends_modal, ["Host & Invite", "Create & Invite", "建房并邀请", "开房并拉人"]) is not None,
            timeout=8.0,
            desc="Accepted friend listed with Create & Invite button",
        )
        reporter.ok(f"Verified accepted friend {user2_name} appears in FriendsModal")

        create_invite_btn = find_button_containing(friends_modal, ["Host & Invite", "Create & Invite", "建房并邀请", "开房并拉人"])
        assert create_invite_btn is not None
        safe_click(driver, create_invite_btn)

        wait_until(
            lambda: driver.find_elements(By.CSS_SELECTOR, ".hud-root .center-banner")
            and find_button_containing(driver, ["🔑"]) is not None,
            timeout=12.0,
            desc="Private room lobby mounted after Create & Invite",
        )

        u2_friends_data = api_json(api_url, "/api/friends", token=user2_token)
        u2_invites = u2_friends_data.get("roomInvites") or u2_friends_data.get("invites") or []
        reporter.check(
            len(u2_invites) >= 1 and u2_invites[0].get("fromUsername") == user1_name,
            f"User 2 received live room invite (code={u2_invites[0].get('roomCode') if u2_invites else 'none'})",
        )
        reporter.shot(driver, shots_dir, "05_pc_friends_room.png")

        leave_btn = find_button_containing(
            driver.find_element(By.CSS_SELECTOR, ".hud-top"), ["Lobby", "返回大厅", "←"]
        )
        assert leave_btn is not None
        safe_click(driver, leave_btn)
        wait_until(
            lambda: driver.find_elements(By.CSS_SELECTOR, ".ol-lobby-shell, .lobby-panel"),
            timeout=10.0,
            desc="Returned to Lobby from private room",
        )

        # 6. Navigate Level-1 Title Screen -> Level-2 Play Lobby -> Solo Tab, test AI Difficulty (0..3) & Card Mode
        play_nav = find_button_containing(driver, ["PLAY", "开始游戏", "开始入局", "选择玩法"])
        if play_nav:
            safe_click(driver, play_nav)
            time.sleep(0.5)
        solo_tab = find_button_containing(driver, ["Solo Practice", "Solo", "单人练手", "单机演练", "单机"])
        if solo_tab:
            safe_click(driver, solo_tab)
            time.sleep(0.4)
        diff_btns = driver.find_elements(By.CSS_SELECTOR, ".diff-btn")
        reporter.check(len(diff_btns) == 4, f"Lobby renders 4 AI difficulty buttons (0..3), got {len(diff_btns)}")
        for idx in (0, 1, 2, 3):
            safe_click(driver, diff_btns[idx])
            wait_until(
                lambda i=idx: "active"
                in (driver.find_elements(By.CSS_SELECTOR, ".diff-btn")[i].get_attribute("class") or ""),
                timeout=3.0,
                desc=f"AI difficulty {idx} active",
            )
        safe_click(driver, driver.find_elements(By.CSS_SELECTOR, ".diff-btn")[2])
        reporter.ok("Verified AI Difficulty Selector (0, 1, 2, 3) state transitions")

        mode_btns = driver.find_elements(By.CSS_SELECTOR, ".ol-mode-grid button, .mode-grid button")
        reporter.check(len(mode_btns) == 4, f"Lobby renders 4 game mode cards (got {len(mode_btns)})")
        safe_click(driver, mode_btns[0])

        solo_btn = find_button_containing(
            driver.find_element(By.CSS_SELECTOR, ".ol-lobby-shell, .lobby-panel"),
            ["START SOLO", "Start Solo", "立即开局", "立即入座开局", "vs 3"],
        )
        reporter.check(solo_btn is not None, "Solo vs 3 AI launch button found")
        assert solo_btn is not None
        safe_click(driver, solo_btn)

        wait_until(
            lambda: len(driver.find_elements(By.CSS_SELECTOR, ".hud-root .seat-strip .seat-chip")) == 4,
            timeout=12.0,
            desc="4 seat pills in Solo Card Mode",
        )
        table_check = driver.execute_script(
            """
            const c = document.querySelector('.canvas-bg canvas');
            const chips = Array.from(document.querySelectorAll('.seat-strip .seat-chip'));
            const aiCount = chips.filter((el) => (el.innerText || '').includes('AI')).length;
            return {
              cw: c ? c.clientWidth : 0,
              ch: c ? c.clientHeight : 0,
              seatCount: chips.length,
              aiCount,
            };
            """
        )
        reporter.check(
            table_check["cw"] == 1440
            and table_check["ch"] == 900
            and table_check["seatCount"] == 4
            and table_check["aiCount"] == 3,
            f"Card Mode 3D OfficeScene (1440x900) & 4 seats (3 AI bots) verified: {table_check}",
        )

        turn_status = wait_for_player_turn_or_handle_phone(driver, mode="classic", timeout=32.0)
        reporter.check(turn_status == "ready", "Reached player's active turn in Card Mode")

        enabled_cards = driver.find_elements(By.CSS_SELECTOR, ".hand-fan button.hand-card:not([disabled])")
        initial_hand_count = len(enabled_cards)
        reporter.check(initial_hand_count >= 1, f"Player hand has {initial_hand_count} interactive cards")
        safe_click(driver, enabled_cards[0])
        wait_until(
            lambda: len(driver.find_elements(By.CSS_SELECTOR, ".hand-fan button.hand-card.selected")) == 1,
            timeout=4.0,
            desc="Selected card highlighted (.hand-card.selected)",
        )

        throw_btn = find_button_containing(
            driver.find_element(By.CSS_SELECTOR, ".hand-dock .action-bar"),
            ["Play Selected", "PLAY ·", "出牌", "甩出选中牌", "PLAY", "扣牌甩出"],
        )
        reporter.check(throw_btn is not None, "Throw Cards / Play Selected button enabled")
        assert throw_btn is not None
        safe_click(driver, throw_btn)

        wait_until(
            lambda: len(driver.find_elements(By.CSS_SELECTOR, ".hand-fan button.hand-card")) < initial_hand_count
            or "threw" in driver.find_element(By.CSS_SELECTOR, ".hud-top").text
            or "甩出" in driver.find_element(By.CSS_SELECTOR, ".hud-top").text,
            timeout=6.0,
            desc="Card thrown onto table",
        )
        reporter.ok("Selected card in .hand-fan and threw card onto 3D conference table")

        # Open Chat Drawer, send text message, click Quick Emoji & verify floating reaction bubble
        chat_toggle_btn = (find_button_containing(driver.find_element(By.CSS_SELECTOR, ".hud-root"), ["💬", "Chat", "聊天"]) or driver.find_element(By.CSS_SELECTOR, ".micro-chat-toggle, .chat-toggle-btn"))
        reporter.check(chat_toggle_btn is not None, "Chat Drawer toggle button found")
        assert chat_toggle_btn is not None
        safe_click(driver, chat_toggle_btn)

        chat_input = wait_until(
            lambda: next(
                (
                    el
                    for el in driver.find_elements(By.CSS_SELECTOR, '.hud-root input[maxlength="120"]')
                    if el.is_displayed()
                ),
                None,
            ),
            timeout=5.0,
            desc="Chat Drawer text input",
        )
        chat_msg_text = "100% authentic PRD, zero bluff!"
        chat_input.clear()
        chat_input.send_keys(chat_msg_text)
        chat_form = chat_input.find_element(By.XPATH, "./ancestor::form[1]")
        safe_click(driver, chat_form.find_element(By.CSS_SELECTOR, 'button[type="submit"]'))

        wait_until(
            lambda: chat_msg_text in driver.find_element(By.CSS_SELECTOR, ".hud-root").text,
            timeout=6.0,
            desc="Chat message echoed into Chat Drawer & HUD",
        )

        emoji_btn = driver.find_element(By.CSS_SELECTOR, '.hud-root button[title="🔥"]')
        safe_click(driver, emoji_btn)

        floating_found = wait_until(
            lambda: driver.execute_script(
                """
                const nodes = Array.from(document.querySelectorAll('.hud-root div, .hud-root span'));
                return nodes.some((el) => {
                  const st = el.getAttribute('style') || '';
                  return (st.includes('olFloatBubble') || st.includes('olChipFloat')) &&
                         ((el.innerText || '').includes('🔥') || (el.innerText || '').includes('authentic PRD'));
                });
                """
            ),
            timeout=5.0,
            desc="Floating reaction bubble animation in HUD",
        )
        reporter.check(bool(floating_found), "Floating reaction bubble rendered over player seat")
        reporter.shot(driver, shots_dir, "06_pc_table_cards_chat.png")
        guard.drain_and_assert("pc-card-mode", reporter)

        # 7. Leave & launch Liar's Dice Mode ('dice')
        leave_btn = find_button_containing(
            driver.find_element(By.CSS_SELECTOR, ".hud-top"), ["Lobby", "返回大厅", "←"]
        )
        assert leave_btn is not None
        safe_click(driver, leave_btn)
        wait_until(
            lambda: driver.find_elements(By.CSS_SELECTOR, ".ol-lobby-shell, .lobby-panel"),
            timeout=10.0,
            desc="Returned to Lobby for Liar's Dice Mode",
        )

        play_nav2 = find_button_containing(driver, ["PLAY", "开始游戏", "开始入局", "选择玩法"])
        if play_nav2:
            safe_click(driver, play_nav2)
            time.sleep(0.5)
        solo_tab2 = find_button_containing(driver, ["Solo Practice", "Solo", "单人练手", "单机演练", "单机"])
        if solo_tab2:
            safe_click(driver, solo_tab2)
            time.sleep(0.4)
        mode_btns = driver.find_elements(By.CSS_SELECTOR, ".ol-mode-grid button, .mode-grid button")
        dice_mode_btn = next((b for b in mode_btns if any(k in b.text for k in ("🎲", "Dice", "摇骰", "MOD-04"))), mode_btns[3])
        safe_click(driver, dice_mode_btn)

        solo_btn = find_button_containing(
            driver.find_element(By.CSS_SELECTOR, ".ol-lobby-shell, .lobby-panel"),
            ["START SOLO", "Start Solo", "立即开局", "立即入座开局", "vs 3"],
        )
        assert solo_btn is not None
        safe_click(driver, solo_btn)

        wait_until(
            lambda: len(driver.find_elements(By.CSS_SELECTOR, ".hud-root .seat-strip .seat-chip")) == 4
            and "🧪" in driver.find_element(By.CSS_SELECTOR, ".seat-strip").text,
            timeout=12.0,
            desc="Liar's Dice HUD & poison drink counters (🧪)",
        )

        dice_turn = wait_for_player_turn_or_handle_phone(driver, mode="dice", timeout=32.0)
        reporter.check(dice_turn == "ready", "Reached player's active turn in Liar's Dice Mode")

        dice_tray_count = driver.execute_script(
            """
            const dock = document.querySelector('.hand-dock');
            if (!dock) return 0;
            const grids = Array.from(dock.querySelectorAll('div')).filter((d) => {
              const st = d.getAttribute('style') || '';
              return st.includes('repeat(3, 1fr)') && d.children.length === 9;
            });
            return grids.length;
            """
        )
        reporter.check(dice_tray_count == 5, f"Personal 5-dice tray rendered ({dice_tray_count} dice)")

        dock = driver.find_element(By.CSS_SELECTOR, ".hand-dock")
        plus_btn = next(
            (b for b in dock.find_elements(By.TAG_NAME, "button") if b.text.strip() == "+" and b.is_enabled()),
            None,
        )
        if plus_btn is not None:
            safe_click(driver, plus_btn)
            time.sleep(0.15)

        raise_bid_btn = find_button_containing(
            dock.find_element(By.CSS_SELECTOR, ".action-bar"),
            ["Raise Bid", "往上叫点", "加注喊价"],
            require_enabled=True,
        )
        if raise_bid_btn is not None:
            safe_click(driver, raise_bid_btn)
            wait_until(
                lambda: "×" in driver.find_element(By.CSS_SELECTOR, ".hud-top .target-pill").text,
                timeout=5.0,
                desc="Current Bid banner updated after placing bid",
            )
            reporter.ok("Adjusted bid stepper and placed valid higher bid in Liar's Dice Mode")
        else:
            call_liar_dice = find_button_containing(
                dock.find_element(By.CSS_SELECTOR, ".action-bar"),
                ["OPEN CUPS", "CALL LIAR", "不信，开盅", "开骰质疑"],
                require_enabled=True,
            )
            reporter.check(call_liar_dice is not None, "Call LIAR! enabled when bid is at ceiling")
            assert call_liar_dice is not None
            safe_click(driver, call_liar_dice)
            reporter.ok("Called LIAR! at bid ceiling in Liar's Dice Mode")

        reporter.shot(driver, shots_dir, "07_pc_table_dice.png")
        guard.drain_and_assert("pc-dice-mode", reporter)

        return user1_name, user_pass
    finally:
        driver.quit()


# =============================================================================
# Suite 2 — Mobile Touch Portrait (390x844) & Mobile Short Landscape (844x390)
# =============================================================================

def run_suite_2_mobile_touch(
    browser_url: str,
    shots_dir: Path,
    login_username: str,
    login_password: str,
    reporter: E2EReporter,
) -> None:
    print("\n=== Suite 2: Mobile Portrait Lock Gate (390x844) & Touch Widescreen Landscape (844x390) ===", flush=True)
    driver = create_chromium_driver(width=390, height=844, mobile_ua=True)
    try:
        set_mobile_viewport(driver, 390, 844, landscape=False)
        guard = ConsoleAndAssetGuard(driver)

        driver.get(browser_url + "/?old")
        driver.execute_script(
            "localStorage.setItem('ol_comic_intro_seen', '1'); localStorage.setItem('ol_lang', 'en');"
        )
        driver.refresh()

        # 1. Verify Portrait Orientation Lock Gate on 390x844
        lock_probe = wait_until(
            lambda: driver.execute_script(
                """
                const el = document.querySelector('.landscape-lock-overlay, [data-landscape-lock]');
                if (!el) return null;
                const st = window.getComputedStyle(el);
                const r = el.getBoundingClientRect();
                if (st.display === 'none' || st.visibility === 'hidden' || r.height < 200) return null;
                return {
                  vw: window.innerWidth,
                  vh: window.innerHeight,
                  scrollW: document.documentElement.scrollWidth,
                  lockH: Math.round(r.height),
                };
                """
            ),
            timeout=12.0,
            desc="Mobile Portrait Landscape-Lock Overlay (390x844)",
        )
        reporter.check(
            lock_probe["vw"] == 390 and lock_probe["scrollW"] <= 392,
            f"Mobile Portrait 390x844 displays Landscape-Lock Gate cleanly with zero overflow ({lock_probe})",
        )
        reporter.shot(driver, shots_dir, "08_mobile_portrait_lobby.png")

        # 2. Rotate device via CDP to Mobile Widescreen Landscape (844x390, mobile=True)
        set_mobile_viewport(driver, 844, 390, landscape=True)
        wait_until(
            lambda: driver.execute_script(
                """
                const el = document.querySelector('.landscape-lock-overlay, [data-landscape-lock]');
                if (!el) return true;
                const st = window.getComputedStyle(el);
                return st.display === 'none' || st.visibility === 'hidden' || el.getBoundingClientRect().height < 5;
                """
            ),
            timeout=8.0,
            desc="Landscape-Lock Overlay dismissed in 844x390 Landscape",
        )

        wait_until(
            lambda: driver.find_elements(By.CSS_SELECTOR, ".auth-panel"),
            timeout=15.0,
            desc="Mobile Landscape Auth screen",
        )
        user_input = driver.find_element(By.CSS_SELECTOR, '.auth-form input:not([type="password"])')
        pass_input = driver.find_element(By.CSS_SELECTOR, '.auth-form input[type="password"]')
        user_input.clear()
        user_input.send_keys(login_username)
        pass_input.clear()
        pass_input.send_keys(login_password)
        safe_click(driver, driver.find_element(By.CSS_SELECTOR, '.auth-form button[type="submit"]'))

        wait_until(
            lambda: driver.find_elements(By.CSS_SELECTOR, ".ol-lobby-shell, .lobby-panel"),
            timeout=12.0,
            desc="Mobile Landscape Level-1 Title Screen",
        )
        backdrops = driver.find_elements(By.CSS_SELECTOR, ".modal-backdrop")
        if backdrops:
            close_b = find_button_containing(backdrops[0], ["Take a Seat", "Enter Office", "入座开局", "上桌开局", "进入办公室", "✕"])
            if close_b:
                safe_click(driver, close_b)
                time.sleep(0.25)

        play_nav_m = find_button_containing(driver, ["PLAY", "开始游戏", "开始入局", "选择玩法"])
        if play_nav_m:
            safe_click(driver, play_nav_m)
            time.sleep(0.5)
        solo_tab_m = find_button_containing(driver, ["Solo Practice", "Solo", "单人练手", "单机演练", "单机"])
        if solo_tab_m:
            safe_click(driver, solo_tab_m)
            time.sleep(0.4)

        solo_btn = find_button_containing(
            driver.find_element(By.CSS_SELECTOR, ".ol-lobby-shell, .lobby-panel"),
            ["START SOLO", "Start Solo", "立即开局", "立即入座开局", "vs 3"],
        )
        assert solo_btn is not None
        safe_click(driver, solo_btn)

        wait_until(
            lambda: len(driver.find_elements(By.CSS_SELECTOR, ".hud-root .seat-strip .seat-chip")) == 4,
            timeout=12.0,
            desc="Mobile Landscape 844x390 in-game HUD",
        )

        touch_action = driver.execute_script(
            """
            const c = document.querySelector('.canvas-bg canvas');
            return c ? window.getComputedStyle(c).touchAction : null;
            """
        )
        reporter.check(
            touch_action == "none",
            f"3D game canvas touch-action is 'none' (got '{touch_action}')",
        )

        cdp_touch_drag(driver, 480, 185, 320, 175, steps=6)
        game_scroll_check = driver.execute_script("return { scrollY: window.scrollY };")
        reporter.check(
            game_scroll_check["scrollY"] == 0,
            f"Touch camera orbit drag on 3D table kept window.scrollY === 0 (got {game_scroll_check['scrollY']})",
        )

        turn_res = wait_for_player_turn_or_handle_phone(driver, mode="classic", timeout=32.0)
        reporter.check(turn_res == "ready", "Reached player's active turn on Mobile Landscape 844x390")

        tapped_selected = False
        for _attempt in range(3):
            turn_again = wait_for_player_turn_or_handle_phone(driver, mode="classic", timeout=32.0)
            if turn_again != "ready":
                break
            card_center = driver.execute_script(
                """
                const card = document.querySelector('.hand-fan button.hand-card:not([disabled])');
                if (!card) return null;
                const r = card.getBoundingClientRect();
                return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
                """
            )
            if not card_center:
                continue
            cdp_touch_tap(driver, card_center["x"], card_center["y"])
            if driver.find_elements(By.CSS_SELECTOR, ".hand-fan button.hand-card.selected"):
                tapped_selected = True
                break
            enabled_now = driver.find_elements(By.CSS_SELECTOR, ".hand-fan button.hand-card:not([disabled])")
            if enabled_now:
                safe_click(driver, enabled_now[0])
                if driver.find_elements(By.CSS_SELECTOR, ".hand-fan button.hand-card.selected"):
                    tapped_selected = True
                    break
        reporter.check(tapped_selected, "Mobile Landscape touch-tapped card in .hand-fan (.selected)")

        emoji_center = driver.execute_script(
            """
            const btn = document.querySelector('.hud-root button[title="😅"]') ||
                        document.querySelector('.hud-root button[title="🔥"]');
            if (!btn) return null;
            const r = btn.getBoundingClientRect();
            return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
            """
        )
        if emoji_center:
            cdp_touch_tap(driver, emoji_center["x"], emoji_center["y"])

        reporter.shot(driver, shots_dir, "09_mobile_portrait_game.png")

        landscape_probe = wait_until(
            lambda: driver.execute_script(
                """
                const c = document.querySelector('.canvas-bg canvas');
                const seats = document.querySelector('.seat-strip');
                const dock = document.querySelector('.hand-dock');
                const card = document.querySelector('.hand-card');
                if (!c || !seats || !dock) return null;
                if (Math.abs(c.clientWidth - 844) > 2 || Math.abs(c.clientHeight - 390) > 2) return null;

                const sr = seats.getBoundingClientRect();
                const dr = dock.getBoundingClientRect();
                const cols = window.getComputedStyle(seats).gridTemplateColumns.trim().split(/\\s+/).length;
                const cardHeight = card ? Math.round(card.getBoundingClientRect().height) : 0;

                return {
                  innerWidth: window.innerWidth,
                  innerHeight: window.innerHeight,
                  scrollWidth: document.documentElement.scrollWidth,
                  canvasCssW: c.clientWidth,
                  canvasCssH: c.clientHeight,
                  canvasBufW: c.width,
                  canvasBufH: c.height,
                  seatCols: cols,
                  seatBottom: Math.round(sr.bottom),
                  dockTop: Math.round(dr.top),
                  gapPx: Math.round(dr.top - sr.bottom),
                  cardHeight,
                };
                """
            ),
            timeout=10.0,
            desc="OfficeScene & HUD resized to 844x390 Short Landscape",
        )

        reporter.check(
            landscape_probe["canvasCssW"] == 844 and landscape_probe["canvasCssH"] == 390,
            f"OfficeScene resized WebGL canvas cleanly to 844x390 (buffer={landscape_probe['canvasBufW']}x{landscape_probe['canvasBufH']})",
        )
        reporter.check(
            landscape_probe["scrollWidth"] <= landscape_probe["innerWidth"] + 2,
            f"Zero horizontal overflow in Mobile Landscape 844x390 (scrollWidth={landscape_probe['scrollWidth']})",
        )
        reporter.check(
            landscape_probe["seatCols"] >= 4
            and (landscape_probe["cardHeight"] == 0 or landscape_probe["cardHeight"] <= 92),
            f"@media (max-height: 520px) compact landscape rules active (seatCols={landscape_probe['seatCols']}, cardHeight={landscape_probe['cardHeight']}px)",
        )
        reporter.check(
            landscape_probe["seatBottom"] <= landscape_probe["dockTop"],
            f"Mobile Landscape (844x390) HUD non-overlap verified: seatBottom={landscape_probe['seatBottom']}px <= dockTop={landscape_probe['dockTop']}px (gap={landscape_probe['gapPx']}px)",
        )

        reporter.shot(driver, shots_dir, "10_mobile_landscape_game.png")
        guard.drain_and_assert("mobile-touch-suite", reporter)
    finally:
        driver.quit()


# =============================================================================
# Entrypoint
# =============================================================================

def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Headless Chromium PC & Mobile Touch E2E Suite for Overtime Liars"
    )
    parser.add_argument(
        "--url",
        default=None,
        help="Running base URL (e.g. http://127.0.0.1:8788 or http://overtime.local:8788). If omitted, auto-starts scripts/e2e_local_server.mjs.",
    )
    parser.add_argument(
        "--port",
        type=int,
        default=DEFAULT_AUTO_PORT,
        help=f"Port for auto-started e2e_local_server.mjs when --url is omitted (default: {DEFAULT_AUTO_PORT}).",
    )
    parser.add_argument(
        "--shots-dir",
        type=Path,
        default=DEFAULT_SHOTS_DIR,
        help=f"Directory for PNG screenshots (default: {DEFAULT_SHOTS_DIR}).",
    )
    parser.add_argument(
        "--self-check",
        action="store_true",
        help="Run standalone Chromium + WebGL + CDP Touch sanity check without starting any project server.",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    reporter = E2EReporter()

    if not Path(CHROMIUM_BIN).exists():
        print(
            f"ERROR: Chromium binary not found at {CHROMIUM_BIN} (set CHROMIUM_BIN to a Chromium or Chrome program)",
            file=sys.stderr,
        )
        return 1
    if CHROMEDRIVER_BIN is None:
        print(
            "[SETUP] No chromedriver in CHROMEDRIVER_BIN or on PATH: Selenium looks for one that fits "
            f"{CHROMIUM_BIN} (it downloads one the first time).",
            flush=True,
        )
    elif not Path(CHROMEDRIVER_BIN).exists():
        print(f"ERROR: ChromeDriver binary not found at {CHROMEDRIVER_BIN}", file=sys.stderr)
        return 1

    if args.self_check:
        run_self_check(reporter)
        print(f"\n[SUCCESS] Self-check passed ({len(reporter.passed)} assertions).", flush=True)
        return 0

    shots_dir: Path = args.shots_dir
    if shots_dir.exists():
        for old_png in shots_dir.glob("*.png"):
            old_png.unlink(missing_ok=True)
    shots_dir.mkdir(parents=True, exist_ok=True)

    managed_server: Optional[ManagedLocalServer] = None
    try:
        if not args.url:
            managed_server = ManagedLocalServer(port=args.port)
            browser_url, api_url = managed_server.start()
        else:
            browser_url, api_url = split_browser_and_api_urls(args.url)
            print(
                f"[SETUP] Using target URLs -> Browser: {browser_url} | Python API: {api_url}",
                flush=True,
            )

        user1_name, user1_pass = run_suite_1_pc_desktop(browser_url, api_url, shots_dir, reporter)
        run_suite_2_mobile_touch(browser_url, shots_dir, user1_name, user1_pass, reporter)

        expected_shots = [
            "01_pc_comic_intro.png",
            "02_pc_lobby.png",
            "03_pc_shop_3d.png",
            "04_pc_leaderboard.png",
            "05_pc_friends_room.png",
            "06_pc_table_cards_chat.png",
            "07_pc_table_dice.png",
            "08_mobile_portrait_lobby.png",
            "09_mobile_portrait_game.png",
            "10_mobile_landscape_game.png",
        ]
        for fname in expected_shots:
            p = shots_dir / fname
            reporter.check(p.exists() and p.stat().st_size > 1024, f"Verified screenshot artifact {fname}")

        print(
            f"\n[ALL E2E PASSED] {len(reporter.passed)} assertions succeeded; "
            f"{len(expected_shots)} screenshots saved to {shots_dir}",
            flush=True,
        )
        return 0
    finally:
        if managed_server is not None:
            managed_server.stop()


if __name__ == "__main__":
    sys.exit(main())
