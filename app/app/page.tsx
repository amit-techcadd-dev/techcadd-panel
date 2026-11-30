import type { Metadata } from 'next'
import { GetTheApp } from '@/components/get-the-app'

export const metadata: Metadata = { title: 'Get the app | techcadd', description: 'Install the techcadd app on your phone, tablet or computer from the browser: staff panel and student portal.' }

/**
 * Get the app (public, /app): the techcadd panel installed from the browser on any device - staff and students sign in
 * to the same app. Android / computers: Install (Chrome, Edge make a real installed app of it); iPhone / iPad: Add to
 * Home Screen. No APK: every update of the site is in the app at once.
 */
export default function Page() {
  return <GetTheApp />
}
