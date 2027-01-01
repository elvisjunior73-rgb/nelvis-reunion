// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026-2027 NELVIS ASSURANCES ET CRÉDIT
// NELVIS RÉUNION: a visible, named and announced participant joins a Google Meet call, listens, speaks, and leaves.
// Rule of the project: never hidden. It announces itself in the chat before listening, and leaves if it cannot.
'use strict';
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { spawn, execFile } = require('node:child_process');
const { chromium } = require('playwright'), meet = require('./meet');
const E = process.env;
const PORT = +(E.PORT || 8271), HOST = E.HOST || '127.0.0.1', DATA = E.DATA || './data', MAX = +(E.MAX_MEETINGS || 2), DISPLAY = E.VIRTUAL_DISPLAY || ':97';
const KEY = E.API_KEY || '', PAGES = (E.PAGES || '').split(',').map(s => s.trim()).filter(Boolean), SANDBOX = E.BROWSER_SANDBOX !== 'off';
const TEST = E.TEST_MEETING_ORIGIN || ''; // tests only: also accept meetings served by this origin
if (KEY.length < 32) { console.error('API_KEY: 32 characters or more'); process.exit(1); }
if (!PAGES.length) { console.error('PAGES: the addresses (origin and start of path) of the pages a participant may run'); process.exit(1); }
const FILE = path.join(DATA, 'state.json'), SHOTS = path.join(DATA, 'screenshots'), RUN = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'reunion-'));
fs.mkdirSync(SHOTS, { recursive: true, mode: 0o700 });
let bots = {};
try { bots = JSON.parse(fs.readFileSync(FILE)); } catch (e) { if (e.code !== 'ENOENT') throw e; }
const save = () => { fs.writeFileSync(FILE + '.new', JSON.stringify(bots), { mode: 0o600 }); fs.renameSync(FILE + '.new', FILE); };
const sha = s => crypto.createHash('sha256').update(String(s)).digest();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const problem = (http, message) => Object.assign(new Error(message), { http });
const run = (cmd, args) => new Promise((ok, no) => execFile(cmd, args, { timeout: 15000 }, (e, out) => e ? no(e) : ok(out.trim())));
const OVER = new Set(['done', 'denied', 'blocked', 'error', 'cancelled']), live = new Map();
function setState(id, state, detail = '') { Object.assign(bots[id], { state, detail, updated_at: new Date().toISOString() }); save(); console.log(id.slice(0, 8), state, detail); }

// ---------- A virtual screen and virtual sound cables, private to this service ----------
function keep(cmd, args) {
  const p = spawn(cmd, args, { stdio: ['ignore', 'ignore', cmd === 'Xvfb' ? 'ignore' : 'inherit'] });
  p.on('error', e => { console.error(cmd, e.message); process.exit(1); });
  p.on('exit', code => { console.error(cmd, 'stopped', code); process.exit(1); });
  process.on('exit', () => { p.removeAllListeners('exit'); p.kill(); });
}
keep('Xvfb', [DISPLAY, '-screen', '0', '1280x800x24', '-nolisten', 'tcp']);
keep('pulseaudio', ['-n', '--daemonize=no', '--exit-idle-time=-1', '--disallow-exit', '--use-pid-file=no', '-L', `module-native-protocol-unix socket=${RUN}/pulse.sock auth-anonymous=1`, '-L', 'module-null-sink sink_name=nowhere']);
E.PULSE_SERVER = `unix:${RUN}/pulse.sock`;
const pactl = (...args) => run('pactl', args);

/** Two cables per participant: "meeting" carries what the call says, "voice" what the page says. Each one is the other side's microphone. */
async function cables(k) {
  const modules = [];
  for (const name of ['meeting', 'voice']) {
    modules.push(await pactl('load-module', 'module-null-sink', `sink_name=${name}_${k}`, 'rate=48000', 'channels=2'));
    modules.push(await pactl('load-module', 'module-remap-source', `master=${name}_${k}.monitor`, `source_name=mic_${name}_${k}`));
  }
  return () => Promise.all(modules.reverse().map(m => pactl('unload-module', m).catch(() => {})));
}
async function family(pid) {
  const pairs = (await run('ps', ['-eo', 'pid=,ppid='])).split('\n').map(l => l.trim().split(/\s+/).map(Number)), all = new Set([pid]);
  for (let size = 0; size !== all.size;) { size = all.size; for (const [p, parent] of pairs) if (all.has(parent)) all.add(p); }
  return all;
}
/** Checks that a browser is plugged into its own cable, and plugs it back if not. */
async function plug(pid, sink, source) {
  const read = async type => JSON.parse(await pactl('--format=json', 'list', type)), pids = await family(pid);
  for (const [streams, field, all, wanted, move] of [['sink-inputs', 'sink', 'sinks', sink, 'move-sink-input'], ['source-outputs', 'source', 'sources', source, 'move-source-output']]) {
    const target = (await read(all)).find(x => x.name === wanted);
    for (const s of await read(streams)) if (target && pids.has(+s.properties['application.process.id']) && s[field] !== target.index) await pactl(move, String(s.index), wanted);
  }
}
async function browser(sink, source) {
  const server = await chromium.launchServer({ headless: false, chromiumSandbox: SANDBOX, ignoreDefaultArgs: ['--mute-audio'],
    env: { ...E, API_KEY: '', DISPLAY, PULSE_SINK: sink, PULSE_SOURCE: source }, args: ['--autoplay-policy=no-user-gesture-required', '--window-size=1280,800', '--window-position=0,0'] });
  return { client: await chromium.connect(server.wsEndpoint()), pid: server.process().pid, close: () => server.close().catch(() => server.kill()) };
}

