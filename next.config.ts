import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD } from "next/constants";
import path from "node:path";

const projectRoot = path.resolve(__dirname);

const nextConfig: NextConfig = {
  // Emit a self-contained server in .next/standalone: just the app plus the
  // modules it actually imports, no node_modules tree. deploy/Dockerfile
  // copies that and nothing else, which is what keeps the runtime image small
  // and free of build tooling. Removing this breaks the Docker build.
  output: 'standalone',

  // Pin the workspace root for BOTH bundlers. A stray package-lock.json in a
  // parent directory otherwise makes Next infer the wrong root, which changes
  // file tracing and config discovery — including where PostCSS/Tailwind is
  // resolved from. `turbopack.root` covers `next build`; `outputFileTracingRoot`
  // covers the webpack path used by `next dev --webpack`.
  turbopack: {
    root: projectRoot,
  },
  outputFileTracingRoot: projectRoot,

  // Loaded by Node at run time rather than bundled. exceljs reaches unzipper,
  // whose S3 reader requires the optional '@aws-sdk/client-s3' inside a
  // function BROC never calls; the bundler resolves every require it can see
  // and fails the build on that one. Server-only: no client code imports it.
  serverExternalPackages: ['exceljs'],

  // Baseline response headers for every route. The Content-Security-Policy
  // below carries only `frame-ancestors`: a script-src policy strict enough to
  // matter needs nonces threaded through Next's inline scripts, and a loose one
  // is theatre. Add a full CSP at your reverse proxy if your security team
  // requires it (SECURITY.md).
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          // Nothing in BROC is meant to be framed. Stops clickjacking of the
          // approve/delete buttons and of the public survey page.
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          // Survey URLs carry their access token in the path; never send it
          // to a third-party site in a Referer header.
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          // HTTPS only, for two years. Vercel sends this itself; a self-hosted
          // deployment (deploy/Dockerfile) did not. Browsers ignore it over
          // plain http, so local development is unaffected. No
          // includeSubDomains: other services on the same domain are not ours
          // to commit.
          { key: 'Strict-Transport-Security', value: 'max-age=63072000' },
        ],
      },
    ];
  },
};

// The Supabase URL and anon key are baked into the browser bundle when the app
// is built, and pages that sign people in are pre-rendered then. Without them
// the build fails deep inside a pre-render with a message about @supabase/ssr;
// say what is missing instead, before any work is done.
export default function config(phase: string): NextConfig {
  if (phase === PHASE_PRODUCTION_BUILD) {
    const missing = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY'].filter((k) => !process.env[k]);
    if (missing.length > 0) {
      throw new Error(
        `Building BROC needs ${missing.join(' and ')}: they are built into the browser bundle. ` +
        'Put them in .env.local (README, "Configure environment"), set them in your host\'s ' +
        'environment variables, or pass them as --build-arg to docker build (docs/DEPLOY.md).',
      );
    }
  }
  return nextConfig;
}
