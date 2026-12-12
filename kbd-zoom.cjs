const { chromium } = require('C:\\Users\\trant\\playwright-test\\playwright-test\\node_modules\\playwright-core');
const path = require('path');
(async () => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ channel: 'chrome' }); }
  const ctx = await browser.newContext({ viewport: { width: 900, height: 900 }, deviceScaleFactor: 3 });
  const page = await ctx.newPage();
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'load', timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(1500);
  await page.locator('#help-button').click({ timeout: 5000 }).catch((e) => console.log('CLICK FAIL ' + String(e.message).slice(0, 120)));
  await page.waitForTimeout(500);
  const info = await page.evaluate(() => {
    const k = document.querySelector('#help-content .help-list kbd');
    if (!k) return null;
    const cs = getComputedStyle(k);
    return {
      text: k.textContent,
      transform: cs.textTransform,
      variantCaps: cs.fontVariantCaps,
      fontVariant: cs.fontVariant,
      font: cs.font,
      rect: (() => { const r = k.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; })(),
    };
  });
  console.log('KBDZOOM ' + JSON.stringify(info));
  await page.locator('#help-content .help-list kbd').first().screenshot({ path: path.join(__dirname, 'kbd-one.png') }).catch((e) => console.log('SHOT1 FAIL ' + String(e.message).slice(0, 120)));
  await page.locator('#help-content .help-list').first().screenshot({ path: path.join(__dirname, 'kbd-list.png') }).catch((e) => console.log('SHOT2 FAIL ' + String(e.message).slice(0, 120)));
  await browser.close();
})().catch((e) => { console.error('FATAL', e); process.exit(2); });
