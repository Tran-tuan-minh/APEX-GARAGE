// file-audio-probe.cjs — verify file:// fallback audio+telemetry animation.
const { chromium } = require('C:\\Users\\trant\\playwright-test\\playwright-test\\node_modules\\playwright-core');
const path = require('path');
const url = 'file:///' + path.join('C:', 'Users', 'trant', 'pex-ev-cockpit', 'my-web', 'JDM cars', 'index.html').replace(/\\/g, '/');
(async () => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ channel: 'chrome' }); }
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push('PE:' + e.message.slice(0, 180)));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('CE:' + m.text().slice(0, 180)); });
  await page.goto(url, { waitUntil: 'load' }).catch((e) => errs.push('GOTO:' + e.message.slice(0, 150)));
  await page.waitForTimeout(1800);
  await page.locator('#ignition').click({ timeout: 4000 }).catch((e) => console.log('CLICK FAIL ' + String(e.message).slice(0, 150)));
  const seen = [];
  for (let i = 0; i < 3; i++) {
    await page.waitForTimeout(2000);
    seen.push(await page.evaluate(() => ({
      rpm: document.querySelector('#rpm-value')?.textContent.trim(),
      speed: document.querySelector('#speed-value')?.textContent.trim(),
      audios: [...document.querySelectorAll('audio')].map((a) => a.currentSrc.split('/').pop() + ' paused=' + a.paused + ' t=' + a.currentTime.toFixed(1) + ' rate=' + a.playbackRate.toFixed(2)),
    })));
  }
  console.log('SEEN ' + JSON.stringify(seen));
  console.log('ERRORS ' + (errs.length ? errs.slice(0, 6).join(' || ') : 'none'));
  await browser.close();
})().catch((e) => { console.error('FATAL', e); process.exit(2); });
