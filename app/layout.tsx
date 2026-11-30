import type { Metadata, Viewport } from 'next'
import { Plus_Jakarta_Sans } from 'next/font/google'
import './globals.css'
import { connection } from 'next/server'
import { cookies } from 'next/headers'
import { asLang, asTheme, LANG_COOKIE, THEME_COOKIE } from '@/lib/display'
import { SelectPopups } from '@/components/select-popup'

const sans = Plus_Jakarta_Sans({ subsets: ['latin'], variable: '--font-sans', display: 'swap' })

export const metadata: Metadata = {
  title: 'techcadd | Institute ERP',
  description: 'A modern institute ERP and student management dashboard.',
  generator: 'v0.app',
  icons: {
    icon: [
      {
        url: '/icon-light-32x32.png',
        media: '(prefers-color-scheme: light)',
      },
      {
        url: '/icon-dark-32x32.png',
        media: '(prefers-color-scheme: dark)',
      },
      {
        url: '/icon.svg',
        type: 'image/svg+xml',
      },
    ],
    apple: '/app-icon-180.png',
  },
  // installed as an app (app/manifest.ts): the name and look on an iPhone's home screen
  appleWebApp: { capable: true, title: 'techcadd', statusBarStyle: 'default' },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // the installed app runs edge to edge (notches and the home bar: env(safe-area-inset-*) in globals.css)
  viewportFit: 'cover',
  colorScheme: 'light dark',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: 'white' },
    { media: '(prefers-color-scheme: dark)', color: 'black' },
  ],
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  // every page is rendered per request, so Next.js can put this request's CSP nonce (proxy.ts) on its scripts
  await connection()
  // the person's theme, drawn by the server so a dark page never flashes white ("same as computer" is settled in the browser)
  const jar = await cookies()
  const theme = asTheme(jar.get(THEME_COOKIE)?.value)
  return (
    <html lang={asLang(jar.get(LANG_COOKIE)?.value)} className={`${sans.variable}${theme === 'dark' ? ' dark-ui' : ''}`} data-theme={theme}>
      <body className="antialiased">
        {children}
        <SelectPopups />
      </body>
    </html>
  )
}
