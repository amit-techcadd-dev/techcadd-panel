import Image from 'next/image'
import Link from 'next/link'
import {
  ArrowRight, BadgeCheck, CalendarCheck, ChartColumn, Check, GraduationCap, KeyRound, Lock, LogIn, PhoneCall, QrCode, Receipt,
  ShieldCheck, UserPlus, Wallet,
} from 'lucide-react'

export const metadata = { title: 'techcadd | Help & Support' }

const POINTS = [
  { icon: LogIn, title: 'One sign-in', text: 'One email and password for everything you use.' },
  { icon: Lock, title: 'Your records only', text: 'Each account sees just what it is allowed to.' },
  { icon: QrCode, title: 'Verified documents', text: 'Receipts and certificates carry a QR check.' },
  { icon: ShieldCheck, title: 'Safe by default', text: 'Temporary passwords, automatic sign-out.' },
]

const STEPS = [
  { icon: LogIn, title: 'Sign in', text: 'Open the sign-in page and enter the email and password given to you by your branch office.' },
  { icon: KeyRound, title: 'Set your own password', text: 'The first password is temporary. Choose your own before anything else: at least 10 characters, with a letter and a number.' },
  { icon: ArrowRight, title: 'Start working', text: 'You land on your own home screen, with the menu on the left showing the sections your account can use.' },
]

const FEATURES = [
  { icon: PhoneCall, title: 'Calls & enquiries', text: 'Log calls and walk-ins, set a follow-up date, and move an interested person on to an enquiry.' },
  { icon: UserPlus, title: 'Registration', text: 'Turn an enquiry into an admission with course, fee and enrolment date, and update it later if details change.' },
  { icon: Wallet, title: 'Fees', text: 'Collect instalments, apply approved discounts and see what is paid, due and overdue.' },
  { icon: Receipt, title: 'Receipts', text: 'Every payment gets a numbered receipt with a QR code that anyone can scan to confirm it is genuine.' },
  { icon: CalendarCheck, title: 'Batches & attendance', text: 'Create batches, assign trainers, follow the timetable and mark attendance for each class.' },
  { icon: BadgeCheck, title: 'Certificates', text: 'Request and approve certificates. Each one carries a code that can be checked online.' },
  { icon: ChartColumn, title: 'Dashboard & reports', text: 'See enquiries, admissions and collections at a glance, with follow-ups due today.' },
  { icon: GraduationCap, title: 'Student page', text: 'Students see their own fees, receipts, attendance and certificate, and nothing else.' },
]

const GUIDES = [
  { title: 'Take a new enquiry', menu: 'Visited Enquiry', steps: ['Open Visited Enquiry from the menu', 'Add the person, the course they want and a follow-up date', 'Use Enquiry Update to record each follow-up'] },
  { title: 'Register a student', menu: 'Registration', steps: ['Open Registration from the menu', 'Pick the enquiry or enter the student details', 'Set the course, total fee and enrolment date'] },
  { title: 'Collect a fee', menu: 'Fees', steps: ['Open Fees and find the student', 'Enter the amount received and how it was paid', 'Print or share the receipt that is created'] },
  { title: 'Mark attendance', menu: 'Attendance', steps: ['Open Attendance and choose the batch', 'Pick the class date', 'Mark each student and save'] },
  { title: 'Issue a certificate', menu: 'Students', steps: ['Open Students and find the student', 'Request the certificate once the course is complete', 'After approval, print it with its verification code'] },
  { title: 'Check your own details', menu: 'Student page', steps: ['Sign in with your student account', 'See fees paid and due, with receipts', 'See your attendance and certificate'] },
]

const FAQ = [
  { q: 'I forgot my password. What do I do?', a: 'On the sign-in page press "Forgot Password?", enter your email and open the link that is sent to you. The link works for 30 minutes and only once. If no email arrives, ask your branch office to reset the password for you.' },
  { q: 'It says "Too many attempts".', a: 'After 5 wrong tries the sign-in is paused for 15 minutes for that email. Wait, then try again or use "Forgot Password?".' },
  { q: 'Why was I asked to change my password?', a: 'A password given to you by someone else is temporary. This happens the first time you sign in and after the office resets your password.' },
  { q: 'I was signed out on my own.', a: 'A sign-in lasts 12 hours. You are also signed out everywhere when your password is changed or reset, or if your account is switched off.' },
  { q: 'I cannot see a section or a record.', a: 'Each account only shows what it is allowed to use, and staff see their own branch. If something you need is missing, ask your branch manager.' },
  { q: 'How do I check that a receipt or certificate is real?', a: 'Scan the QR code printed on it with a phone camera. It opens a page that confirms the document, with no sign-in needed.' },
  { q: 'How do I change my password later?', a: 'Sign in, open Settings and use "Change password". You need your current password.' },
]

