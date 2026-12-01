import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'Vendor invoice review',
  description: 'Review vendor invoices: ready to pay, held with reasons, and rejected.',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="font-sans text-base">{children}</body>
    </html>
  )
}
