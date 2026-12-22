// The one way the scripts start Chrome: a shared Chrome kept running between scripts, with a fixed profile folder, instead of a new
// temporary profile on every run.
// Why: a brand-new profile makes Chrome set up its Local State again each time, and on this machine that calls LogonUser("") over and
// over. A profile folder that stays (.tools/chrome/<key>/profile, git-ignored) keeps its Local State, and one running browser is reused.
//
// What a script gets is an ordinary Playwright Browser, connected over CDP:
//   - browser.newContext() / browser.newPage() give fresh, isolated contexts as before: no cookies, storage or cache from other runs
//     (they are off-the-record contexts inside the shared browser);
//   - browser.close() lets go of this script's contexts only; the browser stays up for the next script;
//   - a script that dies without closing loses its contexts too (they are made to go away when the connection drops).
// One shared browser per set of switches (and program): the same switches always meet the same browser. A browser nobody has used for
// two hours, and that shows no page, is stopped by the next launch.
//
//   import { launchChrome } from '<path>/scripts/capture/chrome.mjs';
//   const browser = await launchChrome({ args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });  // same options as chromium.launch
//   node scripts/capture/chrome.mjs --list     the shared browsers, their switches, process ids and when they were last used
//   node scripts/capture/chrome.mjs --stop     stops them (only the ones recorded here)
import { chromium } from 'playwright-core';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const HOME = path.join(ROOT, '.tools', 'chrome');
const IDLE_MS = 2 * 60 * 60 * 1000;

// what Playwright itself passes to Chrome, the parts that matter here: no throttling of pages that are not in front (several scripts'
// pages share one browser), no updates, extensions or first-run screens, the same colours
const BASE = [
  '--disable-background-timer-throttling',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
  '--disable-ipc-flooding-protection',
  '--disable-hang-monitor',
  '--disable-background-networking',
  '--disable-back-forward-cache',
  '--disable-breakpad',
  '--disable-component-update',
  '--disable-component-extensions-with-background-pages',
  '--disable-default-apps',
  '--disable-extensions',
  '--disable-field-trial-config',
  '--disable-popup-blocking',
  '--disable-prompt-on-repost',
  '--disable-search-engine-choice-screen',
  '--allow-pre-commit-input',
  '--force-color-profile=srgb',
  '--metrics-recording-only',
  '--no-first-run',
  '--no-default-browser-check',
  '--no-service-autorun',
  '--password-store=basic',
  '--use-mock-keychain',
];
const HEADLESS = ['--headless', '--hide-scrollbars', '--mute-audio'];

