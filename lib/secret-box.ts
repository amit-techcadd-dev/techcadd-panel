// Encrypts passwords and tokens saved from the panel (AES-256-GCM, key derived from AUTH_SECRET).
// Changing AUTH_SECRET makes saved secrets unreadable: they then have to be entered again in Settings.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto'

const key = () => {
  const s = process.env.AUTH_SECRET
  if (!s) throw new Error('AUTH_SECRET is not set')
  return createHash('sha256').update(`${s}:settings-secrets`).digest()
}

export function seal(value: unknown): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key(), iv)
  const data = Buffer.concat([c.update(JSON.stringify(value), 'utf8'), c.final()])
  return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), data.toString('base64url')].join('.')
}

export function unseal<T>(box: string | null | undefined): T | null {
  if (!box) return null
  try {
    const [v, iv, tag, data] = box.split('.')
    if (v !== 'v1') return null
    const d = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'))
    d.setAuthTag(Buffer.from(tag, 'base64url'))
    return JSON.parse(Buffer.concat([d.update(Buffer.from(data, 'base64url')), d.final()]).toString('utf8')) as T
  } catch {
    return null
  }
}
