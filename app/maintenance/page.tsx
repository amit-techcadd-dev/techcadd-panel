import Image from 'next/image'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ShieldCheck, Wrench } from 'lucide-react'
import { maintenance } from '@/lib/maintenance'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Under maintenance | techcadd' }

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' })

// What everyone but head office sees while maintenance mode is on (proxy.ts sends them here). Certificates can still
// be checked; head office can still sign in.
export default async function Page() {
  const m = await maintenance()
  if (!m.on) redirect('/')
  return (
    <main className="mt-page">
      <div className="mt-card">
        <Image src="/tce.webp" alt="techcadd" width={940} height={270} className="mt-logo" priority />
        <span className="mt-ico"><Wrench size={28} /></span>
        <h1>We are under maintenance</h1>
        <p>{m.message}</p>
        {m.until && <p className="mt-until">Expected back by <strong>{when(m.until)}</strong> (India time).</p>}
        <div className="mt-actions">
          <Link href="/verify" className="mt-verify"><ShieldCheck size={17} /> Verify a certificate</Link>
        </div>
        <small>Certificate checks by link or QR code keep working. <Link href="/login">Head office sign in</Link></small>
      </div>
    </main>
  )
}
