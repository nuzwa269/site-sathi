// Coachpro Key Studio licence check for JavaScript (browser, Electron, Node 18+).
// Works offline. Ed25519 signatures are checked with the built-in Web Crypto
// API; older browsers without Ed25519 fall back to the bundled
// noble-ed25519.js (MIT licence), loaded only when needed.
//
//   import { checkKey, deviceCode } from './license.mjs';
//   const code = await deviceCode(PRODUCT.prefix);          // show to customer
//   const st = await checkKey(savedKey, { ...PRODUCT, machineCode: code });
//   if (!st.valid) showLicenceScreen(st.reason);
//
// PRODUCT = { prefix: 'ABC', publicKey: '64 hex characters' } (see license-config.mjs).
// The public key is not secret: it can only check keys, never make them.

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const EPOCH_MS = Date.UTC(2024, 0, 1);
const DAY_MS = 86400000;
const PLANS = { 1: 'monthly', 2: 'yearly', 3: 'lifetime', 4: 'custom', 5: 'trial' };
const BINDS = { 0: 'none', 1: 'machine', 2: 'domain' };

/* @export */ const REASONS = {
  ok: 'ok', format: 'format', prefix: 'prefix', signature: 'signature',
  wrongMachine: 'wrong_machine', wrongDomain: 'wrong_domain', expired: 'expired', clock: 'clock',
};

let nobleURL = null; // set by the classic build
/* @export */ function setNobleURL(u) { nobleURL = u; }

function compact(s) { return String(s || '').toUpperCase().replace(/[^A-Z2-7]/g, ''); }
function group(s, n) { const out = []; for (let i = 0; i < s.length; i += n) out.push(s.slice(i, i + n)); return out.join('-'); }

function b32decode(s) {
  const out = []; let bits = 0, val = 0;
  for (const c of s) {
    const i = B32.indexOf(c); if (i < 0) return null;
    val = (val << 5) | i; bits += 5;
    if (bits >= 8) { bits -= 8; out.push((val >>> bits) & 255); }
  }
  // Reject keys with leftover bits that are not zero (not canonical).
  if (bits >= 5 || (val & ((1 << bits) - 1)) !== 0) return null;
  return new Uint8Array(out);
}
function b32encode(b) {
  let out = '', bits = 0, val = 0;
  for (const x of b) { val = (val << 8) | x; bits += 8; while (bits >= 5) { bits -= 5; out += B32[(val >>> bits) & 31]; } }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}
function hexToBytes(h) {
  h = String(h || '').trim();
  if (!/^[0-9a-fA-F]{64}$/.test(h)) throw new Error('licence: public key must be 64 hex characters');
  return new Uint8Array(h.match(/../g).map((x) => parseInt(x, 16)));
}
const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const dayStr = (n) => new Date(EPOCH_MS + n * DAY_MS).toISOString().slice(0, 10);
const utf8 = (b) => new TextDecoder().decode(b);

function cryptoApi() {
  const c = globalThis.crypto;
  if (!c || !c.subtle) throw new Error('licence: Web Crypto is not available (use https or localhost)');
  return c;
}

async function verifyEd25519(pub, msg, sig) {
  try {
    const k = await cryptoApi().subtle.importKey('raw', pub, { name: 'Ed25519' }, false, ['verify']);
    return await cryptoApi().subtle.verify({ name: 'Ed25519' }, k, sig, msg);
  } catch {
    // This browser has no Ed25519 in Web Crypto: use the bundled code.
  }
  const url = nobleURL || new URL('./noble-ed25519.js', import.meta.url).href;
  const ed = await import(url);
  try { return await ed.verifyAsync(sig, msg, pub, { zip215: false }); } catch { return false; }
}

/* @export */ function normalizeMachineCode(s) {
  const c = compact(s);
  if (c.length !== 16 || !b32decode(c)) return null;
  return group(c, 4);
}

