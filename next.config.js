/** @type {import('next').NextConfig} */
const nextConfig = {
  // Use one copy of the Google SDKs for the federated client and Firebase
  // Admin data types such as Timestamp and FieldValue.
  serverExternalPackages: ['@google-cloud/firestore', 'google-auth-library'],
  // Do not put AWS keys or SES secrets here — they would be exposed to the client bundle.
  // Server code (API routes, server actions) reads `process.env` from the host (e.g. Vercel) at runtime.
  env: {
    NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME: process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME,
    NEXT_PUBLIC_CLOUDINARY_API_KEY: process.env.NEXT_PUBLIC_CLOUDINARY_API_KEY,
    NEXT_PUBLIC_CLOUDINARY_API_SECRET: process.env.NEXT_PUBLIC_CLOUDINARY_API_SECRET,
  },
  images: {
    domains: ['res.cloudinary.com', 'app.siouxfallschurchofchrist.org'],
    unoptimized: true,
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
  experimental: {
    optimizeCss: true,
    scrollRestoration: true,
  },
  compiler: {
    removeConsole: process.env.NODE_ENV === 'production',
  }
};

module.exports = nextConfig;
