// interact-probe.cjs — real mouse-click test: HTTP server vs file:// direct open.
const { chromium } = require('C:\\Users\\trant\\playwright-test\\playwright-test\\node_modules\\playwright-core');
(async () => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ channel: 'chrome' }); }
  async function test(label, url) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push('PE:' + e.message.slice(0, 160)));
    page.on('console', (m) => { if (m.type() === 'error') errs.push('CE:' + m.text().slice(0, 180)); });
    await page.goto(url, { waitUntil: 'load' }).catch((e) => errs.push('GOTO:' + e.message.slice(0, 120)));
    await page.waitForTimeout(2000);
    const hits = await page.evaluate(() => {
      const sels = ['#ignition', '#tuning-toggle', '#garage-toggle', '#demo-toggle', '#car-selector button[data-car="rx7"]'];
      return sels.map((sel) => {
        const e = document.querySelector(sel);
        if (!e) return sel + ' NOTFOUND';
        const r = e.getBoundingClientRect();
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        const name = hit ? (hit.id ? '#' + hit.id : hit.tagName + '.' + String(hit.className).slice(0, 40)) : 'null';
        return sel + ' top=' + name + ' self=' + (hit === e || e.contains(hit));
      });
    });
    console.log('== ' + label + ' elementFromPoint ==');
    hits.forEach((h) => console.log('  ' + h));
    async function click(sel, name) {
      try { await page.locator(sel).click({ timeout: 3000 }); console.log(label + ' CLICK ' + name + ' ok'); }
      catch (e) { console.log(label + ' CLICK ' + name + ' FAIL ' + String(e.message).slice(0, 180).replace(/\n/g, ' ')); }
    }
    const snap = () => page.evaluate(() => ({
      ign: document.querySelector('#ignition')?.textContent.trim(),
      pressed: document.querySelector('#ignition')?.getAttribute('aria-pressed'),
      car: document.querySelector('#cockpit-car-name')?.textContent.trim(),
      activeCar: document.querySelector('#car-selector button.active')?.dataset.car,
      garageOpen: document.querySelector('#jdm-gallery')?.classList.contains('is-open'),
      tuningOpen: document.querySelector('#tuning-dialog')?.open,
    }));
    console.log(label + ' BEFORE ' + JSON.stringify(await snap()));
    await click('#ignition', 'ignition');
    await page.waitForTimeout(500);
    console.log(label + ' AFTER_IGN ' + JSON.stringify(await snap()));
    await click('#car-selector button[data-car="rx7"]', 'car-rx7');
    await page.waitForTimeout(500);
    console.log(label + ' AFTER_CAR ' + JSON.stringify(await snap()));
    await click('#garage-toggle', 'garage-open');
    await page.waitForTimeout(500);
    console.log(label + ' AFTER_GARAGE_OPEN ' + JSON.stringify(await snap()));
    await click('#garage-toggle', 'garage-close');
    await page.waitForTimeout(500);
    await click('#tuning-toggle', 'tuning');
    await page.waitForTimeout(500);
    console.log(label + ' AFTER_TUNING ' + JSON.stringify(await snap()));
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(300);
    console.log(label + ' ERRORS ' + (errs.length ? errs.slice(0, 6).join(' || ') : 'none'));
    await ctx.close();
  }
  await test('HTTP', 'http://127.0.0.1:5173/');
  await test('FILE', 'file:///C:/Users/trant/pex-ev-cockpit/my-web/JDM%20cars/index.html');
  await browser.close();
})().catch((e) => { console.error('FATAL', e); process.exit(2); });
