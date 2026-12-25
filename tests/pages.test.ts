import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { pages } from '../scripts/pages.mjs';
import { LICENCE } from '../src/licence/config';
import { SCOPE } from '../server/google.mjs';
const INFO = { seller: 'TEST <Shop>', contact: 'test@example.com', host: 'Vercel', updated: '2026-12-25', days: LICENCE.trialDays };
const P = pages(INFO), en = (h: string) => /<section id="en">([\s\S]*?)<\/section>/.exec(h)![1]!, ur = (h: string) => /<section id="ur"[^>]*>([\s\S]*?)<\/section>/.exec(h)![1]!;
describe('the public pages', () => {
  it('there is an introduction, a privacy policy and terms, each in both languages with the same parts', () => {
    expect(Object.keys(P)).toEqual(['about.html', 'privacy.html', 'terms.html']);
    for (const [n, h] of Object.entries(P)) { const parts = (s: string) => [...s.matchAll(/<(h1|h2|p|ul|li|a)\b/g)].map((m) => m[1]).join(' '); expect(parts(en(h)), n).toBe(parts(ur(h))); expect(en(h)).not.toMatch(/[\u0600-\u06ff]/); expect(h).not.toMatch(/undefined|<script|\bon\w+=|[\u2013\u2014]/); expect((ur(h).replace(/<[^>]+>/g, '').match(/[\u0600-\u06ff]/g) ?? []).length).toBeGreaterThan(300); }
  });
  it('the introduction links to the policy, and the policy says what Google wants to read', () => {
    expect(P['about.html']).toContain('href="/privacy"'); const t = en(P['privacy.html']!); for (const x of [SCOPE.split('/').pop()!, 'Limited Use', 'not sold', 'not used for advertising', 'artificial intelligence', 'email address', 'cookie', 'delete', 'myaccount.google.com', 'Vercel']) expect(t).toContain(x);
  });
  it('they name the provider when known, safely written, and otherwise say that they are not final', () => { for (const h of Object.values(P)) { expect(h).toContain('TEST &lt;Shop&gt;'); expect(h).toContain('test@example.com'); expect(h).not.toContain('not final'); } for (const h of Object.values(pages({ ...INFO, seller: '', contact: '' }))) { expect(en(h)).toContain('This page is not final'); expect(ur(h)).toContain('مکمل نہیں'); } });
  it('what they say about the code is still so', () => {
    const s = readFileSync('server/google.mjs', 'utf8'), drive = readFileSync('src/sync/drive.ts', 'utf8'), t = en(P['privacy.html']!);
    expect(s).not.toMatch(/console\.|node:fs|writeFile/); expect(t).toContain('no logging of our own'); expect(s).toContain('400 * 86400'); expect(t).toContain('400 days'); expect(s).toContain(', 900, \'Lax\''); expect(t).toContain('15 minutes');
    expect(drive).toContain('fields=user(permissionId,emailAddress),storageQuota(limit,usage)'); expect(en(P['about.html']!)).toContain(`${LICENCE.trialDays} days`);
  });
});
