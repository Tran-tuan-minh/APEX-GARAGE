const http = require('http'); const fs = require('fs'); const path = require('path');
const { chromium } = require('C:/Users/trant/playwright-test/playwright-test/node_modules/playwright-core');
const DIR = __dirname;
const MIME = { '.html':'text/html; charset=utf-8', '.css':'text/css', '.js':'text/javascript', '.jpg':'image/jpeg', '.png':'image/png', '.json':'application/json' };
const srv = http.createServer((req,res)=>{
  let p = decodeURIComponent(req.url.split('?')[0]); if (p==='/') p='/index.html';
  const f = path.join(DIR,p);
  if (!f.startsWith(DIR) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200,{'Content-Type':MIME[path.extname(f)]||'application/octet-stream','Cache-Control':'no-store'});
  fs.createReadStream(f).pipe(res);
});
(async()=>{
  await new Promise(r=>srv.listen(0,'127.0.0.1',r));
  const port = srv.address().port;
  const browser = await chromium.launch();
  const errs = [];
  const page = await browser.newPage({ viewport:{width:1680,height:1100} });
  page.on('pageerror', e=>errs.push('pageerror: '+e.message));
  page.on('console', m=>{ if(m.type()==='error') errs.push('console: '+m.text()); });
  await page.goto('http://127.0.0.1:'+port+'/', {waitUntil:'load'});
  await page.waitForTimeout(1500);
  const info = await page.evaluate(()=>{
    const g=(s)=>{const e=document.querySelector(s); if(!e) return null; const r=e.getBoundingClientRect(); return {y:Math.round(r.y),x:Math.round(r.x),w:Math.round(r.width),h:Math.round(r.height)};};
    return {
      overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
      grid: g('#instrument-grid'), carphoto: g('#car-photo-panel'), telemetry: g('#telemetry'),
      cockpitControls: g('#cockpit-controls'), speedo: g('#speedo'), telemetryInGrid: !!document.querySelector('#telemetry')?.closest('#instrument-grid'),
      speedoHasControls: !!document.querySelector('#speedo')?.querySelector('#cockpit-controls'),
      headerHasWeather: !!document.querySelector('header')?.querySelector('#track-condition-select'),
      carCards: document.querySelectorAll('.garage-car-card[data-garage-car]').length,
      trackmap: g('#trackmap'), tracksystems: g('#track-systems-panel')
    };
  });
  console.log('INFO', JSON.stringify(info));
  console.log('ERRORS', errs.length, errs.slice(0,3).join(' | '));
  await page.screenshot({ path: path.join(DIR,'restore-top.png') });
  await page.evaluate(()=>document.querySelector('#cockpit-controls')?.scrollIntoView({block:'end'}));
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(DIR,'restore-footer.png') });
  await browser.close(); srv.close();
})().catch(e=>{ console.error('FATAL', e); process.exit(2); });
