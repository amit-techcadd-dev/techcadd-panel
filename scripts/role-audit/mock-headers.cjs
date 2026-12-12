const jar = () => globalThis.__ck ?? {}
exports.cookies = async () => ({
  get: (n) => (jar()[n] !== undefined ? { name: n, value: jar()[n] } : undefined),
  getAll: () => Object.entries(jar()).map(([name, value]) => ({ name, value })),
  has: (n) => jar()[n] !== undefined, set() {}, delete() {},
})
exports.headers = async () => new Headers(globalThis.__hd ?? {})
exports.draftMode = async () => ({ isEnabled: false, enable() {}, disable() {} })