export default function SupportPage() {
  return (
    <div className="sp">
      <header className="sp-nav">
        <Link href="/"><Image src="/tce.webp" alt="techcadd — Your Skill & Technology Partner" width={940} height={270} priority /></Link>
        <nav>
          <a href="#start">Getting started</a>
          <a href="#features">Features</a>
          <a href="#guides">How-to</a>
          <a href="#faq">Help</a>
          <Link href="/login" className="sp-btn">Sign In</Link>
        </nav>
      </header>

      <section className="sp-hero">
        <div className="sp-hero-glow" aria-hidden="true" />
        <div className="sp-hero-text">
          <p className="sp-eyebrow">Help &amp; Support</p>
          <h1>Everything you need to use techcadd</h1>
          <p className="sp-lead">A short guide to signing in, finding your way around and fixing the common problems.</p>
          <div className="sp-hero-actions">
            <Link href="/login" className="sp-btn sp-btn-light">Sign In <ArrowRight size={15} /></Link>
            <a href="#start" className="sp-btn sp-btn-ghost">How it works</a>
          </div>
        </div>
        {/* Decorative sketch of the app screen, not live data. */}
        <div className="sp-mock" aria-hidden="true">
          <div className="sp-mock-bar"><i /><i /><i /></div>
          <div className="sp-mock-body">
            <div className="sp-mock-side"><b /><span /><span className="on" /><span /><span /><span /></div>
            <div className="sp-mock-main">
              <div className="sp-mock-tiles"><div><em />Enquiries</div><div><em />Admissions</div><div><em />Fees</div></div>
              <div className="sp-mock-chart"><i style={{ height: '38%' }} /><i style={{ height: '56%' }} /><i style={{ height: '44%' }} /><i style={{ height: '72%' }} /><i style={{ height: '60%' }} /><i style={{ height: '88%' }} /><i style={{ height: '70%' }} /></div>
              <div className="sp-mock-rows"><span /><span /><span /></div>
            </div>
          </div>
        </div>
      </section>

      <section className="sp-points">
        {POINTS.map((p) => (
          <div key={p.title}>
            <span className="sp-card-icon"><p.icon size={18} /></span>
            <div><h3>{p.title}</h3><p>{p.text}</p></div>
          </div>
        ))}
      </section>

      <section className="sp-section" id="start">
        <p className="sp-eyebrow">Getting started</p>
        <h2>Three steps to begin</h2>
        <div className="sp-steps">
          {STEPS.map((s, i) => (
            <div className="sp-step" key={s.title}>
              <span className="sp-step-no">{i + 1}</span>
              <span className="sp-card-icon"><s.icon size={18} /></span>
              <h3>{s.title}</h3>
              <p>{s.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="sp-section sp-tint" id="features">
        <p className="sp-eyebrow">Features</p>
        <h2>One place for the whole institute</h2>
        <p className="sp-sub">What you see depends on your account. These are the main sections.</p>
        <div className="sp-grid">
          {FEATURES.map((f) => (
            <div className="sp-card" key={f.title}>
              <span className="sp-card-icon"><f.icon size={18} /></span>
              <h3>{f.title}</h3>
              <p>{f.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="sp-section" id="guides">
        <p className="sp-eyebrow">How-to</p>
        <h2>Common tasks, step by step</h2>
        <p className="sp-sub">Each task starts from the menu on the left of the screen.</p>
        <div className="sp-guides">
          {GUIDES.map((g) => (
            <div className="sp-guide" key={g.title}>
              <span className="sp-tag">{g.menu}</span>
              <h3>{g.title}</h3>
              <ol>{g.steps.map((s) => <li key={s}><Check size={14} />{s}</li>)}</ol>
            </div>
          ))}
        </div>
      </section>

      <section className="sp-section sp-tint" id="faq">
        <div className="sp-faq-wrap">
          <div>
            <p className="sp-eyebrow">Help</p>
            <h2>Common questions</h2>
            <p className="sp-sub">Quick answers to the problems people run into most.</p>
          </div>
          <div className="sp-faq">
            {FAQ.map((f) => (
              <details key={f.q}>
                <summary>{f.q}</summary>
                <p>{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className="sp-cta">
        <h2>Still stuck?</h2>
        <p>Contact your branch office. They can reset your password, switch your account back on and fix what you can see.</p>
        <Link href="/login" className="sp-btn sp-btn-light">Go to Sign In <ArrowRight size={15} /></Link>
      </section>

      <footer className="sp-foot">
        <Image src="/tce.webp" alt="techcadd" width={940} height={270} />
        <nav>
          <a href="#start">Getting started</a>
          <a href="#features">Features</a>
          <a href="#guides">How-to</a>
          <a href="#faq">Help</a>
          <Link href="/login">Sign In</Link>
          <Link href="/login/forgot">Forgot Password</Link>
        </nav>
        <p>© techcadd · Your Skill &amp; Technology Partner</p>
      </footer>
    </div>
  )
}
