/** @type {import('next').NextConfig} */
const nextConfig = {
  // The pipeline code in src/ is shared with the app (plain TypeScript, no Node-only imports in what the app uses).
  poweredByHeader: false,
}
export default nextConfig
