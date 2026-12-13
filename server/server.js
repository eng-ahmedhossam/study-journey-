'use strict';
/* سيرفر «رحلة المذاكرة» — Node.js من غير أي مكتبات خارجية.
   بيعمل حاجتين: يقدّم ملفات الموقع من فولدر public، ويحفظ تقدّمك (حساب + مزامنة) في ملف JSON.
   كلمات السر متخزنة بـ scrypt + salt لكل مستخدم، ومفيش أي باسورد بيتخزن زي ما هو. */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 3000;
const ROOT = path.join(__dirname, '..', 'public');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const SECRET_FILE = path.join(DATA_DIR, 'secret.key');
const TOKEN_DAYS = 90;

fs.mkdirSync(DATA_DIR, { recursive: true });
let SECRET;
try { SECRET = fs.readFileSync(SECRET_FILE, 'utf8'); }
catch (e) { SECRET = crypto.randomBytes(32).toString('hex'); fs.writeFileSync(SECRET_FILE, SECRET, { mode: 0o600 }); }
let DB = { users: {} };
try { DB = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch (e) {}
function saveDB() { const t = DB_FILE + '.tmp'; fs.writeFileSync(t, JSON.stringify(DB)); fs.renameSync(t, DB_FILE); }

/* ----- كلمات السر والتوكن ----- */
function hashPw(pw, salt) { return crypto.scryptSync(pw, salt, 64).toString('hex'); }
const b64 = s => Buffer.from(s).toString('base64url');
function sign(p) { return crypto.createHmac('sha256', SECRET).update(p).digest('base64url'); }
function makeToken(u) { const p = b64(JSON.stringify({ u: u, exp: Date.now() + TOKEN_DAYS * 864e5 })); return p + '.' + sign(p); }
function readToken(t) {
  try {
    const [p, s] = String(t).split('.');
    const good = sign(p);
    if (!s || s.length !== good.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(good))) return null;
    const o = JSON.parse(Buffer.from(p, 'base64url').toString());
    return o.exp > Date.now() && DB.users[o.u] ? o.u : null;
  } catch (e) { return null; }
}

/* ----- تنظيف البيانات الجاية من الموبايل ----- */
const ID = /^[A-Za-z0-9_\-:]{1,60}$/;
const TICK = /^\d{4}-\d{2}-\d{2}:[A-Za-z0-9_]{1,20}$/;
const UNIT = /^[A-Za-z0-9_]{1,20}$/;
const MARK = /^[td]:[A-Za-z0-9_\-:]{1,60}$/;

function cleanState(s) {
  const out = { ticks: {}, doneUnits: {}, markAt: {}, sessions: [], prefs: {} };
  if (!s || typeof s !== 'object') return out;
  Object.keys(s.ticks || {}).slice(0, 6000).forEach(k => { if (TICK.test(k) && s.ticks[k] === true) out.ticks[k] = true; });
  Object.keys(s.doneUnits || {}).slice(0, 800).forEach(k => { if (UNIT.test(k) && s.doneUnits[k] === true) out.doneUnits[k] = true; });
  Object.keys(s.markAt || {}).slice(0, 8000).forEach(k => {
    const v = Number(s.markAt[k]);
    if (MARK.test(k) && Number.isFinite(v) && v > 0) out.markAt[k] = Math.round(v);
  });
  (Array.isArray(s.sessions) ? s.sessions : []).slice(0, 20000).forEach(x => {
    if (x && ID.test(String(x.id)) && UNIT.test(String(x.subject)) && UNIT.test(String(x.unit)) &&
        Number.isFinite(x.minutes) && x.minutes >= 1 && x.minutes <= 600 && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(String(x.at)))
      out.sessions.push({ id: x.id, subject: x.subject, unit: x.unit, minutes: Math.round(x.minutes), at: x.at, route: String(x.route || '').slice(0, 20), full: !!x.full });
  });
  const p = s.prefs || {};
  if ([50, 90].includes(p.sessionLen)) out.prefs.sessionLen = p.sessionLen;
  if (typeof p.route === 'string' && p.route.length <= 20) out.prefs.route = p.route;
  if (['neon', 'pistachio', 'sunset'].includes(p.theme)) out.prefs.theme = p.theme;
  if (['قطر', 'طيارة', 'أتوبيس'].includes(p.transport)) out.prefs.transport = p.transport;
  if (typeof p.scene === 'string' && p.scene.length <= 40) out.prefs.scene = p.scene;
  return out;
}

