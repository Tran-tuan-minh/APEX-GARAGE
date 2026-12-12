const { chromium } = require('C:\\Users\\trant\\playwright-test\\playwright-test\\node_modules\\playwright-core');
(async () => {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ channel: 'chrome' }); }
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  page.on('pageerror', (e) => console.log('PE:' + e.message.slice(0, 150)));
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'load', timeout: 15000 });
  await page.waitForTimeout(1800);
  const read = () => page.evaluate(() => {
    const cs = getComputedStyle(document.body);
    const btn = document.querySelector('#car-selector button[data-car="f1"]');
    return {
      car: document.body.dataset.car,
      vehicleAccent: cs.getPropertyValue('--vehicle-accent').trim(),
      f1Var: cs.getPropertyValue('--f1').trim(),
      btnAccent: btn ? getComputedStyle(btn).getPropertyValue('--car-accent').trim() : null,
      btnBg: btn && btn.classList.contains('active') ? getComputedStyle(btn).backgroundColor : null,
    };
  });
  console.log('DEFAULT ' + JSON.stringify(await read()));
  await page.locator('#car-selector button[data-car="f1"]').click({ timeout: 5000 });
  await page.waitForTimeout(900);
  console.log('F1 ' + JSON.stringify(await read()));
  await browser.close();
})().catch((e) => { console.error('FATAL', e); process.exit(2); });
