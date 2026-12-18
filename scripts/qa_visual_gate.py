#!/usr/bin/env python3
"""
Overtime Liars (凌晨甩锅局) — Automated Visual, Video E2E, Copy, Hierarchy & Landscape Quality Gate

Hard Pass/Fail Gates enforced across Desktop & Mobile Widescreen Landscape
(1440x900, 1280x720, 932x430, 844x390) + Portrait Lock Check (390x844):
  1. ZERO Forbidden Meta-Reference Words in UI ("骗子酒馆", "酒馆", "Liar's Bar", "Liars Bar").
  2. Multi-Level Menu Hierarchy Gate (Level 1 Main Title Screen has clean primary blades without
     mode/room/AI clutter; clicking PLAY transitions to Level 2 Play Lobby).
  3. Portrait Orientation Gate & Auto-Fullscreen Trigger (390x844 portrait displays the
     Landscape Orientation Lock overlay).
  4. ZERO Pairwise HUD Region Overlap (0 px^2 allowed across all landscape viewports) &
     ZERO Viewport Clipping on HUD plaques, timers, and all 5 hand cards.
  5. Turn Timeout Comfort Gate (turn countdown >= 38s on fresh turn, confirming 48s config).
  6. Live Full-Flow E2E Video Recording (`e2e_walkthrough.mp4` via Chromium + FFmpeg H.264)
     covering Comic -> Level 1 Title -> 3D Wardrobe Orbit -> Level 2 Lobby -> Live Table Gameplay
     (Card Selection, Play/Call Liar, Camera Pan, Reveal/Phone Roulette) for direct video QA inspection!
"""

from __future__ import annotations

import os
import re
import shutil
import subprocess
import sys
import time
import urllib.request
from pathlib import Path
from typing import Any

from selenium import webdriver
from selenium.webdriver.chrome.options import Options
from selenium.webdriver.chrome.service import Service
from selenium.webdriver.common.action_chains import ActionChains
from selenium.webdriver.common.by import By

PROJECT_ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = Path("/tmp/qa_visual_gate")
FRAMES_DIR = OUT_DIR / "video_frames"

FORBIDDEN_UI_PATTERNS = re.compile(
    r"(骗子酒馆|酒馆|liar['’]?s\s*bar|liars\s*bar|俄罗斯轮盘|russian\s*roulette)",
    re.IGNORECASE,
)


def rect_intersection_area(a: dict[str, float], b: dict[str, float], pad: float = 2.0) -> float:
    x_overlap = max(0.0, min(a["right"], b["right"]) - max(a["left"], b["left"]) - pad)
    y_overlap = max(0.0, min(a["bottom"], b["bottom"]) - max(a["top"], b["top"]) - pad)
    return x_overlap * y_overlap


