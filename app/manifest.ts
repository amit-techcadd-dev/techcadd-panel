import type { MetadataRoute } from 'next'

// The web app manifest: lets a student (or staff) install the panel on their phone or computer like an app. Served at
// /manifest.webmanifest without a sign-in (proxy.ts); the icons are made from public/tce-logo.png.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'techcadd',
    short_name: 'techcadd',
    description: 'Your techcadd panel: course, fees and receipts, classes, attendance, documents and certificate.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#ffffff',
    theme_color: '#10186a',
    icons: [
      { src: '/app-icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/app-icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/app-icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
