import type { NextConfig } from "next";
import { buildIdentity } from "./scripts/lib/release-build.mjs";
const release = buildIdentity();

const nextConfig: NextConfig = {
  // Public build identifiers only. Never put credentials in next.config env.
  env: {
    CRM_BUILD_SHA: release.commit,
    CRM_SCHEMA_DIGEST: release.schemaDigest,
    CRM_SOURCE_DIGEST: process.env.CRM_SOURCE_DIGEST ?? release.sourceDigest,
  },
  // CSV files may be 2MB; allow room for the Server Action envelope too.
  // The Docker image (Dockerfile) builds with RELVISTA_STANDALONE=1: a self-contained Node server in .next/standalone.
  ...(process.env.RELVISTA_STANDALONE === "1" ? { output: "standalone" as const } : {}),
  experimental: { serverActions: { bodySizeLimit: "3mb" } },
  images: {
    /*
     * Served as-is, with no resizing step.
     *
     * On Workers the optimizer is Cloudflare Images, which is billed per
     * transformation. These are company logo SVGs and small PNG avatars out
     * of /public — resizing buys close to nothing and vector logos cannot be
     * resized meaningfully at all.
     *
     * `unoptimized` makes next/image emit a plain <img> at the original src,
     * so nothing ever reaches /_next/image and there is no binding to miss.
     * The two settings below are kept, unused, for whenever an optimizer is
     * worth turning on.
     */
    unoptimized: true,
    formats: ["image/avif", "image/webp"],
    qualities: [75, 90],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "api.builder.io",
      },
    ],
  },
  turbopack: {
    rules: {
      "*.svg": {
        loaders: [
          {
            loader: "@svgr/webpack",
            options: {
              icon: true,
            },
          },
        ],
        as: "*.js",
      },
    },
  },
};

export default nextConfig;

// Cloudflare bindings for `next dev`. Not in the Docker build, which never runs on Workers.
if (process.env.RELVISTA_STANDALONE !== "1") {
  import("@opennextjs/cloudflare").then((m) => m.initOpenNextCloudflareForDev());
}