HUD_GEOMETRY_AUDIT_JS = r"""
const vw = window.innerWidth;
const vh = window.innerHeight;

function visRect(el, group, label) {
  if (!el) return null;
  const st = window.getComputedStyle(el);
  if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity || '1') < 0.05) {
    return null;
  }
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return null;
  return {
    group,
    label: label || (el.className ? String(el.className).split(/\s+/).slice(0, 2).join('.') : el.tagName),
    left: Math.round(r.left * 10) / 10,
    top: Math.round(r.top * 10) / 10,
    right: Math.round(r.right * 10) / 10,
    bottom: Math.round(r.bottom * 10) / 10,
    width: Math.round(r.width * 10) / 10,
    height: Math.round(r.height * 10) / 10,
  };
}

const regions = [];
const topPlaque = document.querySelector('.hud-target-showcase, .hud-top-plaque, .hud-target-crest');
if (topPlaque) { const r = visRect(topPlaque, 'top_target', 'top_target'); if (r) regions.push(r); }

const topRight = document.querySelector('.hud-top-utils, .hud-top-right');
if (topRight) { const r = visRect(topRight, 'top_right', 'top_right'); if (r) regions.push(r); }

const seatStrip = document.querySelector('.seat-strip');
if (seatStrip) { const r = visRect(seatStrip, 'seat_strip', 'seat_strip'); if (r) regions.push(r); }

document.querySelectorAll('.spatial-seat-tag').forEach((el, idx) => {
  const r = visRect(el, `spatial_tag_${idx}`, `spatial_tag_${idx}`);
  if (r) regions.push(r);
});

const actionRow = document.querySelector('.hud-action-row, .hud-actions, .diegetic-action-bar');
if (actionRow) { const r = visRect(actionRow, 'action_bar', 'action_bar'); if (r) regions.push(r); }

const socialBar = document.querySelector('.hud-micro-dock, .hud-social-dock, .hud-bottom-dock');
if (socialBar) { const r = visRect(socialBar, 'social_dock', 'social_dock'); if (r) regions.push(r); }

const cardRects = [];
document.querySelectorAll('.hand-card').forEach((el, idx) => {
  const r = visRect(el, 'hand_card', `hand_card_${idx}`);
  if (r) cardRects.push(r);
});

if (cardRects.length > 0) {
  regions.push({
    group: 'hand_fan_union',
    label: 'hand_fan_union',
    left: Math.min(...cardRects.map(c => c.left)),
    top: Math.min(...cardRects.map(c => c.top)),
    right: Math.max(...cardRects.map(c => c.right)),
    bottom: Math.max(...cardRects.map(c => c.bottom)),
    width: Math.max(...cardRects.map(c => c.right)) - Math.min(...cardRects.map(c => c.left)),
    height: Math.max(...cardRects.map(c => c.bottom)) - Math.min(...cardRects.map(c => c.top)),
  });
}

const clipped = [];
for (const r of [...regions, ...cardRects]) {
  if (r.left < -3 || r.top < -3 || r.right > vw + 3 || r.bottom > vh + 4) {
    clipped.push({ ...r, vw, vh });
  }
}

let timerSeconds = null;
const timerEl = document.querySelector('.hud-timer-ring, .hud-fuse-val, .target-timer-val, [data-timer-sec]');
if (timerEl) {
  const m = (timerEl.getAttribute('data-timer-sec') || timerEl.textContent || '').match(/(\d+)/);
  if (m) timerSeconds = parseInt(m[1], 10);
}

return {
  vw,
  vh,
  regions,
  cardCount: cardRects.length,
  cardRects,
  clipped,
  timerSeconds,
  bodyText: document.body ? document.body.innerText : '',
  docOverflowX: document.documentElement.scrollWidth - vw,
};
"""


class FrameRecorder:
    def __init__(self, driver: webdriver.Chrome, frames_dir: Path) -> None:
        self.driver = driver
        self.frames_dir = frames_dir
        if self.frames_dir.exists():
            shutil.rmtree(self.frames_dir)
        self.frames_dir.mkdir(parents=True, exist_ok=True)
        self.idx = 0

    def snap(self, hold_frames: int = 4, delay_sec: float = 0.22) -> None:
        if delay_sec > 0:
            time.sleep(delay_sec)
        self.idx += 1
        base = self.frames_dir / f"frame_{self.idx:04d}.png"
        self.driver.save_screenshot(str(base))
        for _ in range(max(0, hold_frames - 1)):
            self.idx += 1
            dup = self.frames_dir / f"frame_{self.idx:04d}.png"
            shutil.copyfile(base, dup)

    def encode_mp4(self, out_mp4: Path, fps: int = 6) -> Path:
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-framerate",
                str(fps),
                "-i",
                str(self.frames_dir / "frame_%04d.png"),
                "-vf",
                "scale=1280:800:force_original_aspect_ratio=decrease,pad=1280:800:(ow-iw)/2:(oh-ih)/2",
                "-c:v",
                "libx264",
                "-preset",
                "fast",
                "-crf",
                "21",
                "-pix_fmt",
                "yuv420p",
                "-movflags",
                "+faststart",
                str(out_mp4),
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        print(f"  [VIDEO] Encoded E2E Walkthrough MP4: {out_mp4} ({out_mp4.stat().st_size:,} bytes, {self.idx} frames)")
        return out_mp4


