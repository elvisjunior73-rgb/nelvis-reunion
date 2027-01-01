// SPDX-License-Identifier: AGPL-3.0-only
// Example page for a participant: records the meeting, with a chime on arrival. Recordings: RECORDINGS/<meeting>.webm
// Recording people needs their agreement in many countries. The participant announces itself in the chat: keep that text true.
'use strict';
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const PORT = +(process.env.RECORDER_PORT || 8272), DIR = process.env.RECORDINGS || './recordings', SECRET = process.env.RECORDER_SECRET || '';
if (SECRET.length < 32) { console.error('RECORDER_SECRET: 32 characters or more'); process.exit(1); }
fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
// Page address: http://127.0.0.1:8272/<secret>/<meeting name>
const ROUTE = /^\/([^/]+)\/([A-Za-z0-9_-]{1,80})(\/sound)?$/, sha = s => crypto.createHash('sha256').update(s).digest();
http.createServer((q, s) => {
  const [, secret = '', name, sound] = ROUTE.exec(new URL(q.url, 'http://x').pathname) || [];
  if (!name || !crypto.timingSafeEqual(sha(secret), sha(SECRET))) { s.writeHead(404); s.end(); return; }
  if (sound && q.method === 'POST') { q.pipe(fs.createWriteStream(path.join(DIR, name + '.webm'), { flags: 'a', mode: 0o600 })).on('finish', () => s.end('ok')); return; }
  s.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); fs.createReadStream(path.join(__dirname, 'page.html')).pipe(s);
}).listen(PORT, '127.0.0.1', () => console.log('recorder on ' + PORT));
