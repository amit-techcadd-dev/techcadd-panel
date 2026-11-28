'use client'
import { useActionState, useState } from 'react'
import Link from 'next/link'
import { Eye, EyeOff } from 'lucide-react'
import { AuthShell } from '@/components/auth-shell'
import { loginAction } from './actions'

export default function LoginPage() {
  const [state, action, pending] = useActionState(loginAction, undefined)
  const [show, setShow] = useState(false)
  // kept in state: the form is cleared after each try, but the "Staff panel / Student portal" step needs them again
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  return (
    <AuthShell tagline="Sign in to continue to your account.">
      <form action={action} className="login-form">
        <h1>Welcome Back</h1>
        <p className="login-sub">Enter your email and password to access your account</p>
        <label>
          Email
          <input name="email" type="email" autoComplete="username" placeholder="Enter your email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          Password
          <span className="login-password">
            <input name="password" type={show ? 'text' : 'password'} autoComplete="current-password" placeholder="Enter your password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? 'Hide password' : 'Show password'}>
              {show ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </span>
        </label>
        <Link href="/login/forgot" className="login-forgot">Forgot Password?</Link>
        {state?.error && <p role="alert" className={state.choose ? 'login-college' : 'login-error'}>{state.error}</p>}
        {state?.choose ? (
          // a student hired as staff: the same e-mail and password open two logins - which one now?
          <div style={{ display: 'grid', gap: 8 }}>
            <button className="login-submit" name="as" value="staff" disabled={pending}>{pending ? 'Signing in…' : 'Staff panel'}</button>
            <button className="login-submit" name="as" value="student" disabled={pending} style={{ background: '#fff', color: '#2f2fb5', border: '1px solid #c7c9f5' }}>Student portal</button>
          </div>
        ) : <button className="login-submit" disabled={pending}>{pending ? 'Signing in…' : 'Sign In'}</button>}
      </form>
      <p className="login-college">New student? <Link href="/student-guide">Read the student guide</Link> — e-mail, one-time password, uploads and every screen.</p>
      <p className="login-college">From a college? <Link href="/campus/signup">Sign up for Campus Connect</Link></p>
    </AuthShell>
  )
}
