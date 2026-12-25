import 'fake-indexeddb/auto';
// The jsdom environment replaces some built-in classes with copies of its own; Node's own functions keep returning the originals.
const real = Object.getPrototypeOf(structuredClone(new Uint8Array(1))).constructor as typeof Uint8Array;
if (real !== Uint8Array) { globalThis.Uint8Array = real; globalThis.ArrayBuffer = structuredClone(new ArrayBuffer(1)).constructor as typeof ArrayBuffer; }