// ---------- The life of a participant ----------
async function attend(id) {
  const b = bots[id], k = id.slice(0, 8), me = { stop: false };
  live.set(id, me);
  let unload, call, robot, page;
  const view = { viewport: { width: 1280, height: 720 } };
  try {
    setState(id, 'joining');
    unload = await cables(k);
    call = await browser('meeting_' + k, 'mic_voice_' + k);
    page = await (await call.client.newContext({ ...view, locale: 'en-US', permissions: ['microphone'] })).newPage();
    await meet.join(page, { url: b.meeting_url, name: b.bot_name, waitingRoom: b.waiting_room, isStopped: () => me.stop, onWaiting: () => setState(id, 'waiting', `Let "${b.bot_name}" in.`) });
    if (!await meet.say(page, b.announcement).catch(e => { console.error(k, 'chat', e.message); return false; })) {
      await meet.leave(page).catch(() => {});
      throw Object.assign(new Error('The announcement could not be written in the chat, so the participant left without listening.'), { state: 'blocked' });
    }
    robot = await browser('voice_' + k, 'mic_meeting_' + k);
    const context = await robot.client.newContext(view);
    await context.grantPermissions(['microphone'], { origin: new URL(b.page).origin });
    const robotPage = await context.newPage();
    robotPage.on('console', m => m.type() === 'error' && console.error(k, 'page', m.text().slice(0, 200)));
    await robotPage.goto(b.page, { waitUntil: 'load', timeout: 45000 });
    b.joined_at = new Date().toISOString();
    setState(id, 'in_call');
    let aloneSince = 0, reason = '';
    for (let n = 0, start = Date.now(); !me.stop && !reason; n++) {
      await sleep(3000);
      if (n < 20 || n % 20 === 0) for (const [x, sink, mic] of [[call, 'meeting_', 'mic_voice_'], [robot, 'voice_', 'mic_meeting_']]) await plug(x.pid, sink + k, mic + k).catch(e => console.error(k, 'sound', e.message));
      const now = await meet.look(page);
      if (now.ended) reason = now.ended;
      else if (!now.alone) aloneSince = 0;
      else if (Date.now() - (aloneSince ||= Date.now()) > b.everyone_left * 1000) reason = 'Everyone left.';
      if (!reason && Date.now() - start > b.max_duration * 1000) reason = 'Maximum duration reached.';
    }
    // The page gets a chance to finish its work (send the last sound, save) before its browser closes
    await robotPage.evaluate(() => globalThis.onMeetingEnd?.()).catch(() => {});
    await meet.leave(page).catch(() => {});
    setState(id, 'done', reason || 'Stopped on request.');
  } catch (e) {
    const state = OVER.has(e.state) ? e.state : me.stop ? 'done' : 'error';
    if (state === 'error') console.error(k, e.stack);
    if (page && state !== 'done') await page.screenshot({ path: path.join(SHOTS, id + '.png') }).catch(() => {});
    setState(id, state, e.state ? e.message : me.stop ? 'Stopped on request.' : 'The participant could not join the call.');
  } finally { await robot?.close(); await call?.close(); await unload?.(); live.delete(id); }
}
function tick() {
  const now = Date.now();
  for (const [id, b] of Object.entries(bots)) {
    if (OVER.has(b.state)) { if (Date.parse(b.updated_at) < now - 7 * 864e5) { delete bots[id]; fs.rmSync(path.join(SHOTS, id + '.png'), { force: true }); save(); } }
    else if (b.state === 'scheduled' && Date.parse(b.join_at) <= now + 60000 && live.size < MAX && !live.has(id)) attend(id);
  }
}
// After a restart, a participant that was in a call is declared out: it does not come back by itself
for (const [id, b] of Object.entries(bots)) if (!OVER.has(b.state) && b.state !== 'scheduled') setState(id, 'error', 'The server restarted during the call.');
setInterval(tick, 5000);

