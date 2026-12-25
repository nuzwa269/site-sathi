// @vitest-environment jsdom
import './domsetup';
import { expect, it } from 'vitest';
import { offline } from '../src/ui/offline';
import { drafts } from '../src/ui/ctx';
it('T23 an update is held by an unsaved edit and by a running export, and is asked for only by the person', async () => {
  const sent: unknown[] = []; const reg = { installing: null, waiting: { postMessage: (m: unknown) => sent.push(m) }, active: { postMessage: (_m: unknown, p: MessagePort[]) => p[0]!.postMessage({ ok: true }) }, addEventListener() {}, update: async () => {} };
  Object.defineProperty(navigator, 'serviceWorker', { value: { controller: {}, register: async () => reg, ready: Promise.resolve(reg), addEventListener() {} }, configurable: true }); await offline.start(() => true); expect(offline.get()).toMatchObject({ update: true, ready: true }); expect(sent).toEqual([]);
  drafts.set('x', true); expect(offline.get().held).toBe(true); offline.apply(); expect(sent).toEqual([]); drafts.set('x', false); offline.hold(true); expect(offline.get().held).toBe(true); offline.apply(); expect(sent).toEqual([]); offline.hold(false); offline.apply(); expect(sent).toEqual([{ t: 'activate' }]);
  await offline.verify(() => false); expect(offline.get().ready).toBe(false);
});
