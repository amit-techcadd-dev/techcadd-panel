import Image from 'next/image'
import Link from 'next/link'
import {
  ArrowRight, BadgeCheck, Briefcase, CalendarCheck, ChartColumn, Check, GraduationCap, KeyRound, LifeBuoy, Lock, LogIn, Megaphone, Mic, Palette,
  PhoneCall, QrCode, Receipt, ShieldCheck, UserPlus, Users, Wallet,
} from 'lucide-react'

// The public home page (what a visitor who is not signed in sees at the panel's address, and /support): who it is
// for (staff, students, anyone checking a certificate), how to start, what it does, step-by-step help and answers.
export const metadata = { title: 'techcadd | Institute ERP — sign in, help & certificate check' }

const DOORS = [
  { icon: Users, title: 'Staff', text: 'Counselors, trainers, accounts, managers and head office: sign in to your workspace.', href: '/login', cta: 'Staff sign in' },
  { icon: GraduationCap, title: 'Students', text: 'Your fees and receipts, classes and attendance, notes, tests and certificates.', href: '/login', cta: 'Student sign in' },
  { icon: BadgeCheck, title: 'Verify a certificate', text: 'Employers and colleges: check a techcadd certificate by its number or the QR code on it.', href: '/verify', cta: 'Verify now' },
]

const POINTS = [
  { icon: LogIn, title: 'One sign-in', text: 'One e-mail and password for everything you use.' },
  { icon: Lock, title: 'Your records only', text: 'Each account sees just what it is allowed to, in its own branch.' },
  { icon: QrCode, title: 'Verified documents', text: 'Receipts and certificates carry a QR code anyone can check.' },
  { icon: ShieldCheck, title: 'Safe by default', text: 'Temporary passwords, lockout on guessing, optional two-step sign-in.' },
]

const STEPS = [
  { icon: LogIn, title: 'Sign in', text: 'Open the sign-in page and enter the e-mail and password your branch office gave you.' },
  { icon: KeyRound, title: 'Set your own password', text: 'The first password is temporary. Choose your own before anything else: at least 10 characters, with a letter and a number.' },
  { icon: ArrowRight, title: 'Start working', text: 'You land on your own home screen. The menu on the left shows the sections your account can use.' },
]

const FEATURES = [
  { icon: PhoneCall, title: 'Calls, leads & enquiries', text: 'Log calls, walk-ins and website leads, share them out to telecallers and follow each one up on time.' },
  { icon: UserPlus, title: 'Admissions', text: 'Turn an enquiry into a registration with course, fee plan and dates; transfer or share students between branches.' },
  { icon: Wallet, title: 'Fees', text: 'Collect instalments, approve discounts and fee changes, and see what is paid, due and overdue.' },
  { icon: Receipt, title: 'Receipts', text: 'Every payment gets a numbered receipt with a QR code that anyone can scan to confirm it.' },
  { icon: CalendarCheck, title: 'Classes & attendance', text: 'Batches, trainers, daily attendance, syllabus progress, tests and study notes.' },
  { icon: BadgeCheck, title: 'Certificates', text: 'Course and project certificates, from the request to the e-mailed PDF, each verifiable online.' },
  { icon: Briefcase, title: 'Internship letters', text: 'Selection and completion letters on the right company’s letterhead.' },
  { icon: Mic, title: 'Seminars & workshops', text: 'A sign-up link and QR code, an optional quiz, and certificates e-mailed to everyone who earns one.' },
  { icon: Palette, title: 'Certificate designs', text: 'Design certificates on a canvas from ready-made templates, your own pictures and the techcadd logo.' },
  { icon: Megaphone, title: 'Messages', text: 'Fee reminders, birthday wishes, announcements and bulk WhatsApp to students or leads.' },
  { icon: LifeBuoy, title: 'Help desk', text: 'Students raise questions from their portal; staff answer, assign and close them.' },
  { icon: ChartColumn, title: 'Dashboard & reports', text: 'Pick any dates and see enquiries, admissions, collections and sources; export any list.' },
]

const GUIDES = [
  { title: 'Take a new enquiry', menu: 'Visited Enquiry', steps: ['Open Visited Enquiry from the menu', 'Add the person, the course they want and a follow-up date', 'Record each follow-up in Enquiry Update'] },
  { title: 'Register a student', menu: 'Registration', steps: ['Open Registration and pick the enquiry (or enter the details)', 'Set the course, total fee and payment plan', 'Save: the registration number and ID card are ready'] },
  { title: 'Collect a fee', menu: 'Fees', steps: ['Open Fees and find the student', 'Record payment: amount, mode and proof', 'Print or share the receipt that is created'] },
  { title: 'Mark today’s class', menu: 'My Classes', steps: ['Open My Classes and choose the batch', 'Tick the topics taught and who was present', 'Save the class'] },
  { title: 'Issue a certificate', menu: 'Certificate Requests', steps: ['Request it once the course is complete', 'Accounts confirms the fees are cleared', 'Issue it in Issue Certificate: it is e-mailed with its verification link'] },
  { title: 'Run a seminar or workshop', menu: 'Seminars & Workshops', steps: ['Create the event, add a quiz if you want one', 'Pick the certificate design', 'Share the link or print the QR poster'] },
]

