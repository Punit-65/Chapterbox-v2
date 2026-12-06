import type { NextConfig } from 'next';

// A static site (the files in out/): every page runs in the browser and talks to Supabase directly, so Cloudflare Pages
// can serve it as plain files. The one thing that needs a server, reading YouTube with your API key, is a Cloudflare
// Pages Function (functions/api/youtube.ts).
const config: NextConfig = {
  output: 'export',
  reactStrictMode: true,
  images: { unoptimized: true },
};
export default config;