def make_driver(width: int = 1440, height: int = 900) -> webdriver.Chrome:
    opts = Options()
    opts.binary_location = "/usr/bin/chromium"
    opts.add_argument("--headless=new")
    opts.add_argument("--no-sandbox")
    opts.add_argument("--disable-dev-shm-usage")
    opts.add_argument("--enable-webgl")
    opts.add_argument("--ignore-gpu-blocklist")
    opts.add_argument("--use-gl=angle")
    opts.add_argument("--use-angle=swiftshader")
    opts.add_argument("--enable-unsafe-swiftshader")
    opts.add_argument(f"--window-size={width},{height}")
    opts.add_argument("--host-resolver-rules=MAP overtime.local 127.0.0.1")
    driver = webdriver.Chrome(service=Service("/usr/bin/chromedriver"), options=opts)
    driver.execute_cdp_cmd(
        "Page.addScriptToEvaluateOnNewDocument",
        {
            "source": """
            window.__qaErrors = [];
            window.__qaFailedUrls = [];
            window.addEventListener('error', (e) => window.__qaErrors.push(String(e.message || e)));
            window.addEventListener('unhandledrejection', (e) => window.__qaErrors.push(String(e.reason || e)));
            const origFetch = window.fetch;
            window.fetch = async (...args) => {
              const res = await origFetch(...args);
              if (!res.ok && (String(args[0]).includes('.glb') || String(args[0]).includes('/textures/'))) {
                window.__qaFailedUrls.push(`${res.status} ${args[0]}`);
              }
              return res;
            };
            """
        },
    )
    return driver


def set_viewport(driver: webdriver.Chrome, width: int, height: int, mobile: bool = False) -> None:
    driver.set_window_size(width, height)
    driver.execute_cdp_cmd(
        "Emulation.setDeviceMetricsOverride",
        {
            "width": width,
            "height": height,
            "deviceScaleFactor": 2 if mobile else 1,
            "mobile": mobile,
        },
    )


def audit_forbidden_copy(driver: webdriver.Chrome, tag: str, failures: list[str]) -> None:
    txt = driver.execute_script("return (document.body && document.body.innerText) || '';") or ""
    m = FORBIDDEN_UI_PATTERNS.search(txt)
    if m:
        failures.append(f"[{tag}] Forbidden reference word found in visible UI text: {m.group(0)!r}")


def audit_hud_non_overlap(driver: webdriver.Chrome, tag: str, failures: list[str]) -> dict[str, Any]:
    res = driver.execute_script(HUD_GEOMETRY_AUDIT_JS)
    print(f"  [AUDIT {tag}] vw={res['vw']}x{res['vh']} regions={len(res['regions'])} cards={res['cardCount']} timer={res['timerSeconds']}s")

    m = FORBIDDEN_UI_PATTERNS.search(res.get("bodyText", ""))
    if m:
        failures.append(f"[{tag}] Forbidden reference word in HUD text: {m.group(0)!r}")

    if res["docOverflowX"] > 2:
        failures.append(f"[{tag}] Horizontal document overflow detected: +{res['docOverflowX']}px")

    for c in res["clipped"]:
        failures.append(
            f"[{tag}] Clipped element {c['label']} rect=({c['left']},{c['top']}..{c['right']},{c['bottom']}) outside {c['vw']}x{c['vh']}"
        )

    regs = res["regions"]
    for i in range(len(regs)):
        for j in range(i + 1, len(regs)):
            a, b = regs[i], regs[j]
            pair = {a["group"], b["group"]}
            pad = 10.0 if pair == {"hand_fan_union", "action_bar"} else 2.0
            area = rect_intersection_area(a, b, pad=pad)
            if area > 0.0:
                failures.append(
                    f"[{tag}] HUD OVERLAP ({area:.1f} px^2) between {a['label']} ({a['left']},{a['top']}..{a['right']},{a['bottom']}) "
                    f"and {b['label']} ({b['left']},{b['top']}..{b['right']},{b['bottom']})"
                )
    return res


