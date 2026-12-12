const { chromium } = require('C:\\Users\\trant\\playwright-test\\playwright-test\\node_modules\\playwright-core');
const path = require('path');
async function scenario(browser, label, url) {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message.slice(0, 150)));
  await page.goto(url, { waitUntil: 'load', timeout: 15000 }).catch((e) => errs.push('GOTO ' + e.message.slice(0, 100)));
  await page.waitForTimeout(1800);
  const before = await page.evaluate(() => {
    const b = document.querySelector('#help-button');
    const h = document.querySelector('#header');
    const r = b ? b.getBoundingClientRect() : null;
    return {
      exists: !!b,
      text: b ? b.textContent.trim() : null,
      inHeader: !!(b && h && h.contains(b)),
      headerTop: h ? Math.round(h.getBoundingClientRect().top) : null,
      btnTop: r ? Math.round(r.top) : null,
      controls: b ? b.getAttribute('aria-controls') : null,
      dialogOpen: (() => { const d = document.querySelector('#help-dialog'); return d ? d.open : null; })(),
      contentHasCatalog: (document.querySelector('#help-content')?.textContent || '').includes('Các nút'),
    };
  });
  console.log(label + ' BEFORE ' + JSON.stringify(before));
  await page.locator('#help-button').click({ timeout: 5000 }).catch((e) => console.log(label + ' CLICK FAIL ' + String(e.message).slice(0, 150)));
  await page.waitForTimeout(700);
  const after = await page.evaluate(() => {
    const d = document.querySelector('#help-dialog');
    return { open: d ? d.open : null, expanded: document.querySelector('#help-button')?.getAttribute('aria-expanded'), visible: d ? getComputedStyle(d).display !== 'none' : null };
  });
  console.log(label + ' AFTER ' + JSON.stringify(after));
  console.log(label + ' ERRORS ' + (errs.length ? errs.slice(0, 3).join(' || ') : 'none'));
}
(async () => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ channel: 'chrome' }); }
  const fileUrl = 'file:///' + path.join('C:', 'Users', 'trant', 'pex-ev-cockpit', 'my-web', 'JDM cars', 'index.html').replace(/\\/g, '/');
  await scenario(browser, 'FILE', fileUrl);
  await scenario(browser, 'HTTP', 'http://127.0.0.1:5173/');
  // Extra check: dialog layout + risky characters, with screenshot (HTTP path)
  {
    const page = await (await browser.newContext({ viewport: { width: 900, height: 900 } })).newPage();
    await page.goto('http://127.0.0.1:5173/', { waitUntil: 'load', timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1500);
    await page.locator('#help-button').click({ timeout: 5000 }).catch((e) => console.log('SHOT CLICK FAIL ' + String(e.message).slice(0, 120)));
    await page.waitForTimeout(500);
    const info = await page.evaluate(() => {
      const el = document.getElementById('help-content');
      const txt = el ? el.textContent : '';
      const risky = !txt ? [] : [...txt].filter((c) => ['\u2190','\u2191','\u2192','\u2193','\u00B7','\u2014','\u25B2','\u25BC','\u2753'].includes(c)).map((c) => 'U+' + c.codePointAt(0).toString(16).toUpperCase());
      const sections = [...document.querySelectorAll('#help-content .help-section')].map((s) => s.textContent.trim());
      const items = document.querySelectorAll('#help-content .help-list li').length;
      return { open: document.getElementById('help-dialog')?.open, sections, items, risky: [...new Set(risky)] };
    });
    console.log('SHOT ' + JSON.stringify(info));
    await page.screenshot({ path: path.join(__dirname, 'instruction-shot.png') });
    await page.locator('#close-help').click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(__dirname, 'instruction-topbar.png') });
  }
  await browser.close();
})().catch((e) => { console.error('FATAL', e); process.exit(2); });
