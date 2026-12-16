import Image from 'next/image'
import Link from 'next/link'
import {
  AlertTriangle, ArrowRight, Award, BadgeCheck, BookMarked, BookOpen, Briefcase, CalendarCheck, Camera, Check, ClipboardList, FileText, HandHelping,
  Home, IdCard, KeyRound, LifeBuoy, Link2, LogIn, Mail, MailCheck, Presentation, ShieldCheck, Smartphone, User, Wallet,
} from 'lucide-react'
import { LANDING_CSS, LandingNav } from '@/components/landing'

// The Student guide (public, linked from the top bar of the home page and the sign-in page): every step from the
// registration link to the certificate, each tab of the student panel and every link a student meets, in detail.
// Server-rendered, no script. Keep it in step with the screens: components/join-form.tsx, the login e-mail
// (modules/branches/welcome.ts), app/login, components/student-portal.tsx and components/portal-profile.tsx.
export const metadata = {
  title: 'Student guide | techcadd',
  description: 'How to use the techcadd student panel: registration form, login e-mail, one-time password, profile uploads, every tab and link, step by step.',
}

const STEPS = [
  { id: 'step-1', icon: ClipboardList, title: 'Fill the registration form', text: 'From the link the office sends you' },
  { id: 'step-2', icon: MailCheck, title: 'Check your e-mail', text: '“techcadd — your login”' },
  { id: 'step-3', icon: KeyRound, title: 'Sign in & set a password', text: 'With the one-time password' },
  { id: 'step-4', icon: Camera, title: 'Upload your details', text: 'Photo and Aadhaar card' },
  { id: 'panel', icon: Home, title: 'Use your panel', text: 'Fees, classes, attendance…' },
  { id: 'certificate', icon: Award, title: 'Get your certificate', text: 'Request it when you are ready' },
]

const TOC = [
  ['before', 'Before you start'], ['step-1', '1. Registration form'], ['step-2', '2. Check your e-mail'], ['step-3', '3. Sign in (one-time password)'],
  ['code', 'If a code is asked'], ['step-4', '4. Upload your details'], ['app', 'Install the app'], ['panel', 'Your panel, tab by tab'], ['attendance', 'How attendance is counted'],
  ['certificate', 'Getting your certificate'], ['links', 'Every link you will use'], ['trouble', 'Problems & answers'], ['safety', 'Keep your account safe'],
] as const

