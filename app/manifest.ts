import type { MetadataRoute } from 'next'

// The web app manifest: lets staff and students install the panel on their phone, tablet or computer like an app (Get
// the app, /app; on Android the browser makes a real installed app of it, and the APK - ops/android - is built from it).
// Served at /manifest.webmanifest without a sign-in (proxy.ts); the icons are made from public/tce-logo.png.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'techcadd',
    short_name: 'techcadd',
    description: 'The techcadd app: the staff panel (attendance, tasks, leads, classes, reports) and the student portal (course, fees, classes, certificate).',
    start_url: '/?source=app',
    scope: '/',
    display: 'standalone',
    display_override: ['standalone', 'minimal-ui'],
    // phones in portrait, tablets and computers either way (the staff panel's tables read better wide)
    orientation: 'any',
    categories: ['education', 'business', 'productivity'],
    lang: 'en-IN',
    // a long press on the app icon: straight to these
    shortcuts: [
      { name: 'Dashboard', url: '/dashboard', icons: [{ src: '/app-icon-192.png', sizes: '192x192' }] },
      { name: 'My HR: attendance', short_name: 'My HR', url: '/my-hr', icons: [{ src: '/app-icon-192.png', sizes: '192x192' }] },
      { name: 'Tasks', url: '/tasks', icons: [{ src: '/app-icon-192.png', sizes: '192x192' }] },
    ],
    background_color: '#ffffff',
    theme_color: '#10186a',
    icons: [
      { src: '/app-icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/app-icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/app-icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
