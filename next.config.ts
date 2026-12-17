import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  // Self-contained server for the production Docker image (see Dockerfile).
  output: "standalone",
  // Read at runtime by src/infrastructure/security/common-passwords.ts.
  outputFileTracingIncludes: { "/*": ["./data/common-passwords/*"] },
  cacheComponents: true,
  partialPrefetching: true,
  // Enables forbidden(), which gives /forbidden its 403 status.
  experimental: {
    authInterrupts: true,
    // Import uploads: the 2 MB file limit (docs/SECURITY.md §5) plus room for the form's own bytes. The use case enforces 2 MB.
    serverActions: { bodySizeLimit: 2 * 1024 * 1024 + 64 * 1024 },
  },
  // Pages reached from emailed one-time links: never leak the URL, never index.
  async headers() {
    const tokenPageHeaders = [
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "X-Robots-Tag", value: "noindex, nofollow" },
      { key: "Cache-Control", value: "no-store" },
    ];
    return [
      { source: "/verify-email/:path*", headers: tokenPageHeaders },
      { source: "/verify-email", headers: tokenPageHeaders },
      { source: "/accept-invitation/:path*", headers: tokenPageHeaders },
      { source: "/accept-invitation", headers: tokenPageHeaders },
      { source: "/reset-password/:path*", headers: tokenPageHeaders },
      { source: "/reset-password", headers: tokenPageHeaders },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
