import { existsSync, statSync } from 'node:fs'
import path from 'node:path'
import type { Metadata } from 'next'
import { GetTheApp } from '@/components/get-the-app'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Get the app | techcadd', description: 'Install the techcadd app on your phone, tablet or computer: staff panel and student portal.' }

/**
 * Get the app (public, /app): the techcadd panel as an app on any device - staff and students sign in to the same app.
 * Android: Install (the browser makes a real app of it) or Download APK when an APK is on the server (public/downloads/
 * techcadd.apk, or ANDROID_APK_URL); iPhone / iPad: Add to Home Screen; computers: Install from Chrome / Edge.
 */
export default function Page() {
  const file = path.join(process.cwd(), 'public', 'downloads', 'techcadd.apk')
  const url = process.env.ANDROID_APK_URL?.trim() || (existsSync(file) ? '/downloads/techcadd.apk' : null)
  const size = !process.env.ANDROID_APK_URL && url ? statSync(file).size : null
  return <GetTheApp apk={url ? { url, size, version: process.env.ANDROID_APK_VERSION?.trim() || null } : null} />
}
