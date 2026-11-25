// The branch tablet's key (modules/hr/face.ts): made when the tablet asks to be one, kept in this httpOnly cookie, so
// page scripts never see it. The tablet's own login signs in only where this cookie is (tabletLoginCheck).
export const TABLET_COOKIE = 'tc_tablet'
const KEY = /^[a-f0-9]{64}$/

export const tabletCookieOptions = { httpOnly: true, sameSite: 'lax' as const, path: '/', maxAge: 5 * 365 * 24 * 3600 }

/** The cookie's key when it is one, else the key the page passed (tablets registered before the cookie kept it in localStorage). */
export function pickTabletKey(cookie: string | null | undefined, passed: string | null | undefined): string | null {
  if (cookie && KEY.test(cookie)) return cookie
  if (passed && KEY.test(passed)) return passed
  return null
}
