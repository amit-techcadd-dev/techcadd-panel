// Session = signed JWT in an httpOnly cookie. Edge-safe (jose only) so proxy.ts can verify it.
import { jwtVerify, SignJWT } from 'jose'
import type { Role } from '../db/schema'

export const SESSION_COOKIE = 'tc_session'
const MAX_AGE_SECONDS = 60 * 60 * 12

export type Session = {
  userId: string
  name: string
  email: string
  roles: Role[]
  role: Role // primary (highest-privilege) role, used for RLS context
  branchId: string | null
  branchName: string | null
  personId?: string | null // students only
  pwv?: number // password version (ms of password_changed_at) this session was issued under
}

// The primary role only decides the database context: super_admin (all branches), student (portal), else staff.
// What a person may DO comes from the union of all their roles' permissions (see getActor).
const ROLE_PRIORITY: Role[] = ['super_admin', 'student', 'branch_manager', 'academic_manager', 'accountant', 'counselor', 'telecaller', 'trainer', 'helpdesk', 'support', 'front_desk']
export const primaryRole = (roles: Role[]): Role => ROLE_PRIORITY.find((r) => roles.includes(r)) ?? [...roles].sort()[0]

const key = () => {
  const s = process.env.AUTH_SECRET
  if (!s || s.startsWith('changeme')) throw new Error('AUTH_SECRET is not set to a real secret')
  return new TextEncoder().encode(s)
}

export const cookieOptions = {
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: process.env.NODE_ENV === 'production',
  path: '/',
  maxAge: MAX_AGE_SECONDS,
}

export async function signSession(s: Session): Promise<string> {
  return new SignJWT({ ...s })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE_SECONDS}s`)
    .sign(key())
}

export async function readSession(token: string | undefined): Promise<Session | null> {
  if (!token) return null
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ['HS256'] })
    return payload as unknown as Session
  } catch {
    return null
  }
}