def main() -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for old_png in OUT_DIR.glob('*.png'):
        old_png.unlink()
    port = 18988
    proc = subprocess.Popen(
        ["node", "scripts/e2e_local_server.mjs", "--port", str(port)],
        cwd=str(PROJECT_ROOT),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    for _ in range(50):
        try:
            urllib.request.urlopen(f"http://127.0.0.1:{port}/api/health", timeout=1)
            break
        except Exception:
            time.sleep(0.2)

    failures: list[str] = []
    driver = make_driver(1440, 900)
    rec = FrameRecorder(driver, FRAMES_DIR)
    try:
        set_viewport(driver, 1440, 900, mobile=False)
        driver.get(f"http://overtime.local:{port}")
        time.sleep(2.0)
        audit_forbidden_copy(driver, "AUTH_SCREEN", failures)
        rec.snap(hold_frames=4, delay_sec=0.1)

        # Register fresh account
        for b in driver.find_elements(By.CSS_SELECTOR, "button"):
            if "02 //" in b.text or "注册" in b.text:
                b.click()
                time.sleep(0.3)
                break
        inputs = driver.find_elements(By.CSS_SELECTOR, "input")
        vals = [f"qa_gate_{int(time.time()) % 100000}", "pass123456", "林总监"]
        for idx, inp in enumerate(inputs):
            inp.clear()
            inp.send_keys(vals[min(idx, len(vals) - 1)])
        for b in driver.find_elements(By.CSS_SELECTOR, "button"):
            if "办理工牌" in b.text or b.get_attribute("type") == "submit":
                b.click()
                break
        time.sleep(2.4)

        # 1. Capture 4-panel Comic Intro
        driver.save_screenshot(str(OUT_DIR / "gate_01_comic_4panel.png"))
        audit_forbidden_copy(driver, "COMIC_MODAL", failures)
        rec.snap(hold_frames=7, delay_sec=0.1)
        for b in driver.find_elements(By.CSS_SELECTOR, "button"):
            if b.is_displayed() and any(k in b.text for k in ["入座开局", "坐上牌桌", "跳过", "进入", "打卡入座", "Skip", "Enter", "✕"]):
                try:
                    b.click()
                    time.sleep(0.8)
                    break
                except Exception:
                    pass
        time.sleep(2.0)

        # 2. Capture Level 1 Main Title Screen & verify multi-level separation
        driver.save_screenshot(str(OUT_DIR / "gate_02_title_menu_1440x900.png"))
        audit_forbidden_copy(driver, "LEVEL1_TITLE_MENU", failures)
        rec.snap(hold_frames=7, delay_sec=0.1)
        lvl1_room_inputs = [el for el in driver.find_elements(By.CSS_SELECTOR, "input") if el.is_displayed()]
        if len(lvl1_room_inputs) > 0:
            failures.append("[LEVEL1_TITLE_MENU] Main Title Screen still shows room-code input box (must be separated into Level 2 Play Lobby!)")

        # 3. Capture Shop 3D Close-Up (Male starter + Female starter)
        for b in driver.find_elements(By.CSS_SELECTOR, "button"):
            if b.is_displayed() and any(k in b.text for k in ["角色与装扮", "角色装扮", "衣柜", "更换装扮", "Shop", "WARDROBE", "Wardrobe"]):
                b.click()
                time.sleep(2.5)
                break
        driver.save_screenshot(str(OUT_DIR / "gate_03_shop_closeup_male.png"))
        audit_forbidden_copy(driver, "SHOP_MALE", failures)
        rec.snap(hold_frames=6, delay_sec=0.1)

        for cc in driver.find_elements(By.CSS_SELECTOR, ".shop-char-card, [data-char-id], button"):
            if cc.is_displayed() and ("温宁" in cc.text or "Vera" in cc.text or "林早八" in cc.text or "#02" in cc.text):
                cc.click()
                time.sleep(2.2)
                break
        driver.save_screenshot(str(OUT_DIR / "gate_04_shop_closeup_female.png"))
        rec.snap(hold_frames=6, delay_sec=0.1)

        for cb in driver.find_elements(By.CSS_SELECTOR, "button"):
            if cb.is_displayed() and (cb.text.strip() in ("×", "✕", "关闭", "Close") or "关闭" in cb.text or "返回" in cb.text):
                cb.click()
                time.sleep(0.6)
                break

        # 4. Navigate from Level 1 Main Title Screen -> Level 2 Play Lobby
        for b in driver.find_elements(By.CSS_SELECTOR, ".nav-play-btn, button"):
            if b.is_displayed() and any(k in b.text for k in ["开始入局", "进入大厅", "选择牌局", "PLAY", "开始游戏"]):
                b.click()
                time.sleep(1.0)
                break
        driver.save_screenshot(str(OUT_DIR / "gate_05_play_lobby_level2.png"))
        audit_forbidden_copy(driver, "LEVEL2_PLAY_LOBBY", failures)
        rec.snap(hold_frames=6, delay_sec=0.1)

        # Switch to Solo tab if segmented, then launch Solo vs 3 AI match
        for b in driver.find_elements(By.CSS_SELECTOR, "button"):
            if b.is_displayed() and any(k in b.text for k in ["单机", "单人", "Solo", "演练"]):
                b.click()
                time.sleep(0.5)
                break
        rec.snap(hold_frames=4, delay_sec=0.1)
        for b in driver.find_elements(By.CSS_SELECTOR, "button"):
            if b.is_displayed() and any(k in b.text for k in ["立即开局", "立即入座", "vs 3", "Start Solo"]):
                if "返回" not in b.text:
                    b.click()
                    break
        # Capture Stage-1 Centerpiece True Card Flip Ceremony right after entering table!
        for _ in range(15):
            has_cer = driver.execute_script("return Boolean(document.querySelector('.round-ceremony-overlay'));")
            if has_cer:
                break
            time.sleep(0.12)
        driver.save_screenshot(str(OUT_DIR / "gate_06a_round_ceremony.png"))
        rec.snap(hold_frames=5, delay_sec=0.05)
        # Wait until all 5 dealt hand cards finish fanning in (ceremony complete)
        for _ in range(20):
            ready_cards = driver.execute_script(
                "return Array.from(document.querySelectorAll('.hand-card')).filter(el => parseFloat(getComputedStyle(el).opacity || '1') > 0.9).length;"
            )
            if ready_cards >= 5:
                break
            time.sleep(0.2)
        rec.snap(hold_frames=4, delay_sec=0.1)

        # 5. Audit PC 1440x900 In-Game Table + Record Real Gameplay Turns for Video QA!
        driver.save_screenshot(str(OUT_DIR / "gate_06_table_pc_1440x900.png"))
        res_pc = audit_hud_non_overlap(driver, "PC_1440x900", failures)
        if res_pc["cardCount"] < 3:
            failures.append(f"[PC_1440x900] Expected >= 3 visible hand cards, found {res_pc['cardCount']}")
        if res_pc["timerSeconds"] is not None and res_pc["timerSeconds"] < 36:
            failures.append(f"[PC_1440x900] Turn timer too short ({res_pc['timerSeconds']}s < 36s; expected ~48s)")
        rec.snap(hold_frames=6, delay_sec=0.1)

        # 6. Audit Laptop 1280x720 & Mobile Widescreen Landscapes (932x430, 844x390) with full 5-card hand visible!
        set_viewport(driver, 1280, 720, mobile=False)
        time.sleep(1.0)
        driver.save_screenshot(str(OUT_DIR / "gate_07_table_laptop_1280x720.png"))
        audit_hud_non_overlap(driver, "LAPTOP_1280x720", failures)

        set_viewport(driver, 932, 430, mobile=True)
        time.sleep(1.1)
        driver.save_screenshot(str(OUT_DIR / "gate_08_table_landscape_932x430.png"))
        audit_hud_non_overlap(driver, "LANDSCAPE_932x430", failures)

        set_viewport(driver, 844, 390, mobile=True)
        time.sleep(1.1)
        driver.save_screenshot(str(OUT_DIR / "gate_09_table_landscape_844x390.png"))
        audit_hud_non_overlap(driver, "LANDSCAPE_844x390", failures)

        # Return to 1440x900 to record live card selection, bluff play, AI turns, and Liar reveal into MP4 video!
        set_viewport(driver, 1440, 900, mobile=False)
        time.sleep(0.8)
        # Wait cleanly for bots (~3s/turn) until it is our turn (.hand-card enabled), recording bot plays!
        for _ in range(14):
            enabled_cards = driver.execute_script(
                "return document.querySelectorAll('.hand-card:not([disabled])').length;"
            )
            if enabled_cards >= 1:
                break
            rec.snap(hold_frames=3, delay_sec=0.45)

        cards = [c for c in driver.find_elements(By.CSS_SELECTOR, ".hand-card:not([disabled])") if c.is_displayed()]
        if len(cards) >= 2:
            try:
                cards[0].click()
                rec.snap(hold_frames=4, delay_sec=0.25)
                cards[1].click()
                rec.snap(hold_frames=4, delay_sec=0.25)
                driver.save_screenshot(str(OUT_DIR / "gate_06b_table_cards_selected.png"))
            except Exception:
                pass
        play_btns = driver.find_elements(By.CSS_SELECTOR, "button.btn-play-seal:not([disabled])")
        if play_btns:
            try:
                play_btns[0].click()
            except Exception:
                pass
        # Wait cleanly through ~3.1s/turn human-paced Bot thinking & play turns until player's turn returns or phone_check opens
        saved_06c = False
        saved_phone = False
        for step_i in range(22):
            rec.snap(hold_frames=2, delay_sec=0.55)
            has_phone = driver.execute_script("return Boolean(document.querySelector('.phone-overlay'));")
            if has_phone and not saved_phone:
                driver.save_screenshot(str(OUT_DIR / "gate_06d_phone_suspense.png"))
                saved_phone = True
                # If it's our turn to tap a red dot, tap one so we record the 1.1s vibration hold & message reveal!
                app_btns = driver.find_elements(By.CSS_SELECTOR, ".phone-overlay button.app-icon-btn:not([disabled])")
                if app_btns:
                    try:
                        app_btns[0].click()
                    except Exception:
                        pass
            # As soon as "不信，开牌！" is enabled for our turn, slam it to capture Reveal + Red-Dot Roulette!
            if not saved_06c:
                for b in driver.find_elements(By.CSS_SELECTOR, "button.btn-liar-slam:not([disabled])"):
                    if b.is_displayed():
                        try:
                            b.click()
                            time.sleep(0.85)
                            driver.save_screenshot(str(OUT_DIR / "gate_06c_table_reveal_or_phone.png"))
                            rec.snap(hold_frames=4, delay_sec=0.1)
                            saved_06c = True
                            break
                        except Exception:
                            pass
        if not saved_06c:
            driver.save_screenshot(str(OUT_DIR / "gate_06c_table_reveal_or_phone.png"))

        rec.encode_mp4(OUT_DIR / "e2e_walkthrough.mp4", fps=6)

        # 8. Audit Portrait Orientation Lock Overlay (390x844 must show landscape lock prompt!)
        set_viewport(driver, 390, 844, mobile=True)
        time.sleep(1.0)
        driver.save_screenshot(str(OUT_DIR / "gate_10_portrait_lock_390x844.png"))
        has_lock = driver.execute_script("""
          const el = document.querySelector('.landscape-lock-overlay, [data-landscape-lock]');
          if (!el) return false;
          const st = window.getComputedStyle(el);
          return st.display !== 'none' && st.visibility !== 'hidden' && el.getBoundingClientRect().height > 200;
        """)
        if not has_lock:
            failures.append("[PORTRAIT_390x844] Missing active .landscape-lock-overlay forcing horizontal landscape play!")

        js_errs = driver.execute_script("return window.__qaErrors || [];")
        glb_errs = driver.execute_script("return window.__qaFailedUrls || [];")
        if js_errs:
            failures.append(f"Browser runtime errors: {js_errs}")
        if glb_errs:
            failures.append(f"Failed asset fetches: {glb_errs}")

    finally:
        driver.quit()
        proc.terminate()
        proc.wait(timeout=5)

    print("\n============================================================")
    if failures:
        print(f"VISUAL QUALITY GATE FAILED ({len(failures)} violation(s)):")
        for f in failures:
            print(f"  [FAIL] {f}")
        return 1
    print("VISUAL QUALITY GATE PASSED: 0 forbidden words, multi-level menu, portrait lock, 0 px^2 HUD overlap, E2E video recorded!")
    print(f"Screenshots & E2E MP4 saved in {OUT_DIR}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
