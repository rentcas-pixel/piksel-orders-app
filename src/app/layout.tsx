import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { Inter } from 'next/font/google'
import { isPlaySandboxHost } from '@/lib/play-sandbox-paths'
import './globals.css'

const inter = Inter({ subsets: ['latin'] })

export async function generateMetadata(): Promise<Metadata> {
  const host = (await headers()).get('host') ?? ''
  const icon = isPlaySandboxHost(host) ? '/favicon-play.svg?v=20261111-kvadratas' : '/favicon.svg'
  return {
    title: 'Piksel Orders - Užsakymų valdymas',
    description: 'Modernus užsakymų valdymo sistema su PocketBase integracija',
    icons: {
      icon,
      shortcut: icon,
      apple: icon,
    },
    manifest: '/manifest.json',
  }
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="lt">
      <body className={`${inter.className} bg-gray-50 dark:bg-gray-900`}>
        <div className="min-h-screen">
          {children}
        </div>
      </body>
    </html>
  )
}
