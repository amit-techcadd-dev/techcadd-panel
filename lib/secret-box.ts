// Encrypts passwords and tokens saved from the panel, and personal numbers kept on people (Aadhaar): AES-256-GCM,
// one key per purpose, each derived from AUTH_SECRET. Changing AUTH_SECRET makes them unreadable: saved settings
// secrets then have to be entered again, and Aadhaar numbers are lost - so AUTH_SECRET is never changed on a live server.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto'
import { serverSecret } from './auth/secret'

export type BoxPurpose = 'settings-secrets' | 'personal-ids'

const key = (purpose: BoxPurpose) => createHash('sha256').update(`${serverSecret('AUTH_SECRET')}:${purpose}`).digest()

export function seal(value: unknown, purpose: BoxPurpose = 'settings-secrets'): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key(purpose), iv)
  const data = Buffer.concat([c.update(JSON.stringify(value), 'utf8'), c.final()])
  return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), data.toString('base64url')].join('.')
}

export function unseal<T>(box: string | null | undefined, purpose: BoxPurpose = 'settings-secrets'): T | null {
  if (!box) return null
  try {
    const [v, iv, tag, data] = box.split('.')
    if (v !== 'v1') return null
    const d = createDecipheriv('aes-256-gcm', key(purpose), Buffer.from(iv, 'base64url'))
    d.setAuthTag(Buffer.from(tag, 'base64url'))
    return JSON.parse(Buffer.concat([d.update(Buffer.from(data, 'base64url')), d.final()]).toString('utf8')) as T
  } catch {
    return null
  }
}
