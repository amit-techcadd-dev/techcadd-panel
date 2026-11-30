// Digital Asset Links: tells Android that the techcadd app (the APK made from this site, a Trusted Web Activity) belongs
// to this site, so it opens full screen without the browser's address bar. Public, no data. Set on the server:
// ANDROID_APP_PACKAGE (default com.techcadd.panel) and ANDROID_APP_SHA256 (the signing key's SHA-256 fingerprint; several
// separated by commas, e.g. the upload key and the Play Store key). Nothing set = an empty list.
export const dynamic = 'force-dynamic'

export function GET() {
  const pkg = (process.env.ANDROID_APP_PACKAGE ?? 'com.techcadd.panel').trim()
  const prints = (process.env.ANDROID_APP_SHA256 ?? '').split(',').map((x) => x.trim().toUpperCase()).filter((x) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(x))
  const body = prints.length ? [{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: pkg, sha256_cert_fingerprints: prints } }] : []
  return Response.json(body, { headers: { 'Cache-Control': 'public, max-age=3600' } })
}
