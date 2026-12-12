// e2e.cjs — Playwright E2E journey: Ignition (Mute/Unmute) -> Supra (hold W 3s, release) -> F1 LEDs/telemetry -> REC -> Export CSV -> Full Cockpit (F) -> EV.
// Chặng 4 adds: Tuning slider, Ignition toggle x2, EXPORT .CSV download capture, FULL COCKPIT class/keyboard toggle.
// Run: node tests/e2e.cjs   (screenshots -> tests/screenshots/)
const http = require('http');
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'screenshots');
fs.mkdirSync(OUT, { recursive: true });
let pw = null;
try { pw = require('playwright-core'); } catch (e) { console.log('WARN playwright-core chua cai:', e.message); }

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4' };
function startServer(port) {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
      const filePath = path.join(DIR, rel);
      if (!filePath.startsWith(DIR)) { res.writeHead(403); return res.end('Forbidden'); }
      fs.readFile(filePath, (err, data) => {
        if (err) { res.writeHead(404); return res.end('Not found'); }
        res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
        res.end(data);
      });
    });
    srv.listen(port, '127.0.0.1', () => resolve({ srv, port }));
  });
}

const txt = (page, sel) => page.locator(sel).textContent().then(t => (t || '').trim()).catch(() => '');
const num = (page, sel) => txt(page, sel).then(t => parseFloat(t) || 0);
const boostPct = (page) => page.locator('.boost-fill').evaluate(el => {
  if (!el || !el.parentElement) return 0;
  const pw2 = parseFloat(getComputedStyle(el.parentElement).width);
  return pw2 > 0 ? parseFloat(getComputedStyle(el).width) / pw2 * 100 : 0;
}).catch(() => 0);
const ledLit = (page) => page.locator('#led-row .led').evaluateAll(els => els.filter(e => parseFloat(getComputedStyle(e).opacity) > 0.9).length).catch(() => 0);
const canvasBusy = (page) => page.evaluate(() => {
  const c = document.getElementById('telemetry-canvas');
  if (!c) return 0;
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let n = 0;
  // Background is #0f172a (15,23,42); count pixels that differ (drawn lines).
  for (let i = 0; i < d.length; i += 4) {
    if (Math.abs(d[i] - 15) > 12 || Math.abs(d[i + 1] - 23) > 12 || Math.abs(d[i + 2] - 42) > 12) n++;
  }
  return n;
}).catch(() => 0);
const overflowX = (page) => page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)).catch(() => 999);
// FPS: read the rAF counter installed via addInitScript (see runJourney), delta over the window.
const measureFps = (page, ms = 2000) => page.evaluate(async (dur) => {
  const c0 = window.__rafCount || 0, t0 = performance.now();
  await new Promise(r => setTimeout(r, dur));
  const dt = (performance.now() - t0) / 1000;
  return Math.round(((window.__rafCount || 0) - c0) / dt);
}, ms).catch(() => 0);

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`);
}
async function runJourney(browser, vp, isMobile, label, PORT) {
  console.log(`\n===== ${label} (${vp.width}x${vp.height}) =====`);
  const ctx = await browser.newContext({ viewport: vp, isMobile, hasTouch: isMobile, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${r.url()}`); });
  // rAF counter from page start (headless throttles rAF inside evaluate promises).
  await page.addInitScript(() => {
    window.__rafCount = 0;
    const tick = () => { window.__rafCount++; requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#ignition');
  await page.waitForTimeout(900);
  const ox0 = await overflowX(page);
  check(`${label}: trang tai, khong overflow ngang`, ox0 <= 1, `overflowX=${ox0}px`);
  await page.screenshot({ path: path.join(OUT, `${label}-01-initial.png`) });

  // Chặng 4: Tuning Setup (Supra: boost slider 0.8 -> 1.8 Bar) + Ignition Mute/Unmute
  console.log('  step: tuning setup');
  await page.locator('#tuning-toggle').click({ timeout: 8000 });
  await page.waitForTimeout(300);
  await page.locator('#tuning-boost').evaluate((el) => { el.value = '1.8'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.waitForTimeout(300);
  const boostVal = await txt(page, '#tuning-boost-val');
  check(`${label}: Tuning - Boost slider doi gia tri`, /1\.8/.test(boostVal || ''), `boostVal="${boostVal}"`);
  await page.locator('#close-tuning').click({ timeout: 8000 }).catch(() => {});
  await page.locator('#tuning-boost').evaluate((el) => { el.value = '0.8'; el.dispatchEvent(new Event('input', { bubbles: true })); }).catch(() => {});

  // Ignition -> Supra -> hold W ~3s
  console.log('  step: click ignition');
  await page.locator('#ignition').click({ timeout: 8000 });
  const ignOn1 = await page.locator('#ignition').getAttribute('aria-pressed');
  // Mute/Unmute: tat roi bat lai ngay (AudioContext create/suspend/resume khong loi)
  await page.locator('#ignition').click({ timeout: 8000 });
  const ignOff = await page.locator('#ignition').getAttribute('aria-pressed');
  await page.locator('#ignition').click({ timeout: 8000 });
  const ignOn2 = await page.locator('#ignition').getAttribute('aria-pressed');
  check(`${label}: Ignition Mute/Unmute toggle`, ignOn1 === 'true' && ignOff === 'false' && ignOn2 === 'true', `on=${ignOn1} off=${ignOff} on2=${ignOn2}`);
  // Phase 4: ENGINE & TURBO SOUND widget (mute toggle + JDM profile buttons)
  console.log('  step: sound widget');
  await page.locator('#sound-widget').scrollIntoViewIfNeeded().catch(() => {});
  await page.waitForTimeout(300);
  const sndCount = await page.locator('#sound-profile-select option').count();
  
      // Phase 6: widget mute o goc tren-phai man hinh (fixed), mute truoc Ignition duoc giu nguyen
      const sndBox = await page.locator('#sound-widget').boundingBox().catch(() => null);
      check(`${label}: widget SOUND o goc tren-phai man hinh`, !!sndBox && sndBox.y < 160 && sndBox.x + sndBox.width > vp.width - 40, sndBox ? 'x=' + Math.round(sndBox.x) + ' y=' + Math.round(sndBox.y) + ' vpW=' + vp.width : 'no-box');
      const preMute = await page.evaluate(() => document.querySelector('#sound-mute-btn').getAttribute('aria-pressed'));
      check(`${label}: nut SOUND dang doc lap voi Ignition (pressed tu ban dau)`, preMute === 'false' && sndBox !== null, 'pressed=' + preMute + ' box=' + !!sndBox);

      check(`${label}: widget ENGINE & TURBO SOUND co 5 preset JDM`, sndCount === 5, `count=${sndCount}`);
  await page.locator('#sound-mute-btn').click({ timeout: 8000, force: true }).catch(() => {});
  await page.waitForTimeout(200);
  const muted1 = await page.locator('#sound-mute-btn').getAttribute('aria-pressed');
  check(`${label}: nut MUTE tat tieng dong co`, muted1 === 'true', `pressed=${muted1}`);
  await page.locator('#sound-mute-btn').click({ timeout: 8000, force: true }).catch(() => {});
  await page.waitForTimeout(200);
  const muted2 = await page.locator('#sound-mute-btn').getAttribute('aria-pressed');
  check(`${label}: nut UNMUTE bat lai tieng`, muted2 === 'false', `pressed=${muted2}`);
  await page.locator('#sound-profile-select').selectOption('r34').catch(() => {});
  await page.waitForTimeout(200);
  const r34Val = await page.locator('#sound-profile-select').inputValue().catch(() => '');
  check(`${label}: chon preset RB26DETT (GT-R) active`, r34Val === 'r34', `value=${r34Val}`);
  await page.locator('#sound-profile-select').selectOption('supra').catch(() => {});
  await page.waitForTimeout(200);

  // --- Phase 5: JDM Garage & Maps — chon xe tu gallery + doi boi canh + thu/mo thanh ---
  console.log('  step: garage & maps');
  check(`${label}: co 6 the xe garage + 4 the boi canh`, (await page.locator('.garage-car-card[data-garage-car]').count()) === 6 && (await page.locator('.map-scene-card[data-scene]').count()) === 4,
    `cars=${await page.locator('.garage-car-card[data-garage-car]').count()} scenes=${await page.locator('.map-scene-card[data-scene]').count()}`);
  await page.locator('#garage-toggle').dispatchEvent('click').catch(() => {});
  await page.waitForTimeout(500);
  check(`${label}: mo Garage drawer truoc khi chon xe/boi canh`, await page.locator('#jdm-gallery').evaluate((el) => el.classList.contains('is-open')).catch(() => false), '');
  await page.locator('[data-detail-car="supra"]').evaluate((el) => el.click());
  const detailDialog = page.locator('#gallery-detail-dialog');
  const detailOpened = await detailDialog.evaluate((el) => el.open);
  await page.locator('#close-gallery-detail').click({ force: true });
  await page.waitForFunction(() => !document.getElementById('gallery-detail-dialog')?.open);
  check(`${label}: nut dong thong so xe dong dialog`, detailOpened && !(await detailDialog.evaluate((el) => el.open)), '');
  await page.locator('[data-garage-car="rx7"]').evaluate((el) => el.click()).catch(() => {});
  await page.waitForTimeout(400);
  const rx7Active = await page.locator('[data-garage-car="rx7"]').evaluate((el) => el.classList.contains('is-active')).catch(() => false);
  const rx7Badge = await page.locator('[data-garage-car="rx7"] .garage-active-label').isVisible().catch(() => false);
  const cockpitName = await page.locator('#cockpit-car-name').textContent().catch(() => '');
  const cockpitSpec = await page.locator('#cockpit-car-spec').textContent().catch(() => '');
  check(`${label}: click the RX-7 -> Dang lai (Active) + tieu de buong lai dung thong so`,
    rx7Active === true && rx7Badge === true && /RX-7/.test(cockpitName || '') && /9[.,]000 RPM/.test(cockpitSpec || '') && /276 HP/.test(cockpitSpec || ''),
    `active=${rx7Active} badge=${rx7Badge} name="${cockpitName}" spec="${cockpitSpec}"`);
  await page.locator('[data-garage-car="ae86"]').evaluate((el) => el.click()).catch(() => {});
  await page.waitForTimeout(300);
  const ae86Spec = await page.locator('#cockpit-car-spec').textContent().catch(() => '');
  check(`${label}: click the AE86 -> Boost 0 bar (NA) tren tieu de`, /Boost 0 bar/.test(ae86Spec || '') && /7[.,]800 RPM/.test(ae86Spec || ''), `spec="${ae86Spec}"`);
  await page.locator('[data-scene="fuji"]').evaluate((el) => el.click()).catch(() => {});
  await page.waitForTimeout(600);
  const sceneState = await page.evaluate(() => ({
    ds: document.body.dataset.scene,
    visible: Array.from(document.querySelectorAll('.scene-bg.is-visible')).map((el) => el.style.backgroundImage),
  })).catch(() => ({ ds: '', visible: [] }));
  check(`${label}: click the Fuji -> doi boi canh toan trang (cross-fade)`, sceneState.ds === 'fuji' && sceneState.visible.some((b) => b.includes('fuji.jpg')),
    `scene=${sceneState.ds} visible=${JSON.stringify(sceneState.visible)}`);
  await page.locator('[data-scene="garage"]').evaluate((el) => el.click()).catch(() => {});
  await page.waitForTimeout(300);
  const sceneBack = await page.locator('body').getAttribute('data-scene').catch(() => '');
  check(`${label}: ve boi canh Garage mac dinh`, sceneBack === 'garage', `scene=${sceneBack}`);
  await page.locator('#garage-toggle').click({ timeout: 8000, force: true }).catch(() => {});
  await page.waitForTimeout(300);
  const closed1 = await page.locator('#jdm-gallery').evaluate((el) => !el.classList.contains('is-open')).catch(() => false);
  const toggleExpanded = await page.locator('#garage-toggle').getAttribute('aria-expanded').catch(() => '');
  check(`${label}: nut mep duoi thu gon thanh JDM Garage & Maps`, closed1 === true && toggleExpanded === 'false', `closed=${closed1} expanded=${toggleExpanded}`);
  await page.locator('#garage-toggle').click({ timeout: 8000, force: true }).catch(() => {});
  await page.waitForTimeout(300);
  const reopened = await page.locator('#jdm-gallery').evaluate((el) => el.classList.contains('is-open')).catch(() => false);
  check(`${label}: nut mep duoi mo lai thanh JDM Garage & Maps`, reopened === true, `open=${reopened}`);
  await page.waitForTimeout(300);
  // reset ve Supra cho cac buoc tiep theo dung nhu journey cu
  await page.locator('[data-garage-car="supra"]').evaluate((el) => el.click()).catch(() => {});
  await page.waitForTimeout(300);

  await page.evaluate(() => document.getElementById('garage-backdrop')?.click()).catch(() => {});
  await page.waitForTimeout(300);
  console.log('  step: click supra');
  await page.locator('#car-selector button[data-car="supra"]').click({ timeout: 8000 });
  await page.waitForTimeout(400);
  await page.keyboard.down('w');
  const samples = [];
  for (let i = 0; i < 12; i++) {
    await page.waitForTimeout(250);
    // Single evaluate per sample: locator(auto-wait) stalls on the continuously re-rendering page.
    const s1 = await page.evaluate(() => {
      const n = (id) => parseFloat((document.getElementById(id)?.textContent || '').replace(/[^0-9.\-]/g, '')) || 0;
      const arc = document.getElementById('aux-gauge-arc');
      const off = arc ? parseFloat(getComputedStyle(arc).strokeDashoffset || '484') : 484;
      return { boost: n('aux-value'), speed: n('speed-value'), rpm: n('rpm-value'), boostPct: 100 - (off / 484) * 100 };
    });
    samples.push(s1);
  }
  await page.screenshot({ path: path.join(OUT, `${label}-02-supra-fullboost.png`) });
  await page.keyboard.up('w');
  const peak = samples.reduce((m, s) => (s.boost > m.boost ? s : m), samples[0] || { boost: -99 });
  check(`${label}: giu W 3s - Boost tang > 0.35 bar`, peak.boost > 0.35, `peak=${peak.boost}bar speed=${peak.speed}km/h rpm=${peak.rpm}`);
  check(`${label}: giu W 3s - toc do tang > 15 km/h`, (samples[samples.length - 1] || {}).speed > 15, 'speeds=' + samples.map(s => s.speed).join(','));
  check(`${label}: thanh Boost hien thi`, (peak.boostPct || 0) > 15, `width=${(peak.boostPct || 0).toFixed(1)}%`);

  // Release W -> boost decay (blow-off / flutter discharge)
  // Release W -> boost decay (blow-off / flutter discharge). Demo mode reapplies throttle
  // after key release, so switch it OFF first for a deterministic decay toward boostMin.
  await page.locator('#at-toggle').click({ timeout: 8000 });
  const after = [];
  const readBoost = () => page.evaluate(() => parseFloat((document.getElementById('aux-value')?.textContent || '').replace(/[^0-9.\-]/g, '') || 0));
  let decayed = null;
  for (let i = 0; i < 24; i++) {
    await page.waitForTimeout(250);
    const v = await readBoost();
    after.push(v);
    if (i >= 2 && v < peak.boost - 0.15) { decayed = v; break; }
  }
  const seqPeak = Math.max(peak.boost, ...after.filter(v => !Number.isNaN(v)));
  check(`${label}: nha W - Boost xa giam (discharge)`, decayed != null, `peak=${peak.boost}bar seqPeak=${seqPeak}bar decayedTo=${decayed} seq=${after.slice(0, 12).join(',')}`);
  await page.screenshot({ path: path.join(OUT, `${label}-03-supra-released.png`) });
  const fps1 = await measureFps(page);
  check(`${label}: FPS render (2s idle) >= 40`, fps1 >= 40, `fps=${fps1}`);

  // F1: shift lights + telemetry waveform
  console.log('  step: click f1');
  await page.locator('#car-selector button[data-car="f1"]').click({ timeout: 8000 });
  await page.waitForTimeout(300);
  check(`${label}: F1 - DRS light ton tai`, (await page.locator('#drs-light').count()) === 1, '');
  await page.keyboard.down('w');
  await page.waitForTimeout(2500);
  const lit = await ledLit(page);
  check(`${label}: F1 - Shift Lights co den sang`, lit >= 3, `lit=${lit}/15 speed=${await num(page, '#speed-value')}km/h gear=${await txt(page, '#gear-value')}`);
  await page.keyboard.up('w');
  await page.waitForTimeout(600);
  const busy = await canvasBusy(page);
  check(`${label}: F1 - bieu do Telemetry co du lieu`, busy > 50, `non-empty px=${busy}`);
  await page.screenshot({ path: path.join(OUT, `${label}-04-f1.png`) });

  // Stage 3: REC two runs -> COMPARE overlay + TIME DELTA badge
  // (force click: the blinking REC dot is animated, so Playwright's stability check never settles)
  console.log('  step: recorder A/B + compare');
  if ((await page.locator('#demo-toggle').getAttribute('aria-pressed')) !== 'true') await page.locator('#demo-toggle').click({ timeout: 8000 });
  await page.waitForTimeout(600);
  await page.locator('#rec-run-btn').click({ timeout: 8000, force: true });
  await page.waitForTimeout(11000);
  await page.locator('#rec-run-btn').click({ timeout: 8000, force: true });
  await page.waitForTimeout(11000);
  const slotA2 = await txt(page, '#slot-a-info');
  const slotB = await txt(page, '#slot-b-info');
  const badge = await txt(page, '#time-delta-value');
  const cmpPressed = await page.locator('#compare-btn').getAttribute('aria-pressed');
  const hasSlot = (t) => /m · /.test(t || '');
  check(`${label}: REC xong - Slot A/B hien thi quang duong + top speed`, hasSlot(slotA2) && hasSlot(slotB), `A="${slotA2}" B="${slotB}"`);
  check(`${label}: COMPARE tu bat sau khi du 2 luot`, cmpPressed === 'true', `aria-pressed=${cmpPressed}`);
  check(`${label}: TIME DELTA badge co gia tri (B vs A @100m)`, /^[+-]?\d+\.\d\d?s (FASTER|SLOWER)$/.test(badge || ''), `badge="${badge}"`);
  await page.locator('#telemetry').scrollIntoViewIfNeeded().catch(() => {});
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT, `${label}-06-compare.png`) });

  // Chặng 4: Export Telemetry CSV (download capture + header/rows validation)
  console.log('  step: export csv');
  const exportLabel = await txt(page, '#export-csv-btn');
  check(`${label}: nut EXPORT .CSV ton tai canh COMPARE`, /EXPORT/i.test(exportLabel || ''), `label="${exportLabel}"`);
  let csvOk = false;
  let csvName = '';
  let csvHead = '';
  try {
    const dlPromise = page.waitForEvent('download', { timeout: 10000 });
    await page.locator('#export-csv-btn').click({ timeout: 8000, force: true });
    const dl = await dlPromise;
    csvName = dl.suggestedFilename();
    const tmpPath = path.join(OUT, csvName || 'download.csv');
    await dl.saveAs(tmpPath);
    const content = fs.readFileSync(tmpPath, 'utf8').replace(/^﻿/, '');
    const csvLines = content.trim().split('\n');
    csvHead = csvLines[0] || '';
    const hdrIdx = csvLines.indexOf('Time_s,Car_Model,Speed_kmh,RPM,Gear,Boost_or_Power,Throttle_pct,Brake_pct,Distance_m,Tire_Temp_Avg_C');
    csvOk = csvLines[0] === '# APEX GARAGE - Advanced Telemetry Report'
      && hdrIdx > 0
      && csvLines.length > 50
      && csvLines.slice(hdrIdx + 1, hdrIdx + 4).every((ln) => ln.split(',').length === 10)
      && csvLines.some((ln) => ln.startsWith('# A,') || ln.startsWith('# B,'))
      && csvLines.some((ln) => ln.startsWith('# Slot,Car,Config,Max_RPM'));
    try { fs.unlinkSync(tmpPath); } catch { /* noop */ }
  } catch (e) {
    csvHead = 'download-error: ' + e.message;
  }
  check(`${label}: Export CSV - file apex-telemetry-<xe>.csv + header spec + rows`, csvOk && /^apex-telemetry-.+\.csv$/.test(csvName), `file="${csvName}" head="${csvHead.slice(0, 60)}"`);

  // Chặng 4: SimHub Full Cockpit (button + keyboard F toggle; fullscreen API may be denied headless -> class mode)
  console.log('  step: full cockpit');
  await page.locator('#full-cockpit-btn').scrollIntoViewIfNeeded().catch(() => {});
  await page.locator('#full-cockpit-btn').click({ timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(700);
  const fcOn = await page.evaluate(() => document.body.classList.contains('full-cockpit'));
  const fcBtn = await txt(page, '#full-cockpit-btn');
  const fcVisible = await page.evaluate(() => {
    const g = (id) => { const el = document.getElementById(id); return el ? getComputedStyle(el).display !== 'none' : false; };
    const exit = document.getElementById('exit-cockpit-btn');
    const er = exit ? exit.getBoundingClientRect() : null;
    return {
      telemetry: g('telemetry'), rpm: g('rpm-area'), speed: g('speedo'),
      exitVisible: !!exit && getComputedStyle(exit).display !== 'none' && !!er && er.width > 0 && er.height > 0,
      exitText: exit ? exit.textContent.trim() : '',
    };
  }).catch(() => ({}));
  check(`${label}: FULL COCKPIT bat - giu RPM/Speed/Telemetry + nut EXIT hien`, fcOn && fcVisible.telemetry === true && fcVisible.rpm === true && fcVisible.speed === true && fcVisible.exitVisible === true,
    `class=${fcOn} btn="${fcBtn}" vis=${JSON.stringify(fcVisible)}`);
  await page.screenshot({ path: path.join(OUT, `${label}-07-fullcockpit.png`) });
  await page.keyboard.press('f');
  await page.waitForTimeout(500);
  const fcOff = await page.evaluate(() => document.body.classList.contains('full-cockpit'));
  check(`${label}: phim F tat FULL COCKPIT`, fcOff === false, `class=${fcOff}`);
  await page.keyboard.press('c');
  await page.waitForTimeout(500);
  const fcOnC = await page.evaluate(() => document.body.classList.contains('full-cockpit'));
  await page.keyboard.press('c');
  await page.waitForTimeout(500);
  const fcOffC = await page.evaluate(() => document.body.classList.contains('full-cockpit'));
  check(`${label}: phim C bat/tat SimHub Cockpit Mode`, fcOnC === true && fcOffC === false, `onC=${fcOnC} offC=${fcOffC}`);
  await page.locator('#telemetry').scrollIntoViewIfNeeded().catch(() => {});

  await page.locator('#clear-slots-btn').click({ timeout: 8000, force: true }).catch(() => {});
  await page.waitForTimeout(300);
  const slotAfterClear = await txt(page, '#slot-a-info');
  check(`${label}: Clear Slots xoa du lieu cu`, slotAfterClear === 'Chưa ghi', `slotA="${slotAfterClear}"`);

  // EV smoke
  console.log('  step: click ev');
  await page.locator('#car-selector button[data-car="ev"]').click({ timeout: 8000 });
  await page.waitForTimeout(300);
  await page.keyboard.down('w');
  await page.waitForTimeout(1200);
  const evKw = await num(page, '#aux-value');
  check(`${label}: EV - Power kW > 0 khi dap ga`, evKw > 0, `power=${evKw}kW`);
  await page.keyboard.up('w');
  await page.screenshot({ path: path.join(OUT, `${label}-05-ev.png`) });

  // Final overflow gate: element-level scan (scrollWidth alone can catch one tremor-animation
  // frame and report a false 20px). Wait briefly for animations to settle, then require that
  // no element's right edge passes the viewport.
  await page.waitForTimeout(600);
  const overhang = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const bad = [];
    document.querySelectorAll('*').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.right > vw + 1 && r.width > 0) bad.push(el.tagName + '#' + (el.id || '') + ' right=' + Math.round(r.right));
    });
    return bad.slice(0, 4);
  }).catch(() => ['measure-failed']);
  check(`${label}: cuoi journey - khong vo khung ngang`, overhang.length === 0, overhang.join(' | ') || 'clean');
  check(`${label}: khong loi JS/console`, errors.length === 0, errors.slice(0, 3).join(' | '));
  await ctx.close();
}

(async () => {
  let PORT = 5199;
  const { srv, port } = await startServer(PORT);
  PORT = port;
  console.log('Test server: http://127.0.0.1:' + PORT);
  let browser = null;
  if (pw) {
    try { browser = await pw.chromium.launch(); }
    catch (e) {
      console.log('chromium.launch() fail, thu channel chrome:', e.message);
      try { browser = await pw.chromium.launch({ channel: 'chrome' }); }
      catch (e2) { console.log('chrome channel fail:', e2.message); }
    }
  }
  if (!browser) {
    check('Playwright browser launch', false, 'playwright-core missing/unavailable');
  } else {
    await runJourney(browser, { width: 1440, height: 900 }, false, 'desktop', PORT);
    await runJourney(browser, { width: 390, height: 844 }, true, 'mobile', PORT);
    await browser.close();
  }
  srv.close();
  const failed = results.filter(r => !r.ok);
  console.log(`\n===== TONG KET: ${results.length - failed.length}/${results.length} PASS, ${failed.length} FAIL =====`);
  process.exit(failed.length ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(2); });

