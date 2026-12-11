import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'standalone',
  allowedDevOrigins: [
    '*.run.app',
    '*.asia-east1.run.app',
    '*.us-central1.run.app',
    '*.us-west1.run.app',
    '*.europe-west1.run.app',
    '*.proxy.googlers.com',
    'localhost',
    '127.0.0.1',
  ],
  serverExternalPackages: ['pdfkit', '@resvg/resvg-js'],
  outputFileTracingIncludes: {
    '/api/v1/media/**': ['./assets/fonts/**/*', './node_modules/pdfkit/js/data/**/*'],
    '/api/v1/carousel/**': ['./assets/fonts/**/*', './node_modules/pdfkit/js/data/**/*'],
  },
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