/* الدمج بالوقت: الأحدث بيكسب، فلو المستخدم شال علامة على جهاز، الحذف بيفضل محذوف */
function toPrefixed(s) {
  const on = {}, at = {};
  Object.keys(s.ticks || {}).forEach(k => { if (s.ticks[k]) on['t:' + k] = true; });
  Object.keys(s.doneUnits || {}).forEach(k => { if (s.doneUnits[k]) on['d:' + k] = true; });
  Object.keys(s.markAt || {}).forEach(k => { if (s.markAt[k]) at[k] = s.markAt[k]; });
  return { on, at };
}
function fromPrefixed(on, at) {
  const ticks = {}, doneUnits = {}, markAt = {};
  Object.keys(on).forEach(k => {
    if (k.slice(0, 2) === 't:') ticks[k.slice(2)] = true;
    else if (k.slice(0, 2) === 'd:') doneUnits[k.slice(2)] = true;
  });
  Object.keys(at).forEach(k => { markAt[k] = at[k]; });
  return { ticks, doneUnits, markAt };
}
function mergeOnAt(a, b) {
  const on = {}, at = {}, keys = {};
  [a.on, a.at, b.on, b.at].forEach(m => Object.keys(m).forEach(k => { keys[k] = true; }));
  Object.keys(keys).forEach(k => {
    const av = Boolean(a.on[k]), bv = Boolean(b.on[k]);
    const at1 = a.at[k] || 0, at2 = b.at[k] || 0;
    let v;
    if (av === bv) v = av;
    else if (at1 === at2) v = av || bv;
    else v = at1 > at2 ? av : bv;
    if (v) on[k] = true;
    const t = Math.max(at1, at2);
    if (t) at[k] = t;
  });
  return { on, at };
}
function merge(a, b) {
  const marks = fromPrefixed(...Object.values(mergeOnAt(toPrefixed(a), toPrefixed(b))));
  const sessions = [], seen = {};
  a.sessions.concat(b.sessions).forEach(x => { if (!seen[x.id]) { seen[x.id] = 1; sessions.push(x); } });
  sessions.sort((x, y) => (x.at < y.at ? -1 : 1));
  return {
    ticks: marks.ticks,
    doneUnits: marks.doneUnits,
    markAt: marks.markAt,
    sessions: sessions,
    prefs: Object.assign({}, a.prefs, b.prefs)
  };
}

/* ----- حماية بسيطة من التخمين ----- */
const tries = new Map();
function limited(ip) {
  const now = Date.now(), t = (tries.get(ip) || []).filter(x => now - x < 60000);
  t.push(now); tries.set(ip, t);
  return t.length > 20;
}

/* ----- الاستجابات ----- */
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
function send(res, code, obj) { res.writeHead(code, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, CORS)); res.end(JSON.stringify(obj)); }
function body(req) {
  return new Promise((ok, no) => {
    let n = 0; const c = [];
    req.on('data', d => { n += d.length; if (n > 2e6) { no(new Error('كبير')); req.destroy(); } else c.push(d); });
    req.on('end', () => { try { ok(JSON.parse(Buffer.concat(c).toString() || '{}')); } catch (e) { no(new Error('بيانات غلط')); } });
    req.on('error', no);
  });
}