const FAQ = [
  { q: 'I forgot my password. What do I do?', a: 'On the sign-in page press "Forgot Password?", enter your e-mail and open the link that is sent to you. The link works for 30 minutes and only once. If no e-mail arrives, ask your branch office to reset the password for you.' },
  { q: 'It says "Too many attempts".', a: 'After a few wrong passwords, sign-in pauses for a short while (from 30 seconds, growing longer if the wrong tries go on). Wait and try again, or use "Forgot Password?". Your branch manager can also clear the lock.' },
  { q: 'Why was I asked to change my password?', a: 'A password given to you by someone else is temporary. This happens the first time you sign in and after the office resets your password.' },
  { q: 'I was signed out on my own.', a: 'A sign-in lasts 12 hours. You are also signed out everywhere when your password is changed or reset, or if your account is switched off.' },
  { q: 'I cannot see a section or a record.', a: 'Each account only shows what it is allowed to use, and staff see their own branch. If something you need is missing, ask your branch manager.' },
  { q: 'How do I check that a receipt or certificate is real?', a: 'Scan the QR code printed on it with a phone camera, or open Verify a certificate and type the certificate or registration number. No sign-in is needed.' },
  { q: 'How do I change my password later?', a: 'Sign in, open your profile (top right) → My account → Change password. Staff get a code by e-mail to confirm it.' },
  { q: 'I am a student. Where are my receipts and certificate?', a: 'Sign in with the e-mail on your registration. Your portal shows your fees and receipts, classes, notes and tests, and your certificate once it is issued.' },
]

export default function SupportPage() {
  return (
    <div className="sp">
      <style>{CSS}</style>
      <header className="sp-nav">
        <Link href="/"><Image src="/tce.webp" alt="techcadd — Your Skill & Technology Partner" width={940} height={270} priority /></Link>
        <nav>
          <a href="#start">Getting started</a>
          <a href="#features">Features</a>
          <a href="#guides">How-to</a>
          <a href="#faq">Help</a>
          <Link href="/verify">Verify certificate</Link>
          <Link href="/login" className="sp-btn">Sign In</Link>
        </nav>
      </header>

      <section className="sp-hero">
        <div className="sp-hero-glow" aria-hidden="true" />
        <div className="sp-hero-text">
          <p className="sp-eyebrow">techcadd Institute ERP</p>
          <h1>Admissions, fees, classes and certificates — in one place</h1>
          <p className="sp-lead">The workspace of every techcadd branch: from the first call to the certificate in the student’s hand. Sign in to start, or check a certificate below.</p>
          <div className="sp-hero-actions">
            <Link href="/login" className="sp-btn sp-btn-light">Sign In <ArrowRight size={15} /></Link>
            <Link href="/verify" className="sp-btn sp-btn-ghost"><BadgeCheck size={15} /> Verify a certificate</Link>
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

      <section className="lp-doors" aria-label="Who are you?">
        {DOORS.map((d) => (
          <Link key={d.title} href={d.href} className="lp-door">
            <span className="lp-door-icon"><d.icon size={22} /></span>
            <h3>{d.title}</h3>
            <p>{d.text}</p>
            <span className="lp-door-cta">{d.cta} <ArrowRight size={15} /></span>
          </Link>
        ))}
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

      <section className="lp-verify">
        <div>
          <span className="lp-door-icon"><QrCode size={22} /></span>
          <div>
            <h2>Checking a techcadd certificate?</h2>
            <p>Scan the QR code on it, or type its certificate number or the student’s registration number. It takes a few seconds and needs no account.</p>
          </div>
        </div>
        <Link href="/verify" className="sp-btn">Verify a certificate <ArrowRight size={15} /></Link>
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
          <Link href="/verify">Verify a certificate</Link>
          <Link href="/login">Sign In</Link>
          <Link href="/login/forgot">Forgot Password</Link>
        </nav>
        <p>© {new Date().getFullYear()} techcadd Computer Education · Your Skill &amp; Technology Partner</p>
      </footer>
    </div>
  )
}

const CSS = `
.lp-doors { position: relative; z-index: 2; display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; max-width: 1180px; margin: -46px auto 0; padding: 0 clamp(16px, 5vw, 64px); }
.lp-door { display: grid; gap: 8px; align-content: start; padding: 24px 22px; border: 1px solid #e6e8f7; border-radius: 20px; background: #fff; color: inherit; text-decoration: none; box-shadow: 0 24px 50px -28px #1a1f7166; transition: transform .15s, box-shadow .15s, border-color .15s; }
.lp-door:hover { transform: translateY(-4px); border-color: #c7cbf5; box-shadow: 0 30px 60px -28px #1a1f7188; }
.lp-door h3 { margin: 6px 0 0; font-size: 18px; color: #1a1f71; }
.lp-door p { margin: 0; color: #5a607d; font-size: 13.5px; }
.lp-door-icon { width: 46px; height: 46px; display: grid; place-items: center; border-radius: 14px; background: linear-gradient(135deg, #1a1f71, #4a4af4); color: #fff; flex: none; }
.lp-door-cta { display: inline-flex; align-items: center; gap: 6px; margin-top: 6px; color: #4a4af4; font-weight: 700; font-size: 13.5px; }
.lp-verify { display: flex; align-items: center; justify-content: space-between; gap: 18px; flex-wrap: wrap; max-width: 1052px; margin: 0 auto clamp(40px, 6vw, 72px); padding: 24px 28px; border-radius: 22px; background: linear-gradient(120deg, #eef0ff, #e6fbf5); border: 1px solid #dfe3fb; }
.lp-verify > div { display: flex; gap: 16px; align-items: center; max-width: 720px; }
.lp-verify h2 { margin: 0 0 4px; font-size: 22px; color: #1a1f71; }
.lp-verify p { margin: 0; color: #4b5270; }
@media (max-width: 860px) { .lp-doors { grid-template-columns: 1fr; margin-top: 16px; } .lp-verify { margin-left: 16px; margin-right: 16px; } }
`
