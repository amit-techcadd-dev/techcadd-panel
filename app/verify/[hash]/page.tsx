import { verifyCertificate } from '@/modules/certificates/service'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Certificate verification | techcadd' }

// Public page: anyone holding the URL/QR can check a certificate. No login, no personal data beyond name + course.
export default async function VerifyPage({ params }: { params: Promise<{ hash: string }> }) {
  const { hash } = await params
  const v = await verifyCertificate(hash.toLowerCase())
  const box: React.CSSProperties = { maxWidth: 520, margin: '12vh auto', padding: 28, background: '#fff', borderRadius: 14, boxShadow: '0 24px 70px #17203320', fontFamily: 'system-ui, sans-serif' }
  return (
    <main style={{ minHeight: '100vh', background: '#f5f7fa', padding: 16 }}>
      <div style={box}>
        <p style={{ fontSize: 11, letterSpacing: '.08em', color: '#64748b', margin: 0 }}>techcadd · CERTIFICATE VERIFICATION</p>
        {!v.found ? (
          <>
            <h1 style={{ color: '#b91c1c', fontSize: 22 }}>Not found</h1>
            <p style={{ color: '#475569' }}>No certificate matches this code. It may be mistyped or forged.</p>
          </>
        ) : (
          <>
            <h1 style={{ color: v.revoked ? '#b91c1c' : '#15803d', fontSize: 22 }}>{v.revoked ? 'REVOKED' : 'Valid certificate'}</h1>
            <dl style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: '8px 12px', fontSize: 14, color: '#1e293b' }}>
              <dt style={{ color: '#64748b' }}>Awarded to</dt><dd style={{ margin: 0, fontWeight: 600 }}>{v.name}</dd>
              <dt style={{ color: '#64748b' }}>Course</dt><dd style={{ margin: 0 }}>{v.course}</dd>
              <dt style={{ color: '#64748b' }}>Branch</dt><dd style={{ margin: 0 }}>{v.branch}</dd>
              <dt style={{ color: '#64748b' }}>Certificate no.</dt><dd style={{ margin: 0 }}>{v.certNo}</dd>
              <dt style={{ color: '#64748b' }}>Issued on</dt><dd style={{ margin: 0 }}>{new Date(v.issuedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}</dd>
              <dt style={{ color: '#64748b' }}>Document</dt><dd style={{ margin: 0 }}><a href={`/verify/${hash}/certificate`} style={{ color: '#1d4ed8' }}>View / print certificate</a></dd>
              {v.revoked && <><dt style={{ color: '#64748b' }}>Reason</dt><dd style={{ margin: 0, color: '#b91c1c' }}>{v.revokedReason}</dd></>}
            </dl>
          </>
        )}
      </div>
    </main>
  )
}