const TABS: { icon: typeof Home; name: string; sub: string; items: string[] }[] = [
  { icon: Home, name: 'Home', sub: 'Your day at a glance', items: [
    'Your course done % and attendance % at the top.',
    'Tiles for Attendance, Fees due, Grades and Certificate (Issued / Requested / Ready / In progress).',
    'Up next: your next class, today’s topic and your next instalment. A red alert shows if a payment is overdue.',
    'Notice board: announcements from your branch (pinned ones first).',
    'Master classes for you: the next special classes for your course, with the “I’m interested” button.',
    'Quick actions: ID card, Receipts, Attendance, Grades, Certificate, Get help, Interview prep.',
    'Rate today’s class (1 to 5 stars). Below 4 stars, write what went wrong. The rating goes to your branch manager, not to your trainer, and you can change it the same day.',
  ] },
  { icon: BookOpen, name: 'My course', sub: 'Your course, batch and trainer', items: [
    'Course name, registration number, hours, mode and status.',
    'Timeline: Enrolled → Classes started → Course ends.',
    'Batch & trainer: timing, days, room and your trainer’s e-mail.',
    'Your branch: address and phone.',
  ] },
  { icon: BookMarked, name: 'Syllabus & notes', sub: 'What you have covered, and your trainer’s notes', items: [
    'The syllabus topic by topic. Press “Mark done” on a topic you have learnt (or “Mark module done” for a whole module); “Undo” takes it back.',
    'A topic shows “Complete · locked” once both you and your trainer have ticked it.',
    'Syllabus PDF: download it when your course has one.',
    'Notes from your trainer: links (Open) and files (File).',
  ] },
  { icon: Presentation, name: 'Master classes', sub: 'Special classes for your course: book your seat', items: [
    'Special classes by experts and trainers, picked for your branch, course or trainer: the title, who takes it, the date and time, and where (online or at the branch).',
    'Press “I’m interested” to book your seat. “Seat booked” shows once it is yours; “Cancel seat” gives it back (until the class starts).',
    'An online class shows its link once you have booked; it says “Join now” from 15 minutes before the start.',
    'Some classes have limited seats (“seats left”); “Booking closed” or “Seats full” means no more bookings. You may also get the invitation on WhatsApp.',
  ] },
  { icon: Wallet, name: 'Fees', sub: 'What you paid and what is next', items: [
    'Total fees, Paid and Balance.',
    'Payment plan: each instalment as Paid, Overdue or Upcoming, with its date.',
    'Receipts: every payment, with View (on screen) and PDF (download). Each receipt has a QR code anyone can scan to check it.',
    'Fees are paid at your branch office (cash, card or UPI); the receipt appears here. All fees are non-refundable.',
  ] },
  { icon: CalendarCheck, name: 'Attendance', sub: 'Every class, day by day', items: [
    'Your overall %, with Present, Absent and Classes.',
    'The bar “Certificate needs …%” says “On track ✓” or how many % you are short.',
    'A month calendar (Present / Absent / Today) and the Class log of every class.',
    'See “How attendance is counted” below.',
  ] },
  { icon: Award, name: 'Grades', sub: 'Tests, assignments and your project', items: [
    'Average score, tests & assignments and your capstone project.',
    'Your project: write the Project title and Tools used, then “Send to my trainer”. Once approved it is fixed, and it is printed on your project certificate.',
    'All grades, with answer-sheet links where the trainer added them.',
  ] },
  { icon: FileText, name: 'Documents', sub: 'ID card, certificate and letters', items: [
    'Student ID card: “Open & print”.',
    'Course certificate: View it when issued (and the Project certificate when you have one), or “Request certificate” when you are eligible. If not yet, it lists what is still missing.',
    'Internship letters: your Selection letter and Completion letter — open them on screen or download the PDF.',
    'Downloads: View or PDF for your certificate (and project certificate), and for each internship letter. The ID card opens to print.',
    'My profile & documents: your photo, Aadhaar number and Aadhaar card (see step 4).',
  ] },
  { icon: Briefcase, name: 'Interview prep', sub: 'Practise, polish your resume and get job-ready', items: [
    'Tools: GitHub project analysis, ATS resume checker and AI resume builder.',
    'A checklist for your course, and a way to ask a trainer for a mock interview.',
  ] },
  { icon: LifeBuoy, name: 'Help desk', sub: 'Ask your branch anything', items: [
    'Press “Ask a question”, choose the topic (Fees & receipts, Course & classes, Attendance, Certificate & letters, ID card, Login & portal, Something else), write a subject and your question, then “Send to the branch”.',
    'You get a question number. The branch answers right here and you get an e-mail. “New reply” shows when there is an answer.',
    'When you are happy, press “My question is answered — close it”. Writing again re-opens it. You can rate the answer.',
    'Common questions are answered at the bottom of this tab.',
  ] },
  { icon: HandHelping, name: 'Ask a trainer', sub: 'Project or study help from any trainer', items: [
    'Choose what you need: Project help, A topic I am stuck on, Career & interview, or Something else, and describe it.',
    '“Send to all trainers”: trainers of every branch can offer to help. Press “Choose” on the one you want.',
    'When it is done press “I got the help — done”, or “Cancel request” if you no longer need it.',
  ] },
  { icon: User, name: 'Account', sub: 'Your details and password', items: [
    'Your name, e-mail, registration number, branch, course, enrolment date and the last 4 digits of your Aadhaar.',
    'Change password: your current password, then the new one twice.',
    'Your name, phone or e-mail are wrong? Ask on the Help desk; the office corrects them.',
    'Sign out.',
  ] },
]

const LINKS: { path: string; what: string; signIn: string }[] = [
  { path: '/', what: 'Home page of the panel. Signed in, it opens your student panel.', signIn: 'No' },
  { path: '/student-guide', what: 'This guide.', signIn: 'No' },
  { path: '/join/…', what: 'Your registration form (the link the office sends you on WhatsApp). Works for 7 days, until you send it.', signIn: 'No' },
  { path: '/login', what: 'Sign in: your e-mail and password (the first time, the one-time password from the e-mail).', signIn: 'No' },
  { path: '/login/forgot', what: 'Forgot password: get a reset link by e-mail.', signIn: 'No' },
  { path: '/login/reset', what: 'Where the reset link from the e-mail takes you, to choose a new password.', signIn: 'No' },
  { path: '/login/verify', what: 'Only if your account asks for a code at sign-in: type the 6-digit code from the e-mail.', signIn: 'No' },
  { path: '/?tab=fees', what: 'Your panel, opened on a tab (home, course, learn, fees, attendance, grades, documents, interview, help, trainer, account).', signIn: 'Yes' },
  { path: '/receipts/…', what: 'One of your receipts (View), with Download PDF and Print. Opened from Fees.', signIn: 'Yes' },
  { path: '/letters/…/pdf', what: 'Download an internship letter as a PDF (Documents → PDF).', signIn: 'Yes' },
  { path: '/verify/…/certificate/pdf', what: 'Download your certificate as a PDF (Documents → PDF).', signIn: 'No' },
  { path: '/registrations/…/id-card', what: 'Your ID card, to open, print or download as a PDF. Opened from Documents.', signIn: 'Yes' },
  { path: '/verify', what: 'Check any techcadd certificate by its number or the registration number. Give this to an employer.', signIn: 'No' },
  { path: '/verify/…', what: 'Your certificate’s own page: the QR code on it opens this. Anyone can see it is genuine.', signIn: 'No' },
]

