import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@stellar/stellar-sdk"],
  // Contract ids are read from disk at request time, so serverless builds must ship them.
  outputFileTracingIncludes: { "/**": ["./deployments/*.json"] },
  // /account asks for wallet signatures, so no other site may show our pages in a frame.
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "content-security-policy", value: "frame-ancestors 'none'" },
        { key: "x-frame-options", value: "DENY" },
        { key: "x-content-type-options", value: "nosniff" },
        { key: "referrer-policy", value: "strict-origin-when-cross-origin" },
      ],
    },
  ],
};

export default nextConfig;
