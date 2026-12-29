const http = require('http');
const fs = require('fs');
const path = require('path');

const envPath = path.join(__dirname, '.env.local');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
    if (!process.env[key]) process.env[key] = val;
  }
}

const cloudinaryHandler = require('./api/cloudinary.js');
const scheduleReelHandler = require('./api/schedule-reel.js');
const autoCommentHandler = require('./api/auto-comment.js');
const tiktokBulkHandler = require('./api/tiktok-bulk.js');
const PORT = 3000;

http.createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (url.pathname === '/api/cloudinary' || url.pathname === '/api/schedule-reel' || url.pathname === '/api/auto-comment' || url.pathname === '/api/tiktok-bulk') {
    const handler = url.pathname === '/api/schedule-reel'
      ? scheduleReelHandler
      : (url.pathname === '/api/auto-comment' ? autoCommentHandler : (url.pathname === '/api/tiktok-bulk' ? tiktokBulkHandler : cloudinaryHandler));
    req.query = Object.fromEntries(url.searchParams.entries());
    let rawBody = '';
    req.on('data', chunk => (rawBody += chunk));
    req.on('end', () => {
      req.body = rawBody || '{}';
      res.status = code => { res.statusCode = code; return res; };
      res.json = obj => { res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.end(JSON.stringify(obj)); };
      Promise.resolve(handler(req, res)).catch(err => {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ error: err.message }));
      });
    });
    return;
  }
  const filePath = path.join(__dirname, 'public', url.pathname === '/' ? 'index.html' : url.pathname);
  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    const ext = path.extname(filePath);
    const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' }[ext] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': mime });
    fs.createReadStream(filePath).pipe(res);
  } else {
    res.writeHead(404);
    res.end('Not found');
  }
}).listen(PORT, () => console.log(`CloudVideo Sync đang chạy tại: http://localhost:${PORT}`));
