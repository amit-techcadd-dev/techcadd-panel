import { BadgeCheck, Building2, FileText, Hash, ShieldX, User } from 'lucide-react'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { VerifyShell } from '@/components/verify-shell'
import { clientIpFrom } from '@/lib/client-ip'
import { underLimit } from '@/lib/redis'
import { findLegacyCertificate } from '@/modules/certificates/legacy'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Certificate verification | techcadd' }

// Public: the QR code / link printed on a certificate of the OLD techcadd system
// (www.techcadd.com/certificate.php?reg=TCD/4009/472&code=4009, sent here by the website). A student given a certificate
// in this panel since goes to its /verify/<hash> page; otherwise a simple page says the certificate was issued by techcadd.
export default async function LegacyVerifyPage({ searchParams }: { searchParams: Promise<{ reg?: string | string[]; code?: string | string[] }> }) {
  const sp = await searchParams
  const one = (v?: string | string[]) => (Array.isArray(v) ? v[0] : v) ?? ''
  const reg = one(sp.reg), code = one(sp.code)
  const checked = new Date().toLocaleString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })

  // old numbers run in order: a few hundred checks per connection keeps a script from reading every student's name
  const ip = clientIpFrom(await headers())
  const who = ip && ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip ?? 'unknown'
  const allowed = await underLimit(`verify-legacy:${who}`, 60, 600)
  const v = reg && allowed ? await findLegacyCertificate(reg, code) : { found: false as const }
  if (v.found && v.redirect !== null) redirect(v.redirect)

  if (!v.found) return (
    <VerifyShell again>
      <style>{CSS}</style>
      <section className="vf-card">
        <div className="vr-band bad"><ShieldX size={30} /><div><strong>{allowed ? 'Not found' : 'Too many checks'}</strong><span>{allowed ? 'No techcadd certificate matches this link. It may be mistyped, cut short, or not genuine.' : 'Too many certificates were checked from this connection: please try again in a few minutes.'}</span></div></div>
        <div className="vr-body"><p className="vr-muted">Check the link or scan the QR code on the certificate again, or search by its registration number{reg ? <> (<b>{reg}</b>)</> : null} on the <a href="/verify">verification page</a>.</p></div>
      </section>
    </VerifyShell>
  )

  return (
    <VerifyShell again>
      <style>{CSS}</style>
      {v.certificates.map((c) => (
        <section className="vf-card" key={c.regNo}>
          <div className="vr-band ok"><BadgeCheck size={30} /><div><strong>Genuine certificate</strong><span>Checked {checked}</span></div></div>
          <div className="vr-body">
            <p className="vr-issued">This certificate is issued by <b>techcadd Computer Education</b>.</p>
            <dl className="vr-grid">
              <div><dt><Hash size={15} /> Registration no.</dt><dd>{c.regNo}</dd></div>
              <div><dt><User size={15} /> Student</dt><dd>{c.name}</dd></div>
              <div><dt><Building2 size={15} /> Branch</dt><dd>{c.branch}</dd></div>
            </dl>
            {c.href && <div className="vf-actions vr-actions"><a className="vr-btn primary" href={c.href}><FileText size={16} /> View certificate</a></div>}
            <p className="vr-code">{c.href ? 'A certificate was also issued in techcadd’s current system.' : 'Issued in techcadd’s earlier certificate system.'} This page is generated live from techcadd’s records.</p>
          </div>
        </section>
      ))}
    </VerifyShell>
  )
}

const CSS = `
.vr-band { display: flex; gap: 14px; align-items: center; padding: 20px 26px; color: #fff; }
.vr-band.ok { background: linear-gradient(135deg, #059669, #10b981); }
.vr-band.bad { background: linear-gradient(135deg, #b91c1c, #ef4444); }
.vr-band strong { display: block; font-size: 20px; letter-spacing: -.3px; }
.vr-band span { display: block; margin-top: 2px; font-size: 13.5px; opacity: .92; }
.vr-muted { margin: 0; color: #556080; font-size: 14px; }
.vr-issued { margin: 0; font-size: 17px; line-height: 1.5; color: #0f1437; }
.vr-muted a { color: #4f46e5; }
.vr-body { padding: 20px 26px 24px; display: grid; gap: 18px; }
.vr-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin: 0; }
.vr-grid > div { padding: 12px 14px; border: 1px solid #eef0f6; border-radius: 14px; background: #fafbff; }
.vr-grid dt { display: flex; align-items: center; gap: 6px; color: #8a93ad; font-size: 12px; font-weight: 700; }
.vr-grid dd { margin: 4px 0 0; font-size: 15px; font-weight: 700; color: #0f1437; overflow-wrap: anywhere; }
.vr-actions { display: flex; flex-wrap: wrap; gap: 10px; }
.vr-btn { display: inline-flex; align-items: center; gap: 8px; height: 44px; padding: 0 18px; border: 1.5px solid #d8dbea; border-radius: 12px; color: #10186a; font-size: 14px; font-weight: 700; text-decoration: none; background: #fff; }
.vr-btn.primary { border-color: transparent; background: linear-gradient(135deg, #10186a, #4a4af4); color: #fff; }
.vr-code { margin: 0; color: #9aa1bd; font-size: 11.5px; }
@media (max-width: 560px) { .vr-grid { grid-template-columns: 1fr; } .vr-body { padding: 18px; } .vr-band { padding: 18px; } }
`
