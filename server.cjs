const http = require('http');
const fs = require('fs');
const path = require('path');

const root = __dirname;
const port = 5173;
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.cjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
};

const rootWithSep = root.endsWith(path.sep) ? root : root + path.sep;
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  // The script hash matches the inline module in index.html after browser line-ending normalization.
  // style-src carries 'unsafe-inline' because the gauges write dynamic CSSOM values
  // (%, px, rgb colors) via element.style every frame; CSP3 hashes cannot cover
  // per-value dynamic attributes. Script execution stays hash-locked.
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'sha256-N8sW0VPq+Hj9+i9eVPe/PgSIjEF+Lb5TiRiBWGGKie4='; object-src 'none'; base-uri 'self'",
};

const server = http.createServer((req, res) => {
  let urlPath;
  try { urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); }
  catch { res.writeHead(400, SECURITY_HEADERS); res.end('Bad request'); return; }
  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const filePath = path.resolve(root, rel);
  if (filePath !== root && !filePath.startsWith(rootWithSep)) {
    res.writeHead(403, SECURITY_HEADERS); res.end('Forbidden'); return;
  }
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404, SECURITY_HEADERS); res.end('Not found'); return; }
    res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': types[path.extname(filePath)] || 'application/octet-stream' });
    res.end(data);
  });
});

server.listen(port, '127.0.0.1', () => console.log('APEX GARAGE: http://localhost:' + port + '/'));
