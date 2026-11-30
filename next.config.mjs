/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Schriften + Logo fürs Teilen-Bild (per fs gelesen) in die Serverless-Funktion packen.
  outputFileTracingIncludes: {
    '/api/report-image': ['./public/fonts/*.woff', './public/brand/rs-horizontal.svg'],
  },
  async headers() {
    return [
      {
        // Service worker must be served from the root scope and never cached.
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Service-Worker-Allowed', value: '/' },
        ],
      },
    ];
  },
};

export default nextConfig;