const PROGRAMS = {
  chrome: [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
    '/usr/bin/google-chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ],
  msedge: [
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/microsoft-edge',
  ],
};

const program = (options) => {
  if (options.executablePath) return options.executablePath;
  const found = (PROGRAMS[options.channel ?? 'chrome'] ?? []).find((file) => file && fs.existsSync(file));
  if (found) return found;
  if (options.channel) throw new Error(`launchChrome: no ${options.channel} found on this machine`);
  return chromium.executablePath(); // Playwright's own Chromium, if it was installed
};

const read = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
const answers = async (port) => {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1500) });
    return response.ok;
  } catch {
    return false;
  }
};
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** the port of a browser already running on this profile, if one answers */
async function runningOn(dir, profile) {
  const known = read(path.join(dir, 'browser.json'));
  if (known?.port && (await answers(known.port))) return known.port;
  // (one can be running without its note: Chrome writes its port into the profile)
  try {
    const port = Number(fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
    if (port && (await answers(port))) return port;
  } catch {
    /* none */
  }
  return null;
}

async function start(dir, profile, exe, switches) {
  const lock = path.join(dir, 'starting');
  // only one script starts the browser; the others wait for it
  for (let waited = 0; ; waited += 250) {
    try {
      fs.mkdirSync(lock);
      break;
    } catch {
      const port = await runningOn(dir, profile);
      if (port) return port;
      const age = Date.now() - (fs.statSync(lock, { throwIfNoEntry: false })?.mtimeMs ?? 0);
      if (age > 40000) fs.rmSync(lock, { recursive: true, force: true });
      if (waited > 60000) throw new Error(`launchChrome: waited a minute for another script to start the browser in ${dir}`);
      await sleep(250);
    }
  }
  try {
    const port = await runningOn(dir, profile);
    if (port) return port;
    fs.rmSync(path.join(profile, 'DevToolsActivePort'), { force: true });
    const child = spawn(exe, [...switches, `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank'], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
    for (let waited = 0; waited < 30000; waited += 200) {
      await sleep(200);
      try {
        const found = Number(fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
        if (found && (await answers(found))) {
          fs.writeFileSync(path.join(dir, 'browser.json'), JSON.stringify({ pid: child.pid, port: found, exe, switches, started: new Date().toISOString(), used: Date.now() }, null, 1));
          return found;
        }
      } catch {
        /* not yet */
      }
    }
    throw new Error(`launchChrome: the browser in ${dir} did not answer within 30 s`);
  } finally {
    fs.rmSync(lock, { recursive: true, force: true });
  }
}

const used = (dir) => {
  const file = path.join(dir, 'browser.json');
  const note = read(file);
  if (note) fs.writeFileSync(file, JSON.stringify({ ...note, used: Date.now() }, null, 1));
};

function kill(pid) {
  try {
    if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
    else process.kill(pid);
    return true;
  } catch {
    return false;
  }
}

const notes = () => (fs.existsSync(HOME) ? fs.readdirSync(HOME) : []).map((key) => ({ key, dir: path.join(HOME, key), note: read(path.join(HOME, key, 'browser.json')) })).filter((one) => one.note);

/** a shared browser nobody has used for two hours and that shows no page: stopped */
async function sweep(except) {
  for (const { dir, note } of notes()) {
    if (dir === except || Date.now() - (note.used ?? 0) < IDLE_MS) continue;
    if (!(await answers(note.port))) continue;
    try {
      const pages = await (await fetch(`http://127.0.0.1:${note.port}/json/list`, { signal: AbortSignal.timeout(1500) })).json();
      if (pages.some((page) => page.type === 'page' && page.url !== 'about:blank')) continue;
    } catch {
      continue;
    }
    kill(note.pid);
  }
}

/** a Playwright Browser on the shared Chrome for these options (the options of chromium.launch: headless, args, channel, executablePath, timeout) */
export async function launchChrome(options = {}) {
  const exe = program(options);
  const headless = options.headless !== false;
  const switches = [...new Set([...BASE, ...(headless ? HEADLESS : []), ...(options.args ?? [])])];
  const key = createHash('sha1').update(JSON.stringify({ exe: exe.toLowerCase(), switches: [...switches].sort() })).digest('hex').slice(0, 10);
  const dir = path.join(HOME, key);
  const profile = path.join(dir, 'profile');
  fs.mkdirSync(profile, { recursive: true });
  const port = (await runningOn(dir, profile)) ?? (await start(dir, profile, exe, switches));
  used(dir);
  sweep(dir).catch(() => undefined);
  return chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: options.timeout ?? 30000 });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const list = notes();
  if (process.argv.includes('--stop')) {
    for (const { key, note } of list) console.log(key, note.pid, (await answers(note.port)) ? (kill(note.pid) ? 'stopped' : 'could not stop') : 'not running');
  } else {
    for (const { key, note } of list) {
      const up = await answers(note.port);
      console.log(`${key}  ${up ? `running, pid ${note.pid}, port ${note.port}` : 'not running'}  last used ${new Date(note.used).toLocaleString()}  ${note.switches.filter((s) => !BASE.includes(s) && !HEADLESS.includes(s)).join(' ')}`);
    }
    if (!list.length) console.log('no shared browser yet');
  }
}
