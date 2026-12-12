// ignition-probe.cjs — bật Ignition qua localhost, xem RPM/tốc độ có đổi không, bắt lỗi audio.
const { chromium } = require('C:\\Users\\trant\\playwright-test\\playwright-test\\node_modules\\playwright-core');
(async () => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ channel: 'chrome' }); }
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errs = [], net = [];
  page.on('pageerror', (e) => errs.push('PE:' + e.message.slice(0, 200)));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('CE:' + m.text().slice(0, 220)); });
  page.on('requestfailed', (r) => net.push('FAIL ' + r.url().split('/').pop() + ' :: ' + (r.failure() || {}).errorText));
  page.on('response', (r) => { if (r.status() >= 400) net.push(r.status() + ' ' + r.url()); });
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'load' }).catch((e) => errs.push('GOTO:' + e.message.slice(0, 150)));
  await page.waitForTimeout(2500);
  const snap = () => page.evaluate(() => ({
    ign: document.querySelector('#ignition')?.textContent.trim(),
    engineOn: document.body.classList.contains('engine-on'),
    rpmText: document.querySelector('#rpm-value')?.textContent.trim(),
    speed: document.querySelector('#speed-value')?.textContent.trim(),
    gear: document.querySelector('#gear-value')?.textContent.trim(),
    roadSpeed: document.querySelector('#road-speed-value')?.textContent.trim(),
    audioEls: [...document.querySelectorAll('audio')].map((a) => a.currentSrc.split('/').pop() + ' paused=' + a.paused + ' t=' + a.currentTime.toFixed(1)),
  }));
  console.log('BEFORE ' + JSON.stringify(await snap()));
  await page.locator('#ignition').click({ timeout: 4000 }).catch((e) => console.log('CLICK FAIL ' + String(e.message).slice(0, 150)));
  for (let i = 0; i < 3; i++) {
    await page.waitForTimeout(2000);
    console.log('AFTER +' + (2 * (i + 1)) + 's ' + JSON.stringify(await snap()));
  }
  console.log('NET ' + (net.length ? net.slice(0, 8).join(' || ') : 'none'));
  console.log('ERRORS ' + (errs.length ? errs.slice(0, 8).join(' || ') : 'none'));
  await browser.close();
})().catch((e) => { console.error('FATAL', e); process.exit(2); });