// ---------- API ----------
const MEET = /^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}(?:[?#].*)?$/;
const show = (id, { page, announcement, ...b }) => ({ id, ...b });
const number = (v, low, high, otherwise) => Number.isFinite(+v) && v != null ? Math.min(high, Math.max(low, +v)) : otherwise;
const readBody = q => new Promise((ok, no) => { let t = ''; q.on('data', c => { t += c; if (t.length > 50000) { no(problem(413, 'Too big.')); q.destroy(); } }).on('end', () => { try { ok(JSON.parse(t || '{}')); } catch { no(problem(400, 'Invalid JSON.')); } }); });
function create(b) {
  const url = String(b.meeting_url || ''), page = String(b.output_media?.camera?.config?.url || b.page || '');
  if (/zoom\.us|teams\./i.test(url)) throw problem(422, 'Only Google Meet is supported.');
  if (!MEET.test(url) && !(TEST && url.startsWith(TEST + '/'))) throw problem(422, 'This is not a Google Meet link.');
  if (!URL.canParse(page) || !PAGES.some(p => new URL(page).href.startsWith(new URL(p).href))) throw problem(422, 'page: this address is not in PAGES.');
  const at = b.join_at ? Date.parse(b.join_at) : Date.now();
  if (!(at > Date.now() - 36e5)) throw problem(422, 'join_at: invalid or past date.');
  if (!b.join_at && live.size >= MAX) throw problem(429, `Already in ${MAX} meetings.`);
  const id = crypto.randomUUID(), leave = b.automatic_leave || {};
  const announcement = String(b.chat?.on_bot_join?.message || b.announcement || '').trim().slice(0, 2000);
  bots[id] = { meeting_url: url, page, bot_name: String(b.bot_name || 'Assistant (AI)').slice(0, 60), announcement: announcement || 'I am an automated participant. I listen to this call for the person who invited me. Ask the host to remove me if you do not agree.',
    metadata: b.metadata || {}, join_at: new Date(at).toISOString(), waiting_room: number(leave.waiting_room_timeout, 10, 1800, 1200),
    everyone_left: number(leave.everyone_left_timeout?.timeout ?? leave.everyone_left_timeout, 5, 3600, 60), max_duration: number(leave.in_call_recording_timeout ?? leave.max_duration, 10, 14400, 10800) };
  setState(id, 'scheduled');
  tick();
  return show(id, bots[id]);
}
function stop(id) { if (bots[id].state === 'scheduled' && !live.has(id)) setState(id, 'cancelled'); const me = live.get(id); if (me) me.stop = true; return { ok: true }; }
http.createServer(async (q, s) => {
  let code = 200, out;
  try {
    const where = new URL(q.url, 'http://x').pathname.replace(/\/$/, '');
    if (where === '/health') { s.end('ok'); return; }
    if (!crypto.timingSafeEqual(sha((q.headers.authorization || '').replace(/^(?:Token|Bearer)\s+/i, '')), sha(KEY))) throw problem(401, 'Wrong key.');
    const [, id, action] = /^\/api\/v1\/bot(?:\/([0-9a-f-]{36})(?:\/(leave_call|screenshot))?)?$/.exec(where) || [null];
    if (!/^\/api\/v1\/bot(\/|$)/.test(where) || id === undefined && where !== '/api/v1/bot') throw problem(404, 'Unknown address.');
    if (id && !Object.hasOwn(bots, id)) throw problem(404, 'Unknown participant.');
    if (!id && q.method === 'GET') out = { active: live.size, max: MAX, results: Object.entries(bots).map(([i, b]) => show(i, b)) };
    else if (!id && q.method === 'POST') { out = create(await readBody(q)); code = 201; }
    else if (id && action === 'screenshot' && q.method === 'GET') {
      const shot = path.join(SHOTS, id + '.png');
      if (!fs.existsSync(shot)) throw problem(404, 'No screenshot.');
      s.writeHead(200, { 'Content-Type': 'image/png' }); fs.createReadStream(shot).pipe(s); return;
    } else if (id && !action && q.method === 'GET') out = show(id, bots[id]);
    else if (id && (q.method === 'DELETE' && !action || q.method === 'POST' && action === 'leave_call')) out = stop(id);
    else throw problem(405, 'Method not allowed.');
  } catch (e) { code = e.http || 500; if (code === 500) console.error(e); out = { message: code === 500 ? 'Internal error.' : e.message }; }
  s.writeHead(code, { 'Content-Type': 'application/json' }); s.end(JSON.stringify(out));
}).listen(PORT, HOST, () => console.log(`NELVIS REUNION on ${HOST}:${PORT}`));
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, async () => { for (const me of live.values()) me.stop = true; for (let i = 0; i < 20 && live.size; i++) await sleep(500); process.exit(0); });
process.on('exit', () => fs.rmSync(RUN, { recursive: true, force: true }));
