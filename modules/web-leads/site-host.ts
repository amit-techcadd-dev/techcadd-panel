/** 'https://www.TechcaddLudhiana.com/contact?x=1' -> 'techcaddludhiana.com'. Null when it is not a web address. Safe in the browser too. */
export function siteHostOf(raw: string | null | undefined): string | null {
  const v = raw?.trim()
  if (!v) return null
  try {
    const host = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? v : `https://${v}`).hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '')
    return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) || /^\d{1,3}(\.\d{1,3}){3}$/.test(host) ? host : null
  } catch {
    return null
  }
}
