/** Makes licence keys for the tests, in the same format as Coachpro Key Studio. The pair is made anew in each run and thrown away; it can never open the real app. */
import { generateKeyPairSync, sign } from 'node:crypto';
import { daysBetween } from '../src/core/text';
const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const b32 = (b: Uint8Array) => { let out = '', bits = 0, v = 0; for (const x of b) { v = (v << 8) | x; bits += 8; while (bits >= 5) { bits -= 5; out += A[(v >>> bits) & 31]; } } if (bits) out += A[(v << (5 - bits)) & 31]; return out; };
const unb32 = (s: string) => { const o: number[] = []; let bits = 0, v = 0; for (const c of s.replace(/-/g, '')) { v = (v << 5) | A.indexOf(c); bits += 5; if (bits >= 8) { bits -= 8; o.push((v >>> bits) & 255); } } return o; };
let n = 1;
export function studio(prefix = 'TESTBP') {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519'); const pub = Buffer.from(publicKey.export({ type: 'spki', format: 'der' })).subarray(-32).toString('hex');
  return { prefix, publicKey: pub, key(o: { machine?: string; domain?: string; issued?: string; expires?: string; customer?: string; plan?: number } = {}) {
    const day = (d: string) => daysBetween('2024-01-01', d), u16 = (x: number) => [x >> 8, x & 255], str = (s: string) => { const b = [...new TextEncoder().encode(s)]; return [b.length, ...b]; };
    const p = Uint8Array.from([2, o.plan ?? 4, o.machine ? 1 : o.domain ? 2 : 0, 0, 0, n >> 8, n++ & 255, ...u16(day(o.issued ?? '2026-12-22')), ...(o.expires ? u16(day(o.expires)) : [255, 255]), ...str(o.customer ?? 'TEST customer'), ...(o.machine ? unb32(o.machine) : []), ...(o.domain ? str(o.domain) : []), ...str('')]);
    const sig = sign(null, Buffer.concat([Buffer.from(`KeyStudio-v2|${prefix}|`), p]), privateKey); return `${prefix}-${b32(Uint8Array.from([...p, ...sig])).match(/.{1,5}/g)!.join('-')}`;
  } };
}