/* @export */ function normalizeDomain(s) {
  let d = String(s || '').trim().toLowerCase();
  const i = d.indexOf('://'); if (i >= 0) d = d.slice(i + 3);
  d = d.split(/[/?#]/)[0];
  const at = d.lastIndexOf('@'); if (at >= 0) d = d.slice(at + 1);
  d = d.replace(/:\d+$/, '').replace(/\.$/, '').replace(/^www\./, '');
  if (!d || d.length > 80 || !/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(d)) return null;
  return d;
}

class LicenceError extends Error { constructor(reason) { super(reason); this.reason = reason; } }

// parseKey checks the signature and returns what the key says. It throws a
// LicenceError whose .reason is 'format', 'prefix' or 'signature'.
/* @export */ async function parseKey(key, { prefix, publicKey }) {
  const k = String(key || '').toUpperCase().replace(/\s+/g, '');
  const i = k.indexOf('-');
  if (i < 0) throw new LicenceError(REASONS.format);
  if (k.slice(0, i) !== prefix) throw new LicenceError(REASONS.prefix);
  const body = compact(k.slice(i + 1));
  const raw = b32decode(body);
  if (!raw || raw.length < 14 + 64 || b32encode(raw) !== body) throw new LicenceError(REASONS.format);
  const p = raw.slice(0, raw.length - 64), sig = raw.slice(raw.length - 64);
  const head = new TextEncoder().encode('KeyStudio-v2|' + prefix + '|');
  const msg = new Uint8Array(head.length + p.length); msg.set(head); msg.set(p, head.length);
  if (!(await verifyEd25519(hexToBytes(publicKey), msg, sig))) throw new LicenceError(REASONS.signature);
  if (p[0] !== 2 || !PLANS[p[1]] || !BINDS[p[2]]) throw new LicenceError(REASONS.format);
  const u16 = (o) => (p[o] << 8) | p[o + 1];
  const l = { prefix, licence_id: hex(p.slice(3, 7)), plan: PLANS[p[1]], bind: BINDS[p[2]], issued_on: dayStr(u16(7)),
    expires_on: u16(9) === 0xffff ? '' : dayStr(u16(9)), customer: '', machine_code: '', domain: '', edition: '' };
  let j = 11;
  const take = (n) => { if (j + n > p.length) throw new LicenceError(REASONS.format); const b = p.slice(j, j + n); j += n; return b; };
  l.customer = utf8(take(take(1)[0]));
  if (l.bind === 'machine') l.machine_code = group(b32encode(take(10)), 4);
  if (l.bind === 'domain') l.domain = utf8(take(take(1)[0]));
  l.edition = utf8(take(take(1)[0]));
  if (j !== p.length) throw new LicenceError(REASONS.format);
  return l;
}

function localDay(d) {
  const x = d instanceof Date ? d : (d ? new Date(d + 'T12:00:00') : new Date());
  return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
}
const dayNum = (s) => Math.round((Date.parse(s + 'T00:00:00Z') - EPOCH_MS) / DAY_MS);

// checkKey parses the key and checks the machine or website and the dates.
// Returns { valid, reason, days_left (-1 = lifetime, 0 = last day), licence }.
// Options: prefix, publicKey, machineCode (machine keys), domain (website
// keys; in a browser it defaults to location.hostname), today ('YYYY-MM-DD').
/* @export */ async function checkKey(key, opts) {
  let l;
  try { l = await parseKey(key, opts); } catch (e) { if (e instanceof LicenceError) return { valid: false, reason: e.reason, days_left: -1, licence: null }; throw e; }
  const st = { valid: false, reason: REASONS.ok, days_left: -1, licence: l };
  if (l.bind === 'machine' && normalizeMachineCode(opts.machineCode) !== l.machine_code) return { ...st, reason: REASONS.wrongMachine };
  if (l.bind === 'domain') {
    const here = opts.domain || (globalThis.location && globalThis.location.hostname) || '';
    if (normalizeDomain(here) !== l.domain) return { ...st, reason: REASONS.wrongDomain };
  }
  const today = dayNum(localDay(opts.today));
  if (today < dayNum(l.issued_on) - 1) return { ...st, reason: REASONS.clock };
  if (l.expires_on) {
    st.days_left = dayNum(l.expires_on) - today;
    if (st.days_left < 0) return { ...st, reason: REASONS.expired };
  }
  return { ...st, valid: true };
}

// machineCodeFrom makes the 16-letter code from any identifying text; it
// matches the Go and PHP helpers (same text and prefix -> same code).
/* @export */ async function machineCodeFrom(prefix, ...parts) {
  const data = new TextEncoder().encode('KeyStudio|machine|' + prefix + '|' + parts.join('|'));
  const h = new Uint8Array(await cryptoApi().subtle.digest('SHA-256', data));
  return group(b32encode(h.slice(0, 10)), 4);
}

// deviceCode gives a browser its own code, kept in localStorage. Clearing the
// browser's site data, another browser or private mode gives a new code (then
// make a new key). For Electron/Node, build the code with machineCodeFrom
// from something stable on that computer instead.
/* @export */ async function deviceCode(prefix) {
  const store = globalThis.localStorage;
  const name = 'keystudio-device-' + prefix;
  let id = store && store.getItem(name);
  if (!id) {
    id = hex(cryptoApi().getRandomValues(new Uint8Array(16)));
    if (store) store.setItem(name, id);
  }
  return machineCodeFrom(prefix, 'browser', id);
}

/* @end */
export { REASONS, setNobleURL, normalizeMachineCode, normalizeDomain, parseKey, checkKey, machineCodeFrom, deviceCode, LicenceError };
