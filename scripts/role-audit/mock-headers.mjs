const jar = () => globalThis.__ck ?? {}
export async function cookies() {
  return {
    get: (n) => (jar()[n] !== undefined ? { name: n, value: jar()[n] } : undefined),
    getAll: () => Object.entries(jar()).map(([name, value]) => ({ name, value })),
    has: (n) => jar()[n] !== undefined, set() {}, delete() {},
  }
}
export async function headers() { return new Headers(globalThis.__hd ?? {}) }
export async function draftMode() { return { isEnabled: false, enable() {}, disable() {} } }
