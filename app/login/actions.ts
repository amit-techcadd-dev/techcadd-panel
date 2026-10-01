'use server'
import { cookies, headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { after } from 'next/server'
import { z } from 'zod'
import { appOrigin } from '@/lib/app-url'
import { cookieOptions, SESSION_COOKIE, signSession } from '@/lib/auth/session'
import { login } from '@/modules/auth/login'
import { resetPasswordByLink, resetRequestAllowed, sendResetLink } from '@/modules/auth/reset'

const schema = z.object({ email: z.string().email(), password: z.string().min(1) })

const clientIp = async () => (await headers()).get('x-forwarded-for')?.split(',')[0]?.trim()

export async function loginAction(_: { error?: string } | undefined, form: FormData) {
  const parsed = schema.safeParse({ email: form.get('email'), password: form.get('password') })
  if (!parsed.success) return { error: 'Enter a valid email and password' }
  const res = await login(parsed.data.email, parsed.data.password, await clientIp())
  if (!res.ok) return { error: res.error }
  const jar = await cookies()
  jar.set(SESSION_COOKIE, await signSession(res.session), cookieOptions)
  redirect('/')
}

export async function logoutAction() {
  const jar = await cookies()
  jar.delete(SESSION_COOKIE)
  redirect('/login')
}

export type ForgotState = { sent?: boolean; email?: string; error?: string } | undefined

export async function forgotPasswordAction(_: ForgotState, form: FormData): Promise<ForgotState> {
  const parsed = z.string().trim().toLowerCase().email().safeParse(form.get('email'))
  if (!parsed.success) return { error: 'Enter a valid email' }
  const email = parsed.data
  const ip = await clientIp()
  if (!(await resetRequestAllowed(email, ip))) return { error: 'Too many requests. Try again in 15 minutes.' }
  const origin = await appOrigin()
  // Sent after the response, so the answer takes the same time whether or not the account exists.
  after(() => sendResetLink(email, origin, ip))
  return { sent: true, email }
}

export type ResetState = { done?: boolean; error?: string } | undefined

export async function resetPasswordAction(_: ResetState, form: FormData): Promise<ResetState> {
  const next = String(form.get('next') ?? '')
  if (next !== String(form.get('confirm') ?? '')) return { error: 'The two passwords do not match' }
  const res = await resetPasswordByLink(String(form.get('token') ?? ''), next, await clientIp())
  return res.ok ? { done: true } : { error: res.error }
}