const TROUBLE: { q: string; a: React.ReactNode }[] = [
  { q: 'I did not get the login e-mail.', a: <>The login is made after your first fee payment, and it is sent to the e-mail you wrote in your form. Look in <b>Spam</b>, <b>Promotions</b> and <b>Updates</b>, and search your mailbox for “techcadd”. Still nothing? Ask your branch office: they can check your e-mail address and press “Portal login” to send it again (if the mail cannot go, they see the one-time password on their screen and can give it to you).</> },
  { q: 'It says “Invalid email or password”.', a: <>Use the e-mail exactly as in your login e-mail (it is your username). Copy the one-time password carefully: capital and small letters are different and there are no spaces. If you already set your own password, the one-time password no longer works: use yours, or press “Forgot Password?”.</> },
  { q: 'It says “Too many wrong passwords. Try again in …”.', a: <>After 4 wrong tries sign-in pauses: 30 seconds first, then longer (1 minute, 10 minutes, 30 minutes, 1 hour) if wrong tries go on. Wait, then try again, or use “Forgot Password?”. Your branch office can clear the lock.</> },
  { q: 'I forgot my password.', a: <>On the sign-in page press <b>Forgot Password?</b>, type your e-mail and press “Send Reset Link”. Open the e-mail “techcadd — reset your password” and press “Reset password”. The link works for <b>30 minutes and only once</b>. No e-mail? Check Spam, or ask your branch office to reset it.</> },
  { q: 'My registration link says it is not valid or has expired.', a: <>A link works for 7 days and closes once you press “Send my details”. If it expired, or you already sent it, ask the office for a new one. You cannot change the details after sending: tell the office what is wrong.</> },
  { q: 'The Aadhaar card upload is refused.', a: <>Only a picture (JPG, PNG, WebP) or a PDF up to <b>5 MB</b> can be uploaded. A phone photo is often bigger: take it again at a lower size, or crop it, or save it as a PDF. Still stuck? Ask on the Help desk (topic “ID card” or “Login & portal”).</> },
  { q: 'How do I download my certificate or letter?', a: <>Open <b>Documents</b>. Next to your certificate and each internship letter press <b>PDF</b>: the file is saved to your phone’s Downloads. Receipts: <b>Fees → Receipts → PDF</b>. On a computer you can also open a document and press “Print”.</> },
  { q: 'How do I install the app?', a: <>On Android (Chrome) or a computer (Chrome, Edge), the panel shows <b>Install the techcadd app</b> — press <b>Install</b>, or use the browser menu → “Install app” / “Add to Home screen”. On iPhone / iPad open the panel in <b>Safari</b>, tap <b>Share</b> and then <b>Add to Home Screen</b>. It is also under Account → The techcadd app.</> },
  { q: 'My attendance looks wrong.', a: <>Your trainer marks attendance after each class; a class day that was not marked counts as not present until it is. If a day is wrong, ask on the Help desk (topic “Attendance”) with the date.</> },
  { q: 'I cannot request my certificate.', a: <>Open Documents → Course certificate: it lists exactly what is still missing (fees, attendance, project approval, the course end date or the syllabus). When everything is done, the “Request certificate” button appears.</> },
  { q: 'I was signed out on my own.', a: <>A sign-in lasts 12 hours. You are also signed out everywhere when your password is changed or reset. Just sign in again.</> },
  { q: 'My name, phone or e-mail is wrong.', a: <>Ask on the Help desk. The office corrects it; you cannot change these yourself. Your certificate is printed with the name on record, so check it early.</> },
]

