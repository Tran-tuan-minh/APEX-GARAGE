import { spawn } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';

const base = 'C:/Users/trant/pex-ev-cockpit/my-web/JDM cars/';
const port = 9237;
const profile = 'C:/Users/trant/AppData/Local/Temp/jdm-chrome-profile-cdp-check';
rmSync(profile, { recursive: true, force: true });
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
  `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
  '--headless=new', '--disable-gpu', '--no-first-run', '--autoplay-policy=no-user-gesture-required',
  '--window-size=1680,1200',
  'file:///C:/Users/trant/pex-ev-cockpit/my-web/JDM%20cars/index.html',
], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let target = null;
for (let i = 0; i < 40 && !target; i++) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    target = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
  } catch { /* retry */ }
  if (!target) await sleep(250);
}
if (!target) throw new Error('no CDP page target');

const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
let nextId = 1;
const pending = new Map();
const pageErrors = [];
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { res, rej } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) rej(new Error(JSON.stringify(msg.error))); else res(msg.result);
    return;
  }
  if (msg.method === 'Runtime.exceptionThrown') {
    pageErrors.push('exception: ' + (msg.params.exceptionDetails?.text || '') + ' ' + (msg.params.exceptionDetails?.exception?.description || ''));
  } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
    pageErrors.push('console.error: ' + (msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' '));
  } else if (msg.method === 'Log.entryAdded' && msg.params.entry?.level === 'error') {
    pageErrors.push('log.error: ' + msg.params.entry.text);
  }
});
const send = (method, params = {}) => new Promise((res, rej) => {
  const id = nextId++;
  pending.set(id, { res, rej });
  ws.send(JSON.stringify({ id, method, params }));
});
const evalJs = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error('eval failed: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r.result.value;
};
const shot = async (name) => {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(base + name, Buffer.from(r.data, 'base64'));
  return name;
};

await send('Runtime.enable'); await send('Page.enable'); await send('Log.enable');
for (let i = 0; i < 40; i++) {
  const rs = await evalJs('document.readyState').catch(() => null);
  if (rs === 'complete') break;
  await sleep(250);
}
await sleep(2000);

const ids = ['ts-s1','ts-s2','ts-s3','ts-s1-best','ts-s2-best','ts-s3-best','ts-trap','ts-track-temp','ts-air-temp','ts-grip','ts-brake-force','ts-brake-press','ts-brake-bias','ts-brake-fade','ts-downforce','ts-cd','ts-fuel-label','ts-fuel','ts-soc','ts-range','ts-odometer','ts-trans-temp','ts-diff-temp','ts-gear-ratio'];
const rectsExpr = `(() => { const info = (sel) => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right), bottom: Math.round(r.bottom), scrollW: el.scrollWidth, clientW: el.clientWidth, scrollH: el.scrollHeight, clientH: el.clientHeight }; }; return { innerW: innerWidth, innerH: innerHeight, docScrollW: document.documentElement.scrollWidth, bodyScrollW: document.body.scrollWidth, trackmap: info('#trackmap'), panel: info('#track-systems-panel'), bodyClass: document.body.className }; })()`;
const tsExpr = `(() => { const ids = ${JSON.stringify(ids)}; const out = {}; for (const id of ids) { const el = document.getElementById(id); out[id] = el ? el.textContent : null; } out._speed = document.querySelector('#speed-value')?.textContent ?? null; out._rpm = document.querySelector('#rpm-value')?.textContent ?? null; out._gear = document.querySelector('#gear-value')?.textContent ?? null; out._ignition = document.querySelector('#ignition')?.textContent ?? null; out._status = document.querySelector('#simulation-status')?.textContent ?? null; return out; })()`;

const result = {};
result.initialRects = await evalJs(rectsExpr);
result.initialTs = await evalJs(tsExpr);

await evalJs(`document.querySelector('#ignition')?.click(); 'clicked'`);
await sleep(1000);
await evalJs(`document.querySelector('[data-drive-mode="demo"]')?.click(); 'clicked'`);
await sleep(7000);
result.afterDemoRun = await evalJs(tsExpr);
result.demoPressed = await evalJs(`document.querySelector('[data-drive-mode="demo"]')?.getAttribute('aria-pressed')`);

await evalJs(`document.querySelector('[data-drive-mode="at"]')?.click(); 'clicked'`);
await sleep(800);
result.atState = await evalJs(`({ pressed: document.querySelector('[data-drive-mode="at"]')?.getAttribute('aria-pressed'), status: document.querySelector('#simulation-status')?.textContent ?? null })`);
await evalJs(`document.querySelector('[data-drive-mode="mt"]')?.click(); 'clicked'`);
await sleep(800);
result.mtState = await evalJs(`({ pressed: document.querySelector('[data-drive-mode="mt"]')?.getAttribute('aria-pressed'), status: document.querySelector('#simulation-status')?.textContent ?? null })`);

await evalJs(`document.querySelector('#tuning-toggle')?.click(); 'clicked'`);
await sleep(600);
result.tuningOpen = await evalJs(`document.querySelector('#tuning-dialog')?.open ?? null`);
await evalJs(`document.querySelector('#tuning-dialog')?.close?.(); 'closed'`);
await sleep(300);

await evalJs(`document.querySelector('#garage-toggle')?.click(); 'clicked'`);
await sleep(600);
result.garageState = await evalJs(`({ expanded: document.querySelector('#garage-toggle')?.getAttribute('aria-expanded'), galleryHidden: document.querySelector('#jdm-gallery')?.hidden ?? null })`);
await evalJs(`document.querySelector('#garage-toggle')?.click(); 'clicked'`);
await sleep(300);

const setViewport = async (width, height, mobile = false) => {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await sleep(900);
};
await setViewport(900, 1100);
result.tabletRects = await evalJs(rectsExpr);
await setViewport(420, 900, true);
result.mobileRects = await evalJs(rectsExpr);

await setViewport(1680, 1050);
await send('Emulation.clearDeviceMetricsOverride').catch(() => {});
await sleep(500);
await evalJs(`document.querySelector('#full-cockpit-btn')?.click(); 'clicked'`);
await sleep(1200);
result.fullDesktopRects = await evalJs(rectsExpr);
result.fullDesktopShot = await shot('.cdp-full-desktop.png');

await setViewport(420, 900, true);
await sleep(800);
result.fullMobileRects = await evalJs(rectsExpr);
await evalJs(`document.querySelector('#track-systems-panel')?.scrollIntoView({ block: 'center' }); 'scrolled'`);
await sleep(600);
result.fullMobileShot = await shot('.cdp-full-mobile.png');

await evalJs(`document.querySelector('.full-cockpit-exit')?.click(); 'exited'`);
await sleep(800);
result.afterExit = await evalJs(`({ bodyClass: document.body.className, pressed: document.querySelector('#full-cockpit-btn')?.getAttribute('aria-pressed') })`);

result.pageErrors = pageErrors;
console.log(JSON.stringify(result, null, 2));

ws.close();
chrome.kill();
process.exit(0);
