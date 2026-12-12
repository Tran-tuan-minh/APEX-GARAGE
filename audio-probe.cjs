// audio-probe.cjs — check WebAudio state after Ignition click on localhost.
const { chromium } = require('C:\\Users\\trant\\playwright-test\\playwright-test\\node_modules\\playwright-core');
(async () => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ channel: 'chrome' }); }
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push('PE:' + e.message.slice(0, 200)));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('CE:' + m.text().slice(0, 220)); });
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'load' }).catch((e) => errs.push('GOTO:' + e.message.slice(0, 150)));
  await page.waitForTimeout(2000);
  await page.locator('#ignition').click({ timeout: 4000 }).catch((e) => console.log('CLICK FAIL ' + String(e.message).slice(0, 150)));
  await page.waitForTimeout(3500);
  const info = await page.evaluate(async () => {
    const sndBtn = document.querySelector('#sound-mute-btn');
    const muteBtn = document.querySelector('#mute-toggle');
    // fetch thử file mp3 như audio.js đang làm
    let fetchTest = 'skip';
    try {
      const res = await fetch('assets/audio/Toyata%20Supra%20MK4.mp3');
      fetchTest = 'status ' + res.status + ' type ' + res.headers.get('content-type');
    } catch (e) { fetchTest = 'ERR ' + e.message; }
    return {
      mainReady: window.__apexMainReady === true,
      fallbackReady: window.__apexFallbackReady === true,
      soundBtn: sndBtn ? sndBtn.textContent.trim() : null,
      muteBtn: muteBtn ? muteBtn.textContent.trim() : null,
      rpm: document.querySelector('#rpm-value')?.textContent.trim(),
      speed: document.querySelector('#speed-value')?.textContent.trim(),
      fetchTest,
    };
  });
  console.log('INFO ' + JSON.stringify(info));
  console.log('ERRORS ' + (errs.length ? errs.slice(0, 8).join(' || ') : 'none'));
  await browser.close();
})().catch((e) => { console.error('FATAL', e); process.exit(2); });
