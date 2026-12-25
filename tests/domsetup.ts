/** Browser pieces jsdom lacks. Object URLs are counted so leaks and leftovers can be checked. */
export const screen = { wide: false };
export const urls = new Map<string, Blob>(); let n = 0;
if (typeof window !== 'undefined') {
  URL.createObjectURL = (b: Blob | MediaSource) => { const u = `blob:test/${++n}`; urls.set(u, b as Blob); return u; }; URL.revokeObjectURL = (u: string) => { urls.delete(u); };
  window.matchMedia = ((q: string) => ({ matches: q.includes('min-width') ? screen.wide : false, media: q, addEventListener() {}, removeEventListener() {} })) as never;
  window.scrollTo = () => {}; HTMLMediaElement.prototype.load = () => {}; HTMLMediaElement.prototype.pause = () => {};
}
