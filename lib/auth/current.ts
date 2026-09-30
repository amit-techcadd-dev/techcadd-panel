import 'server-only'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import type { Actor } from '../db/withTenant'
import { readSession, SESSION_COOKIE, type Session } from './session'

export async function getSession(): Promise<Session | null> {
  return readSession((await cookies()).get(SESSION_COOKIE)?.value)
}

export async function requireSession(): Promise<Session> {
  const s = await getSession()
  if (!s) redirect('/login')
  return s
}

export const toActor = (s: Session): Actor => ({ userId: s.userId, role: s.role, branchId: s.branchId })