export default function StudentGuidePage() {
  const year = new Date().getFullYear()
  return (
    <div className="lp">
      <style>{LANDING_CSS + CSS}</style>
      <LandingNav current="guide" />

      {/* ---- hero ---- */}
      <section className="sg-hero">
        <div className="lp-wrap">
          <span className="lp-pill"><BookOpen size={14} /> Student guide</span>
          <h1>Your techcadd student panel, <span>step by step.</span></h1>
          <p>From the registration form to your certificate: how to check your e-mail, sign in with the one-time password, upload your details, and use every part of your panel — on your phone or computer.</p>
          <ol className="sg-steps">
            {STEPS.map((s, i) => (
              <li key={s.id}>
                <a href={`#${s.id}`}>
                  <span className="sg-n">{i + 1}</span>
                  <s.icon size={18} />
                  <b>{s.title}</b>
                  <small>{s.text}</small>
                </a>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <div className="lp-wrap sg-layout">
        {/* ---- contents ---- */}
        <aside className="sg-toc">
          <details open>
            <summary>On this page</summary>
            <nav aria-label="On this page">{TOC.map(([id, t]) => <a key={id} href={`#${id}`}>{t}</a>)}</nav>
          </details>
          <Link href="/login" className="lp-btn lp-btn-dark sg-toc-btn"><LogIn size={15} /> Student sign in</Link>
        </aside>

        <main className="sg-main">
          {/* ---- before you start ---- */}
          <section id="before" className="sg-sec">
            <h2>Before you start</h2>
            <div className="sg-cards3">
              <div><Mail size={20} /><b>Your own e-mail</b><small>Everything comes to it: your login, receipts, answers to your questions and your certificate. Give an e-mail you can open.</small></div>
              <div><Smartphone size={20} /><b>Phone or computer</b><small>The panel works in any browser (Chrome, Safari, Edge). No app to install.</small></div>
              <div><IdCard size={20} /><b>Your Aadhaar card</b><small>Keep a clear photo of it ready, and be ready for a photo of yourself, for your ID card.</small></div>
            </div>
            <p className="sg-note"><ShieldCheck size={16} /> The panel’s address is the one in your browser now. Sign in only here — techcadd never asks for your password on WhatsApp or on the phone.</p>
          </section>

          {/* ---- step 1 ---- */}
          <section id="step-1" className="sg-sec">
            <div className="sg-stephead"><span className="sg-n">1</span><div><em>Step 1</em><h2>Fill the registration form</h2></div></div>
            <p>When you join, the office sends you a <b>registration link</b> on WhatsApp (it looks like <code>…/join/xxxxxxxx</code>). Open it on your phone and fill in your details <b>exactly as on your ID proof</b>. It takes about 2 minutes. Fields marked * are required.</p>
            <div className="sg-form">
              <div><span>1</span><b>About you</b><small>First name*, Last name*, Date of birth*, Gender*, Aadhaar number (optional, 12 digits — staff only see the last 4).</small></div>
              <div><span>2</span><b>Contact &amp; parents</b><small>Your mobile*, other mobile, E-mail* (your receipts and certificate are sent here), full address*, father’s name*, mother’s name*, parent / guardian mobile*.</small></div>
              <div><span>3</span><b>Education</b><small>You are* (student, working…), qualification*, school / college / company*.</small></div>
              <div><span>4</span><b>Check &amp; send</b><small>Read everything; “Edit” fixes a part. Then press <b>Send my details</b>.</small></div>
            </div>
            <ul className="sg-list">
              <li><Check size={15} />Check your <b>e-mail</b> letter by letter — your login is sent to it.</li>
              <li><Check size={15} />Your course and fees are added by the institute, not in this form. No photo or document is uploaded here (that comes in step 4).</li>
              <li><Check size={15} />After sending you see <b>“Details sent”</b>: the office adds your course and fees and calls you on your mobile.</li>
              <li><Check size={15} />The link works for <b>7 days</b> and closes once you send it. You can open it again until then.</li>
            </ul>
          </section>

          {/* ---- step 2 ---- */}
          <section id="step-2" className="sg-sec">
            <div className="sg-stephead"><span className="sg-n">2</span><div><em>Step 2</em><h2>Check your e-mail for your login</h2></div></div>
            <p>Your login is made when you pay your <b>first fee</b> (or when the office presses “Portal login”). An e-mail comes to the address you gave, with the subject <b>“techcadd — your login”</b>:</p>
            <div className="sg-mail" aria-hidden="true">
              <div className="sg-mail-top"><Mail size={16} /><b>techcadd — your login</b><small>to you</small></div>
              <div className="sg-mail-body">
                <h3>Your techcadd login is ready</h3>
                <dl>
                  <dt>Branch</dt><dd>Your branch</dd>
                  <dt>Your role</dt><dd>Student</dd>
                  <dt>Sign-in page</dt><dd className="u">…/login</dd>
                  <dt>Username</dt><dd>your e-mail</dd>
                  <dt>One-time password</dt><dd className="pw">aB3x-Q9…</dd>
                </dl>
                <span className="sg-mail-btn">Sign in</span>
              </div>
            </div>
            <ul className="sg-list">
              <li><Check size={15} />Not in your Inbox? Look in <b>Spam</b>, <b>Promotions</b> and <b>Updates</b>, and search for “techcadd”. If it is in Spam, mark it “Not spam” so the next ones arrive.</li>
              <li><Check size={15} />The <b>one-time password</b> works only until you choose your own. Keep this e-mail private.</li>
              <li><Check size={15} />No e-mail after your first payment? Ask your branch office to check your e-mail and send it again.</li>
            </ul>
          </section>

          {/* ---- step 3 ---- */}
          <section id="step-3" className="sg-sec">
            <div className="sg-stephead"><span className="sg-n">3</span><div><em>Step 3</em><h2>Sign in with the one-time password</h2></div></div>
            <ol className="sg-ol">
              <li>Press <b>Sign in</b> in the e-mail, or open this site and press <b>Sign In</b> (top right).</li>
              <li><b>Email</b>: your e-mail (the Username in the e-mail). <b>Password</b>: the one-time password — copy it exactly (capital and small letters differ; no spaces). The eye button shows what you typed.</li>
              <li>Press <b>Sign In</b>. The screen <b>“Set a new password”</b> opens.</li>
              <li>Type the one-time password again in <b>Current password</b>, then your own password in <b>New password</b> and <b>Repeat new password</b>, and press <b>Change password</b>.</li>
              <li>Your panel opens. From now on sign in with your e-mail and <b>your own</b> password.</li>
            </ol>
            <div className="sg-rules">
              <b><KeyRound size={16} /> A good password</b>
              <ul>
                <li>At least <b>10 characters</b>, with a <b>letter</b> and a <b>number</b></li>
                <li>Not the same as the one-time password</li>
                <li>Does not contain your e-mail name</li>
                <li>Something only you know — not your name, mobile or date of birth</li>
              </ul>
            </div>
          </section>

          {/* ---- 2-step code ---- */}
          <section id="code" className="sg-sec sg-soft">
            <h2>If a code is asked at sign-in</h2>
            <p>Some accounts have an extra check. If after your password you see <b>“Check Your E-mail”</b>, open the e-mail <b>“techcadd — your verification code is …”</b>, type the <b>6-digit code</b> and press <b>Verify &amp; Sign In</b>.</p>
            <ul className="sg-list">
              <li><Check size={15} />The code works for <b>10 minutes</b>, and only once. “Send the code again” mails a new one (up to 5 in 15 minutes).</li>
              <li><Check size={15} />Too many wrong codes stop sign-in for a while; go “Back to Sign In” and start again later.</li>
            </ul>
          </section>

          {/* ---- step 4 ---- */}
          <section id="step-4" className="sg-sec">
            <div className="sg-stephead"><span className="sg-n">4</span><div><em>Step 4</em><h2>Upload your details</h2></div></div>
            <p>The first time you open your panel a box <b>“Complete your profile”</b> asks for what is missing. You can press “Later”, but it comes back until it is done. You can also do it any time under <b>Documents → My profile &amp; documents</b>.</p>
            <div className="sg-cards3">
              <div><Camera size={20} /><b>Your photo</b><small>“Add my photo”: take it with the camera (face the camera, good light, plain background) or upload a JPG, PNG or WebP. It is printed on your ID card. “Change my photo” replaces it.</small></div>
              <div><IdCard size={20} /><b>Aadhaar number (required)</b><small>Type the 12-digit number on your card, then “Save number”. It is saved once; to change it later ask the office.</small></div>
              <div><FileText size={20} /><b>Aadhaar card copy</b><small>“Upload my Aadhaar card”: a photo, scan or PDF of your card where the details can be read (JPG, PNG, WebP or PDF, up to 5 MB). It is kept as a document; the office checks it.</small></div>
            </div>
          </section>

          {/* ---- install ---- */}
          <section id="app" className="sg-sec sg-soft">
            <h2>Install the app on your phone</h2>
            <p>The panel can sit on your home screen like an app — no app store needed. It opens straight to your panel.</p>
            <div className="sg-cards3">
              <div><Smartphone size={20} /><b>Android</b><small>Open the panel in Chrome. Press <b>Install</b> on the “Install the techcadd app” bar, or Chrome menu ⋮ → <b>Install app</b> / <b>Add to Home screen</b>.</small></div>
              <div><Smartphone size={20} /><b>iPhone / iPad</b><small>Open the panel in <b>Safari</b>, tap <b>Share</b> (the square with an arrow) → <b>Add to Home Screen</b> → Add.</small></div>
              <div><Home size={20} /><b>Computer</b><small>In Chrome or Edge, press the install icon at the right of the address bar, or Account → The techcadd app → <b>Install the app</b>.</small></div>
            </div>
          </section>

          {/* ---- the panel ---- */}
          <section id="panel" className="sg-sec">
            <h2>Your panel, tab by tab</h2>
            <p>On a <b>computer</b> the tabs are in the menu on the left. On a <b>phone</b> the bar at the bottom has <b>Home, Course, Fees, Attendance</b> and <b>More</b> (More opens every other tab and Sign out). Each tab has its own address (<code>/?tab=fees</code>…), so you can bookmark one. If you have more than one course, a switcher at the top changes the course shown.</p>
            <div className="sg-tabs">
              {TABS.map((t) => (
                <article key={t.name} className="sg-tab">
                  <header><span className="lp-ico lp-ico-sm"><t.icon size={18} /></span><div><h3>{t.name}</h3><small>{t.sub}</small></div></header>
                  <ul>{t.items.map((x) => <li key={x}>{x}</li>)}</ul>
                </article>
              ))}
            </div>
          </section>

          {/* ---- attendance ---- */}
          <section id="attendance" className="sg-sec sg-soft">
            <h2>How attendance is counted</h2>
            <ul className="sg-list">
              <li><Check size={15} />Over your <b>whole course</b>: from your joining date to the course end date (or today while the course runs) — not month by month.</li>
              <li><Check size={15} /><b>Class days</b> are the days your batch meets (its weekdays), any day a class of your batch was held, and any day you were marked. Each day counts once.</li>
              <li><Check size={15} /><b>% = days present ÷ class days.</b> A class day not marked counts as not present.</li>
              <li><Check size={15} />If you moved from another branch, the days from there are included.</li>
              <li><Check size={15} />Your certificate needs a minimum attendance (usually <b>80%</b>); the Attendance tab shows whether you are on track.</li>
            </ul>
          </section>

          {/* ---- certificate ---- */}
          <section id="certificate" className="sg-sec">
            <h2>Getting your certificate</h2>
            <ol className="sg-ol">
              <li>Finish what is needed: fees paid, attendance at the minimum, your capstone project approved (Grades), the syllabus complete and the course over.</li>
              <li>Open <b>Documents → Course certificate</b>. If something is missing it is listed there; otherwise press <b>Request certificate</b>.</li>
              <li>The office checks and issues it. The Certificate tile on Home shows Requested → Issued, and the certificate is e-mailed to you.</li>
              <li>Press <b>View</b> to open or download it. Its QR code (and <Link href="/verify">Verify a certificate</Link>) lets any employer check it is genuine.</li>
            </ol>
          </section>

          {/* ---- links ---- */}
          <section id="links" className="sg-sec">
            <h2>Every link you will use</h2>
            <p>All on this same website. “…” is filled in for you (your link, receipt or certificate).</p>
            <div className="sg-table" role="table" aria-label="Student links">
              <div className="sg-tr sg-th" role="row"><span role="columnheader">Link</span><span role="columnheader">What it is</span><span role="columnheader">Sign-in</span></div>
              {LINKS.map((l) => (
                <div className="sg-tr" role="row" key={l.path}>
                  <span role="cell"><Link2 size={13} /><code>{l.path}</code></span>
                  <span role="cell">{l.what}</span>
                  <span role="cell"><em className={l.signIn === 'Yes' ? 'y' : 'n'}>{l.signIn === 'Yes' ? 'Needed' : 'Not needed'}</em></span>
                </div>
              ))}
            </div>
          </section>

          {/* ---- trouble ---- */}
          <section id="trouble" className="sg-sec">
            <h2>Problems &amp; answers</h2>
            <div className="lp-acc">
              {TROUBLE.map((t) => (
                <details key={t.q}><summary><span>{t.q}</span></summary><p>{t.a}</p></details>
              ))}
            </div>
          </section>

          {/* ---- safety ---- */}
          <section id="safety" className="sg-sec sg-soft">
            <h2>Keep your account safe</h2>
            <ul className="sg-list">
              <li><AlertTriangle size={15} />Never share your password or a code — not even with friends or someone calling “from the office”.</li>
              <li><Check size={15} />On a shared or college computer, press <b>Sign out</b> (Account tab, or More on a phone) when you finish.</li>
              <li><Check size={15} />Change your password any time under <b>Account → Change password</b>. Changing it signs you out everywhere else.</li>
              <li><Check size={15} />Only you see your fees, attendance and documents; your branch staff see them to help you.</li>
            </ul>
          </section>

          <div className="lp-cta sg-cta">
            <div><h2>Ready?</h2><p>Sign in with the e-mail from your registration. Stuck at any step? Your branch office can help, or ask on the Help desk once you are in.</p></div>
            <div className="lp-cta-btns">
              <Link href="/login" className="lp-btn lp-btn-lime">Sign In <ArrowRight size={16} /></Link>
              <Link href="/login/forgot" className="lp-btn lp-btn-ghost"><KeyRound size={16} /> Forgot password</Link>
            </div>
          </div>
        </main>
      </div>

      <footer className="lp-foot">
        <div className="lp-wrap lp-foot-in">
          <div className="lp-foot-brand">
            <Image src="/tce.webp" alt="techcadd" width={940} height={270} />
            <p>Your Skill &amp; Technology Partner. The institute ERP of every techcadd branch.</p>
          </div>
          <div><h4>Sign in</h4><Link href="/login">Staff &amp; students</Link><Link href="/login/forgot">Forgot password</Link></div>
          <div><h4>Check</h4><Link href="/verify">Verify a certificate</Link><a href="#trouble">Problems &amp; answers</a></div>
          <div><h4>Explore</h4><Link href="/">Home</Link><a href="#panel">Your panel</a><a href="#links">All links</a></div>
        </div>
        <div className="lp-wrap lp-copy">© {year} techcadd Computer Education. All rights reserved. · Created by <a href="https://www.linkedin.com/in/aamit-kumar-sharma/" target="_blank" rel="noopener noreferrer">Amit</a> <BadgeCheck size={12} /></div>
      </footer>
    </div>
  )
}

const CSS = `
html { scroll-behavior: smooth; }
.sg-hero { padding: clamp(40px, 6vw, 72px) 0 clamp(36px, 5vw, 56px); color: #fff;
  background: radial-gradient(50% 70% at 85% 10%, #4a4af455 0%, transparent 70%), linear-gradient(160deg, #0a0f4d 0%, #10186a 55%, #1b2490 100%); }
.sg-hero h1 { margin: 18px 0 14px; font-size: clamp(32px, 4.6vw, 52px); line-height: 1.06; font-weight: 800; letter-spacing: -.03em; }
.sg-hero h1 span { color: var(--lime); }
.sg-hero > div > p { margin: 0; max-width: 720px; color: #c9cdf2; font-size: 16.5px; }
.sg-steps { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 12px; margin: 30px 0 0; padding: 0; list-style: none; }
.sg-steps a { display: grid; gap: 6px; height: 100%; padding: 14px; border-radius: 14px; background: #ffffff12; border: 1px solid #ffffff24; color: #fff; text-decoration: none; transition: background .15s, transform .15s; }
.sg-steps a:hover { background: #ffffff22; transform: translateY(-2px); }
.sg-steps svg { color: var(--lime); } .sg-steps b { font-size: 14px; line-height: 1.3; } .sg-steps small { color: #b8bdea; font-size: 12px; line-height: 1.4; }
.sg-n { width: 28px; height: 28px; display: grid; place-items: center; border-radius: 50%; background: var(--lime); color: var(--navy); font-weight: 800; font-size: 13px; flex: none; }

.sg-layout { display: grid; grid-template-columns: 240px minmax(0, 1fr); gap: 40px; padding-top: 40px; padding-bottom: 64px; }
.sg-toc { position: sticky; top: 88px; align-self: start; display: grid; gap: 14px; }
.sg-toc details { border: 1px solid var(--line); border-radius: 14px; background: #fff; }
.sg-toc summary { padding: 12px 14px; font-size: 12px; font-weight: 800; letter-spacing: .1em; text-transform: uppercase; color: var(--navy); cursor: pointer; }
.sg-toc nav { display: grid; padding: 0 8px 10px; }
.sg-toc nav a { padding: 7px 8px; border-radius: 8px; color: var(--text); font-size: 13.5px; font-weight: 600; text-decoration: none; }
.sg-toc nav a:hover { background: var(--soft); color: var(--navy); }
.sg-toc-btn { width: 100%; }

.sg-main { min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 18px; overflow-wrap: break-word; }
.sg-sec { scroll-margin-top: 84px; padding: clamp(20px, 3vw, 30px); border: 1px solid var(--line); border-radius: 20px; background: #fff; }
.sg-sec.sg-soft { background: var(--soft); }
.sg-sec h2 { font-size: clamp(22px, 2.6vw, 28px); font-weight: 800; color: var(--navy); margin-bottom: 10px; }
.sg-sec > p { margin: 0 0 14px; color: var(--text); }
.sg-sec code { padding: 1px 6px; border-radius: 6px; background: #eef0ff; color: var(--navy); font-size: 13px; overflow-wrap: anywhere; }
.sg-stephead { display: flex; align-items: center; gap: 14px; margin-bottom: 12px; }
.sg-stephead .sg-n { width: 42px; height: 42px; font-size: 17px; background: linear-gradient(135deg, var(--navy), var(--indigo)); color: #fff; }
.sg-stephead em { font-style: normal; color: var(--indigo); font-size: 12px; font-weight: 800; letter-spacing: .14em; text-transform: uppercase; }
.sg-stephead h2 { margin: 0; }
.sg-list { margin: 0; padding: 0; list-style: none; display: grid; gap: 9px; color: var(--text); font-size: 14.5px; }
.sg-list li { position: relative; padding-left: 24px; min-width: 0; } .sg-list svg { position: absolute; left: 0; top: 4px; color: #16a34a; }
.sg-list svg.lucide-triangle-alert, .sg-list svg.lucide-alert-triangle { color: #d97706; }
.sg-ol { margin: 0; padding-left: 22px; display: grid; gap: 9px; color: var(--text); font-size: 14.5px; }
.sg-ol li::marker { color: var(--indigo); font-weight: 800; }
.sg-note { display: flex; gap: 8px; align-items: flex-start; margin: 16px 0 0 !important; padding: 12px 14px; border-radius: 12px; background: #fff7e6; color: #7a4b00 !important; font-size: 13.5px; }
.sg-note svg { flex: none; margin-top: 2px; }
.sg-cards3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.sg-cards3 > div { display: grid; align-content: start; gap: 6px; padding: 16px; border: 1px solid var(--line); border-radius: 14px; background: #fff; }
.sg-cards3 svg { color: var(--indigo); } .sg-cards3 b { color: var(--navy); } .sg-cards3 small { color: var(--text); font-size: 13.5px; line-height: 1.55; }
.sg-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin-bottom: 16px; }
.sg-form > div { display: grid; grid-template-columns: auto 1fr; column-gap: 10px; row-gap: 4px; padding: 14px; border-radius: 14px; background: var(--soft); }
.sg-form span { grid-row: span 2; width: 26px; height: 26px; display: grid; place-items: center; border-radius: 8px; background: #fff; color: var(--indigo); font-weight: 800; font-size: 13px; }
.sg-form b { color: var(--navy); } .sg-form small { color: var(--text); font-size: 13px; line-height: 1.5; }
.sg-mail { max-width: 460px; margin: 4px 0 16px; border: 1px solid var(--line); border-radius: 16px; overflow: hidden; box-shadow: 0 24px 50px -30px #10186a66; }
.sg-mail-top { display: flex; align-items: center; gap: 8px; padding: 11px 14px; background: var(--soft); border-bottom: 1px solid var(--line); color: var(--navy); font-size: 13.5px; }
.sg-mail-top small { margin-left: auto; color: var(--muted); }
.sg-mail-body { padding: 16px; }
.sg-mail-body h3 { font-size: 17px; color: var(--navy); margin-bottom: 10px; }
.sg-mail-body dl { display: grid; grid-template-columns: auto 1fr; gap: 6px 14px; margin: 0 0 14px; font-size: 13.5px; }
.sg-mail-body dt { color: var(--muted); } .sg-mail-body dd { margin: 0; color: var(--ink); font-weight: 600; }
.sg-mail-body .u { color: var(--indigo); } .sg-mail-body .pw { font-family: ui-monospace, Consolas, monospace; background: #fffbe6; padding: 0 6px; border-radius: 6px; justify-self: start; }
.sg-mail-btn { display: inline-block; padding: 9px 18px; border-radius: 10px; background: var(--navy); color: #fff; font-weight: 700; font-size: 13.5px; }
.sg-rules { margin-top: 16px; padding: 14px 16px; border-radius: 14px; background: #eef0ff; }
.sg-rules > b { display: flex; align-items: center; gap: 8px; color: var(--navy); }
.sg-rules ul { margin: 8px 0 0; padding-left: 20px; display: grid; gap: 4px; color: var(--text); font-size: 14px; }
.sg-tabs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.sg-tab { padding: 16px; border: 1px solid var(--line); border-radius: 16px; background: #fff; }
.sg-tab header { display: flex; gap: 12px; align-items: center; margin-bottom: 10px; }
.sg-tab h3 { font-size: 16.5px; font-weight: 800; color: var(--navy); } .sg-tab header small { color: var(--muted); font-size: 12.5px; }
.sg-tab ul { margin: 0; padding-left: 18px; display: grid; gap: 6px; color: var(--text); font-size: 13.5px; line-height: 1.55; }
.sg-table { border: 1px solid var(--line); border-radius: 14px; overflow: hidden; }
.sg-tr { display: grid; grid-template-columns: minmax(150px, 1.1fr) 2.4fr 110px; gap: 12px; align-items: start; padding: 11px 14px; border-top: 1px solid var(--line); font-size: 13.5px; color: var(--text); }
.sg-tr:first-child { border-top: 0; }
.sg-th { background: var(--soft); color: var(--navy); font-size: 12px; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; }
.sg-tr > span:first-child { display: flex; gap: 6px; align-items: flex-start; min-width: 0; } .sg-tr > span:first-child svg { flex: none; margin-top: 4px; color: var(--indigo); }
.sg-tr em { font-style: normal; display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 11.5px; font-weight: 800; white-space: nowrap; }
.sg-tr em.y { background: #eef0ff; color: var(--indigo); } .sg-tr em.n { background: #e8fbf3; color: #047857; }
.sg-cta { margin-top: 10px; }
.lp-copy svg { vertical-align: -2px; }

@media (max-width: 1000px) {
  .sg-steps { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .sg-layout { grid-template-columns: minmax(0, 1fr); gap: 18px; padding-top: 24px; }
  .sg-toc { position: static; }
  .sg-toc details:not([open]) + .sg-toc-btn { display: none; }
  .sg-toc nav { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 760px) {
  .sg-cards3, .sg-form, .sg-tabs { grid-template-columns: minmax(0, 1fr); }
  .sg-tr { grid-template-columns: minmax(0, 1fr); gap: 4px; } .sg-th { display: none; }
  .sg-toc-btn { display: none; }
}
@media (max-width: 520px) {
  .sg-steps { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .sg-toc nav { grid-template-columns: 1fr; }
  .sg-sec { border-radius: 16px; }
}
@media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } .sg-steps a { transition: none; } }
`
