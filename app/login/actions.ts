'use server'
import { cookies, headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { cookieOptions, SESSION_COOKIE, signSession } from '@/lib/auth/session'
import { login } from '@/modules/auth/login'

const schema = z.object({ email: z.string().email(), password: z.string().min(1) })

export async function loginAction(_: { error?: string } | undefined, form: FormData) {
  const parsed = schema.safeParse({ email: form.get('email'), password: form.get('password') })
  if (!parsed.success) return { error: 'Enter a valid email and password' }
  const ip = (await headers()).get('x-forwarded-for')?.split(',')[0]?.trim()
  const res = await login(parsed.data.email, parsed.data.password, ip)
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
