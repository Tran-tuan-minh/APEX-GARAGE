const { chromium } = require('C:\\Users\\trant\\playwright-test\\playwright-test\\node_modules\\playwright-core');
const path = require('path');
(async () => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ channel: 'chrome' }); }
  const page = await (await browser.newContext({ viewport: { width: 900, height: 900 }, deviceScaleFactor: 2 })).newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message.slice(0, 150)));
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'load', timeout: 15000 }).catch((e) => errs.push('GOTO ' + e.message.slice(0, 100)));
  await page.waitForTimeout(1500);
  await page.locator('#help-button').click({ timeout: 5000 }).catch((e) => console.log('CLICK FAIL ' + String(e.message).slice(0, 120)));
  await page.waitForTimeout(500);
  const info = await page.evaluate(async () => {
    const kbds = [...document.querySelectorAll('#help-content .help-list kbd')];
    const cssText = await fetch('styles.css', { cache: 'no-store' }).then((r) => r.text()).catch(() => '');
    const idx = cssText.indexOf('.help-list kbd');
    const dlg = document.getElementById('help-dialog');
    return {
      open: dlg ? dlg.open : null,
      kbds: kbds.map((k) => {
        const cs = getComputedStyle(k);
        return { text: k.textContent, transform: cs.textTransform, fontSize: cs.fontSize, fontFamily: cs.fontFamily };
      }),
      cssHasRule: idx >= 0,
      cssRuleText: idx >= 0 ? cssText.slice(idx, idx + 80) : null,
    };
  });
  console.log('KBD ' + JSON.stringify(info));
  console.log('ERRORS ' + (errs.length ? errs.slice(0, 3).join(' || ') : 'none'));
  await page.locator('#help-dialog').screenshot({ path: path.join(__dirname, 'instruction-dialog-crop.png') }).catch((e) => console.log('CROP FAIL ' + String(e.message).slice(0, 120)));
  await browser.close();
})().catch((e) => { console.error('FATAL', e); process.exit(2); });
