// SPDX-License-Identifier: AGPL-3.0-only
// End-to-end tests with a fake Google Meet: real browsers, real virtual sound cables, real recording. Needs Xvfb, pulseaudio and ffmpeg.
// What they do not prove: that today's real Google Meet page still uses the texts in meet.js.
'use strict';
const { spawn, execFileSync } = require('node:child_process'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const KEY = 'k'.repeat(40), SECRET = 's'.repeat(40), API = 'http://127.0.0.1:8971/api/v1/bot', MEET = 'http://localhost:8999', dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reunion-test-'));
let ok = 0, ko = 0;
const check = (name, test, more) => { test ? ok++ : (ko++, console.log('FAILED', name, more ?? '')); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const api = async (method, where = '', body, key = KEY) => { const r = await fetch(API + where, { method, headers: { Authorization: 'Token ' + key }, body: body && JSON.stringify(body) }); return { code: r.status, body: await r.json() }; };
const until = async (id, states, ms = 60000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(300)) { const b = (await api('GET', '/' + id)).body; if (states.includes(b.state)) return b; } return (await api('GET', '/' + id)).body; };
/** Strength of one frequency in the middle of a recording */
function level(file, hz, from = 0) {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', '16000', '-f', 's16le', '-'], { maxBuffer: 1e8 }), pcm = new Int16Array(raw.buffer, raw.byteOffset, raw.length >> 1);
  let best = 0;
  for (let i = from * 16000; i + 8000 <= pcm.length; i += 8000) { let re = 0, im = 0; for (let n = 0; n < 8000; n++) { const a = 2 * Math.PI * hz * n / 16000, x = pcm[i + n] / 32768; re += x * Math.cos(a); im += x * Math.sin(a); } best = Math.max(best, Math.hypot(re, im) / 4000); }
  return best;
}
const page = `<!doctype html><title>Meet</title><body><div id=pre><input aria-label="Your name" id=name><button id=ask>Ask to join</button></div><div id=wait hidden>Asking to be let in...</div>
<div id=call hidden><button aria-label="Chat with everyone" id=open>chat</button><button aria-label="Leave call" id=leave>leave</button><div id=chat hidden><div id=log></div><textarea id=text></textarea><button aria-label="Send a message" id=send>send</button></div></div>
<script>const $=i=>document.getElementById(i),q=new URLSearchParams(location.search);
$('leave').onclick=()=>{fetch('/left');document.body.innerText='You left the meeting'};$('open').onclick=()=>$('chat').hidden=false;if(q.get('chat')==='closed')$('text').disabled=true;
$('send').onclick=()=>{const d=document.createElement('div');d.textContent=$('text').value;$('log').append(d);fetch('/chat',{method:'POST',body:$('text').value});$('text').value=''};
$('ask').onclick=()=>{fetch('/name',{method:'POST',body:$('name').value});$('pre').hidden=true;$('wait').hidden=false;setTimeout(async()=>{
 if(q.get('host')==='no'){document.body.innerText='Someone in the call denied your request to join';return}
 $('wait').hidden=true;$('call').hidden=false;const a=new AudioContext(),o=a.createOscillator(),g=a.createGain();g.gain.value=.3;o.frequency.value=440;o.connect(g).connect(a.destination);o.start();
 const m=new MediaRecorder(await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}}));m.ondataavailable=e=>fetch('/mic',{method:'POST',body:e.data});m.start(1000);
 if(q.get('end'))setTimeout(()=>{document.body.innerText="You've been removed from the meeting"},+q.get('end'))},1500)}</script>`;
const seen = { chat: [], names: [], left: 0 };
const fake = http.createServer((q, s) => {
  if (q.url === '/mic') return q.pipe(fs.createWriteStream(dir + '/mic.webm', { flags: 'a' })).on('finish', () => s.end());
  if (q.url === '/left') { seen.left++; return s.end(); }
  if (q.method === 'POST') { let t = ''; return q.on('data', d => t += d).on('end', () => { seen[q.url === '/chat' ? 'chat' : 'names'].push(t); s.end(); }); }
  s.setHeader('Content-Type', 'text/html; charset=utf-8'); s.end(page);
});
(async () => {
  await new Promise(r => fake.listen(8999, 'localhost', r));
  const base = { ...process.env, API_KEY: KEY, PORT: 8971, DATA: dir + '/data', PAGES: `http://127.0.0.1:8972/${SECRET}/`, TEST_MEETING_ORIGIN: MEET, VIRTUAL_DISPLAY: ':96', RECORDER_PORT: 8972, RECORDER_SECRET: SECRET, RECORDINGS: dir + '/rec' };
  const start = file => spawn('node', [path.join(__dirname, file)], { env: base, stdio: ['ignore', process.env.VERBOSE ? 'inherit' : 'ignore', 'inherit'] });
  const recorder = start('../examples/recorder/server.js'), server = start('../server.js');
  const order = (name, query = '', more = {}) => ({ meeting_url: `${MEET}/abc-defg-hij${query}`, page: `http://127.0.0.1:8972/${SECRET}/${name}`, bot_name: 'Note taker (AI)', announcement: 'Hello, I record this call for Ana.', ...more });
  try {
    for (let i = 0; i < 100 && !await fetch('http://127.0.0.1:8971/health').then(r => r.ok, () => false); i++) await sleep(200);
    check('wrong key', (await api('GET', '', null, 'nope')).code === 401);
    check('Zoom refused', (await api('POST', '', order('a', '', { meeting_url: 'https://zoom.us/j/1' }))).code === 422);
    check('unknown site refused', (await api('POST', '', order('a', '', { meeting_url: 'https://example.com/abc-defg-hij' }))).code === 422);
    for (const bad of ['https://example.com/', `http://127.0.0.1:8972/other/a`, `http://127.0.0.1:8972/${SECRET}/../x`, 'file:///etc/passwd', '']) check('page refused', (await api('POST', '', order('a', '', { page: bad }))).code === 422, bad);
    const planned = await api('POST', '', order('later', '', { join_at: new Date(Date.now() + 36e5) }));
    check('scheduled, then cancelled', planned.body.state === 'scheduled' && (await api('DELETE', '/' + planned.body.id)).code === 200 && (await until(planned.body.id, ['cancelled'], 2000)).state === 'cancelled');

    const one = await api('POST', '', order('one'));
    check('created', one.code === 201 && !JSON.stringify(one.body).includes(SECRET));
    const inside = await until(one.body.id, ['in_call', 'error', 'blocked', 'denied']);
    check('in the call', inside.state === 'in_call', JSON.stringify(inside));
    check('own name', seen.names[0] === 'Note taker (AI)'); check('announced in the chat', seen.chat[0] === 'Hello, I record this call for Ana.');
    await sleep(9000);
    await api('POST', `/${one.body.id}/leave_call`);
    check('leaves on request', (await until(one.body.id, ['done'])).state === 'done' && seen.left === 1);
    const rec = dir + '/rec/one.webm', heard = level(rec, 440, 1), echo = level(rec, 880, 1), said = level(dir + '/mic.webm', 880), loop = level(dir + '/mic.webm', 440);
    check('the page hears the meeting', heard > 0.05, heard); check('the meeting hears the page', said > 0.03, said);
    check('no echo in the page', echo < heard / 20, echo); check('no echo in the meeting', loop < said / 20, loop);

    const closed = await api('POST', '', order('closed', '?chat=closed')), c = await until(closed.body.id, ['blocked', 'in_call', 'error']);
    check('no announcement, no listening', c.state === 'blocked' && !fs.existsSync(dir + '/rec/closed.webm') && seen.left === 2, JSON.stringify(c));
    const denied = await api('POST', '', order('no', '?host=no'));
    check('host refuses', (await until(denied.body.id, ['denied', 'in_call', 'error'])).state === 'denied');
    check('screenshot of a refusal', (await fetch(`${API}/${denied.body.id}/screenshot`, { headers: { Authorization: 'Token ' + KEY } })).headers.get('content-type') === 'image/png');
    const removed = await api('POST', '', order('removed', '?end=6000', { announcement: '' })), r = await until(removed.body.id, ['done', 'error']);
    check('host removes', r.state === 'done' && /removed/.test(r.detail), JSON.stringify(r)); check('default announcement', /automated participant/.test(seen.chat.at(-1)));
    let active = 1; for (let i = 0; i < 50 && active; i++) { await sleep(200); active = (await api('GET')).body.active; }
    check('nobody left inside', active === 0);
  } catch (e) { ko++; console.log('FAILED', e); }
  server.kill(); recorder.kill(); fake.close(); fake.closeAllConnections(); await sleep(800); fs.rmSync(dir, { recursive: true, force: true });
  console.log(`OK ${ok} FAILED ${ko}`); process.exit(ko ? 1 : 0);
})();
