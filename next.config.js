/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    serverComponentsExternalPackages: [
      "@ethereumjs/trie",
      "@ethereumjs/tx",
      "@ethereumjs/util",
      "@ethereumjs/rlp",
      "@ethereumjs/common",
      "@subsquid/portal-client",
      "@subsquid/http-client",
      "@subsquid/util-internal",
      "@subsquid/util-internal-validation",
      "@subsquid/logger",
      "p-limit",
    ],
    instrumentationHook: true,
  },
  webpack: (config, { nextRuntime }) => {
    if (nextRuntime === "edge") {
      // instrumentation.ts is bundled for both runtimes. The SQD stream only
      // ever runs in Node; stub these builtins so the edge bundle compiles.
      config.resolve.fallback = {
        ...config.resolve.fallback,
        http: false,
        https: false,
        net: false,
        tls: false,
        fs: false,
        path: false,
        zlib: false,
        stream: false,
        url: false,
        "node:http": false,
        "node:https": false,
        "node:net": false,
        "node:tls": false,
        "node:stream": false,
        "node:url": false,
      };
    }
    return config;
  },
};

module.exports = nextConfig;
