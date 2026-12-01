/** @type {import('next').NextConfig} */
const nextConfig = {
  // The pipeline code in src/ is shared with the app (plain TypeScript, no Node-only imports in what the app uses).
  poweredByHeader: false,
  // Stops the page being shown inside another site's frame (a logged-in reviewer could be tricked into clicking Release).
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      ],
    }]
  },
}
export default nextConfig
