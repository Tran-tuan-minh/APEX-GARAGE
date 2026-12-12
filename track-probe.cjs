// track-probe.cjs — real clicks: Garage, scene cards, AUTO DEMO / AT / MT, ignition + telemetry.
const { chromium } = require('C:\\Users\\trant\\playwright-test\\playwright-test\\node_modules\\playwright-core');
const path = require('path');
const FILE_URL = 'file:///' + path.join('C:', 'Users', 'trant', 'pex-ev-cockpit', 'my-web', 'JDM cars', 'index.html').replace(/\\/g, '/');
async function run(page, label) {
  const errs = [];
  page.on('pageerror', (e) => errs.push('PE:' + e.message.slice(0, 160)));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('CE:' + m.text().slice(0, 160)); });
  await page.goto(label === 'HTTP' ? 'http://127.0.0.1:5173/' : FILE_URL, { waitUntil: 'load' }).catch((e) => errs.push('GOTO:' + e.message.slice(0, 120)));
  await page.waitForTimeout(2200);
  const snap = () => page.evaluate(() => ({
    scene: document.body.dataset.scene,
    garageOpen: document.querySelector('#jdm-gallery')?.classList.contains('is-open') || false,
    demo: document.querySelector('[data-drive-mode="demo"]')?.getAttribute('aria-pressed'),
    at: document.querySelector('[data-drive-mode="at"]')?.getAttribute('aria-pressed'),
    status: document.querySelector('#simulation-status')?.textContent.trim(),
    gearLabel: document.querySelector('#gear-mode-label')?.textContent.trim(),
    rpm: document.querySelector('#rpm-value')?.textContent.trim(),
    speed: document.querySelector('#speed-value')?.textContent.trim(),
    roadSpeed: document.querySelector('#road-speed-value')?.textContent.trim(),
    gear: document.querySelector('#gear-value')?.textContent.trim(),
    trackS1: document.getElementById('ts-s1')?.textContent.trim(),
    trackS2: document.getElementById('ts-s2')?.textContent.trim(),
    sceneFront: document.getElementById('scene-bg-front')?.style.backgroundImage,
    sceneBack: document.getElementById('scene-bg-back')?.style.backgroundImage,
  }));
  const hit = async (sel) => {
    const r = await page.evaluate((s) => {
      const el = document.querySelector(s); if (!el) return 'missing';
      const b = el.getBoundingClientRect();
      const top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
      return (top === el || el.contains(top) || top?.contains(el)) ? 'self' : (top ? top.tagName + '.' + (top.id || top.className || '').toString().slice(0, 40) : 'none') + ' rect=' + Math.round(b.width) + 'x' + Math.round(b.height);
    }, sel);
    let ok = 'skip';
    try { await page.locator(sel).click({ timeout: 3500 }); ok = 'click-ok'; }
    catch (e) { ok = 'FAIL:' + String(e.message).slice(0, 120); }
    console.log(label + ' HIT ' + sel + ' top=' + r + ' ' + ok);
  };
  console.log(label + ' BEFORE ' + JSON.stringify(await snap()));
  await hit('#garage-toggle');
  await page.waitForTimeout(600);
  console.log(label + ' GARAGE ' + JSON.stringify(await snap()));
  await hit('[data-scene="fuji"]');
  await page.waitForTimeout(900);
  console.log(label + ' FUJI ' + JSON.stringify(await snap()));
  await hit('[data-scene="garage"]');
  await page.waitForTimeout(500);
  await hit('#garage-toggle');
  await page.waitForTimeout(500);
  await hit('#ignition');
  await page.waitForTimeout(1500);
  await hit('[data-drive-mode="demo"]');
  await page.waitForTimeout(2500);
  console.log(label + ' DEMO+IGN ' + JSON.stringify(await snap()));
  await page.waitForTimeout(2500);
  console.log(label + ' DEMO+IGN2 ' + JSON.stringify(await snap()));
  await hit('[data-drive-mode="at"]');
  await page.waitForTimeout(1200);
  console.log(label + ' AT ' + JSON.stringify(await snap()));
  await hit('[data-drive-mode="mt"]');
  await page.waitForTimeout(1200);
  console.log(label + ' MT ' + JSON.stringify(await snap()));
  console.log(label + ' ERRORS ' + (errs.length ? errs.slice(0, 6).join(' || ') : 'none'));
}
(async () => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ channel: 'chrome' }); }
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await run(await ctx.newPage(), 'HTTP');
  await run(await ctx.newPage(), 'FILE');
  await browser.close();
})().catch((e) => { console.error('FATAL', e); process.exit(2); });
