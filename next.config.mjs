/** @type {import('next').NextConfig} */
const nextConfig = {
  // The new system lives under /app; these give it the short addresses.
  async rewrites() {
    return [
      { source: '/', destination: '/app' },
      { source: '/login', destination: '/app/login' },
    ];
  },
  async redirects() {
    return [{ source: '/register', destination: '/login', permanent: false }];
  },
};

export default nextConfig;