async function api(req, res, url) {
  const ip = req.socket.remoteAddress || '?';
  if (req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end(); }
  if (url === '/api/register' || url === '/api/login') {
    if (req.method !== 'POST') return send(res, 405, { error: 'غلط' });
    if (limited(ip)) return send(res, 429, { error: 'محاولات كتير، جرّب بعد دقيقة' });
    const b = await body(req), name = String(b.username || '').trim().toLowerCase(), pw = String(b.password || '');
    if (!/^[a-z0-9_.\u0600-\u06FF]{3,30}$/.test(name)) return send(res, 400, { error: 'اسم المستخدم من ٣ لـ ٣٠ حرف (حروف وأرقام بس)' });
    if (pw.length < 8 || pw.length > 200) return send(res, 400, { error: 'كلمة السر ٨ حروف على الأقل' });
    if (url === '/api/register') {
      if (DB.users[name]) return send(res, 409, { error: 'الاسم ده مستخدم' });
      const salt = crypto.randomBytes(16).toString('hex');
      DB.users[name] = { salt: salt, hash: hashPw(pw, salt), created: Date.now(), state: cleanState(null) };
      saveDB();
    } else {
      const u = DB.users[name];
      if (!u || !crypto.timingSafeEqual(Buffer.from(hashPw(pw, u.salt)), Buffer.from(u.hash))) return send(res, 401, { error: 'الاسم أو كلمة السر غلط' });
    }
    return send(res, 200, { token: makeToken(name), username: name });
  }
  if (url === '/api/sync') {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || ''), user = m && readToken(m[1]);
    if (!user) return send(res, 401, { error: 'سجّل دخول' });
    const u = DB.users[user];
    if (req.method === 'GET') return send(res, 200, u.state);
    if (req.method !== 'POST') return send(res, 405, { error: 'غلط' });
    u.state = merge(cleanState(u.state), cleanState(await body(req)));
    u.lastSync = Date.now(); saveDB();
    return send(res, 200, u.state);
  }
  if (url === '/api/health') return send(res, 200, { ok: true });
  send(res, 404, { error: 'مش موجود' });
}

/* ----- ملفات الموقع ----- */
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.mp4': 'video/mp4', '.webm': 'video/webm', '.ico': 'image/x-icon' };
function serve(req, res, url) {
  let p = decodeURIComponent(url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const f = path.normalize(path.join(ROOT, p));
  if (!f.startsWith(ROOT + path.sep)) { res.writeHead(403); return res.end(); }
  fs.stat(f, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('مش موجود'); }
    const type = MIME[path.extname(f)] || 'application/octet-stream';
    const headers = { 'Content-Type': type, 'Cache-Control': 'no-cache', 'Accept-Ranges': 'bytes' };
    const range = req.headers.range;
    if (range && /^bytes=\d*-\d*$/.test(range)) {
      const [s, e] = range.replace('bytes=', '').split('-');
      const start = s ? Number(s) : 0;
      const end = e ? Math.min(Number(e), st.size - 1) : st.size - 1;
      if (start > end || start >= st.size) { res.writeHead(416, { 'Content-Range': 'bytes */' + st.size }); return res.end(); }
      res.writeHead(206, Object.assign({ 'Content-Range': 'bytes ' + start + '-' + end + '/' + st.size, 'Content-Length': end - start + 1 }, headers));
      return fs.createReadStream(f, { start, end }).pipe(res);
    }
    res.writeHead(200, Object.assign({ 'Content-Length': st.size }, headers));
    fs.createReadStream(f).pipe(res);
  });
}

http.createServer((req, res) => {
  const url = req.url || '/';
  if (url.startsWith('/api/')) api(req, res, url.split('?')[0]).catch(e => send(res, 400, { error: e.message || 'خطأ' }));
  else serve(req, res, url);
}).listen(PORT, () => console.log('رحلة المذاكرة شغالة على http://localhost:' + PORT));
