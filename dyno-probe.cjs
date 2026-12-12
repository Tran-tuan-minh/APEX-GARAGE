// dyno-probe.cjs — bật Ignition, đọc 6 ô dyno dynamics + Live HP/Nm theo thời gian.
const { chromium } = require('C:\\Users\\trant\\playwright-test\\playwright-test\\node_modules\\playwright-core');
const path = require('path');

const IDS = ['dyno-whp-value','dyno-tractive-value','dyno-accel-value','dyno-aero-value','dyno-rolling-value','dyno-ptw-value','dyno-hp-value','dyno-torque-value'];

async function scenario(browser, label, url) {
  console.log('\n=== ' + label + ' ' + url + ' ===');
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push('PE:' + e.message.slice(0, 200)));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('CE:' + m.text().slice(0, 200)); });
  await page.goto(url, { waitUntil: 'load', timeout: 15000 }).catch((e) => errs.push('GOTO:' + e.message.slice(0, 150)));
  await page.waitForTimeout(2000);
  const snap = () => page.evaluate((ids) => {
    const out = {
      mainReady: window.__apexMainReady === true,
      fallbackReady: window.__apexFallbackReady === true,
      ign: document.querySelector('#ignition')?.textContent.trim(),
      engineOn: document.body.classList.contains('engine-on'),
      rpm: document.querySelector('#rpm-value')?.textContent.trim(),
      speed: document.querySelector('#speed-value')?.textContent.trim(),
    };
    for (const id of ids) out[id] = document.getElementById(id)?.textContent.trim() ?? null;
    return out;
  }, IDS);
  console.log('BEFORE ' + JSON.stringify(await snap().catch((e) => ({ err: String(e).slice(0, 200) }))));
  await page.locator('#ignition').click({ timeout: 4000 }).catch((e) => console.log('CLICK FAIL ' + String(e.message).slice(0, 150)));
  for (const wait of [1500, 2500, 3000]) {
    await page.waitForTimeout(wait);
    console.log('AFTER +' + wait + 'ms ' + JSON.stringify(await snap().catch((e) => ({ err: String(e).slice(0, 200) }))));
  }
  console.log('ERRORS ' + (errs.length ? errs.slice(0, 8).join(' || ') : 'none'));
  await ctx.close();
}

(async () => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ channel: 'chrome' }); }
  const fileUrl = 'file:///' + path.join('C:', 'Users', 'trant', 'pex-ev-cockpit', 'my-web', 'JDM cars', 'index.html').replace(/\\/g, '/');
  await scenario(browser, 'FILE', fileUrl);
  await scenario(browser, 'HTTP', 'http://127.0.0.1:5173/');
  await browser.close();
})().catch((e) => { console.error('FATAL', e); process.exit(2); });
