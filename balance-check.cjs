const http = require('http'); const fs = require('fs'); const path = require('path');
const { chromium } = require('C:/Users/trant/playwright-test/playwright-test/node_modules/playwright-core');
const DIR = __dirname;
const MIME = { '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.jpg':'image/jpeg', '.png':'image/png', '.json':'application/json' };
const srv = http.createServer((req,res)=>{
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const f = path.join(DIR, p);
  if (!f.startsWith(DIR) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, {'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control':'no-store'});
  fs.createReadStream(f).pipe(res);
});
(async()=>{
  await new Promise(r=>srv.listen(0,'127.0.0.1',r));
  const port = srv.address().port;
  const browser = await chromium.launch();
  const results = [];
  const check = (name, ok, detail='') => { results.push(ok); console.log((ok?'PASS  ':'FAIL  ') + name + (detail?'  -- '+detail:'')); };

  async function geometry(page){
    return page.evaluate(()=>{
      const g = (id)=>{ const e=document.getElementById(id); if(!e) return null; const r=e.getBoundingClientRect(); const cs=getComputedStyle(e); return {x:r.x,y:r.y,w:r.width,h:r.height,cx:r.x+r.width/2,display:cs.display,gridArea:cs.gridArea}; };
      const grid = document.getElementById('instrument-grid');
      const gr = grid ? grid.getBoundingClientRect() : null;
      const cs = grid ? getComputedStyle(grid) : null;
      return {
        vw: document.documentElement.clientWidth,
        overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
        grid: gr ? {x:gr.x,w:gr.width,cx:gr.x+gr.width/2} : null,
        cols: cs ? cs.gridTemplateColumns : '',
        panels: { rpm:g('rpm-area'), speed:g('speedo'), leds:g('leds'), phom:g('phom-dieu'), tires:g('tires'),
                  gforce:g('gforce'), telemetry:g('telemetry'), trackmap:g('trackmap'), tracksystems:g('track-systems-panel') }
      };
    });
  }

  // ---- Desktop 1440x900 ----
  const ctx = await browser.newContext({ viewport:{width:1440,height:900} });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e=>errors.push(String(e)));
  page.on('console', m=>{ if(m.type()==='error') errors.push(m.text()); });
  await page.goto('http://127.0.0.1:'+port+'/', {waitUntil:'load'});
  await page.waitForTimeout(1500);
  const d = await geometry(page);
  console.log('DESKTOP', JSON.stringify({vw:d.vw, grid:d.grid, cols:d.cols, overflowX:d.overflowX}));
  const P = d.panels;
  const ids = ['rpm','speed','leds','phom','tires','gforce','telemetry','trackmap','tracksystems'];
  for (const id of ids){
    const p = P[id];
    check('desktop: panel '+id+' wide (>150px)', !!p && p.w > 150, p ? ('w='+Math.round(p.w)+' area='+p.gridArea) : 'missing');
  }
  const pageCx = d.vw/2, gridCx = d.grid.cx, rpmCx = P.rpm.cx;
  check('desktop: grid centered on page', Math.abs(gridCx-pageCx) <= 2, 'gridCx='+Math.round(gridCx)+' pageCx='+pageCx);
  check('desktop: RPM column centered on axis', Math.abs(rpmCx-pageCx) <= Math.max(2, d.grid.w*0.02), 'rpmCx='+Math.round(rpmCx)+' pageCx='+pageCx+' gridW='+Math.round(d.grid.w));
  const leftW = P.phom.w, rightW = P.gforce.w;
  check('desktop: side columns balanced (phom vs gforce)', Math.abs(leftW-rightW) <= 6, 'phom='+Math.round(leftW)+' gforce='+Math.round(rightW));
  const telInGrid = await page.evaluate(()=>{ const t=document.getElementById('telemetry'); return !!t && !!t.closest('#instrument-grid'); });
  check('desktop: telemetry OUTSIDE instrument-grid (full-width)', telInGrid === false, '');
  check('desktop: no horizontal overflow', d.overflowX <= 1, 'x='+d.overflowX);
  check('desktop: zero JS errors', errors.length===0, errors.slice(0,3).join(' | '));
  await page.screenshot({path: path.join(DIR,'tests','screenshots','balanced-desktop.png')});

  // ---- Full cockpit desktop ----
  await page.locator('#full-cockpit-btn').click(); await page.waitForTimeout(600);
  const f = await geometry(page);
  console.log('FULL', JSON.stringify({grid:f.grid, cols:f.cols}));
  const FP = f.panels;
  check('full: telemetry visible & wide', !!FP.telemetry && FP.telemetry.w > 150 && FP.telemetry.display !== 'none', FP.telemetry?('w='+Math.round(FP.telemetry.w)):'missing');
  check('full: tracksystems wide', !!FP.tracksystems && FP.tracksystems.w > 150, FP.tracksystems?('w='+Math.round(FP.tracksystems.w)):'missing');
  check('full: side columns balanced (rpm vs phom)', Math.abs(FP.rpm.w - FP.phom.w) <= 6, 'rpm='+Math.round(FP.rpm.w)+' phom='+Math.round(FP.phom.w));
  await page.screenshot({path: path.join(DIR,'tests','screenshots','balanced-full.png')});
  await page.keyboard.press('f'); await page.waitForTimeout(400);

  // ---- Tablet 900x1100 ----
  await page.setViewportSize({width:900,height:1100}); await page.waitForTimeout(600);
  const t = await geometry(page);
  console.log('TABLET', JSON.stringify({vw:t.vw, grid:t.grid, cols:t.cols}));
  check('tablet: telemetry wide', !!t.panels.telemetry && t.panels.telemetry.w > 300, t.panels.telemetry?('w='+Math.round(t.panels.telemetry.w)):'missing');
  check('tablet: no horizontal overflow', t.overflowX <= 1, 'x='+t.overflowX);
  await page.evaluate(()=>document.getElementById('telemetry')?.scrollIntoView({block:'center'}));
  await page.waitForTimeout(300);
  await page.screenshot({path: path.join(DIR,'tests','screenshots','balanced-tablet.png')});

  // ---- Mobile 390x844 ----
  await page.setViewportSize({width:390,height:844}); await page.waitForTimeout(600);
  const m = await geometry(page);
  console.log('MOBILE', JSON.stringify({vw:m.vw, grid:m.grid, cols:m.cols}));
  check('mobile: telemetry spans column width', !!m.panels.telemetry && m.panels.telemetry.w > m.vw*0.8, m.panels.telemetry?('w='+Math.round(m.panels.telemetry.w)+' vw='+m.vw):'missing');
  check('mobile: no horizontal overflow', m.overflowX <= 1, 'x='+m.overflowX);
  await page.screenshot({path: path.join(DIR,'tests','screenshots','balanced-mobile.png')});
  await ctx.close();

  await browser.close(); srv.close();
  const fails = results.filter(x=>!x).length;
  console.log('\n===== BALANCE: ' + (results.length-fails) + '/' + results.length + ' PASS, ' + fails + ' FAIL =====');
  process.exit(fails ? 1 : 0);
})().catch(e=>{ console.error('FATAL', e); process.exit(2); });


