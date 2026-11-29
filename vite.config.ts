import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { existsSync, readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

/** Start downloading the default sector's data in parallel with the app code. */
function preloadData(): Plugin {
  let base = '/';
  return {
    name: 'insights-preload-data',
    configResolved(c) { base = c.base; },
    transformIndexHtml() {
      const reg = 'public/data/sectors.json';
      if (!existsSync(reg)) return [];
      const slug = JSON.parse(readFileSync(reg, 'utf8')).defaultSector as string;
      const files = ['sectors.json', ...['sector', 'companies', 'metrics', 'facts'].map((f) => `${slug}/${f}.json`)];
      const tags = files.map((f) => ({ tag: 'link', attrs: { rel: 'preload', as: 'fetch', crossorigin: 'anonymous', href: `${base}data/${f}` } as Record<string, string>, injectTo: 'head' as const }));
      // The default sector's hero photo is the largest thing on the landing page: fetch it early too.
      const sectorFile = `public/data/${slug}/sector.json`;
      const hero = existsSync(sectorFile) ? JSON.parse(readFileSync(sectorFile, 'utf8')).config?.heroImage?.src : null;
      if (hero) tags.push({ tag: 'link', attrs: { rel: 'preload', as: 'image', fetchpriority: 'high', href: `${base}${hero}-1376.webp`, imagesrcset: `${base}${hero}-800.webp 800w, ${base}${hero}-1376.webp 1376w`, imagesizes: '(min-width: 1024px) 64vw, 100vw' }, injectTo: 'head' as const });
      return tags;
    },
  };
}

/**
 * Link previews (WhatsApp, LinkedIn, Slack...). They need absolute URLs, so set SITE_URL
 * when the site moves (e.g. SITE_URL=https://insights.insightsec.com.pk npm run build).
 */
function linkPreview(): Plugin {
  let base = '/';
  return {
    name: 'insights-link-preview',
    configResolved(c) { base = c.base; },
    transformIndexHtml() {
      const site = (process.env.SITE_URL || 'https://genesis-x-insight.vercel.app').replace(/\/$/, '');
      const meta = (property: string, content: string) => ({ tag: 'meta', attrs: { property, content }, injectTo: 'head' as const });
      return [
        meta('og:type', 'website'),
        meta('og:site_name', 'Insight Securities'),
        meta('og:title', 'Sector insights | Insight Securities'),
        meta('og:description', 'Profits, margins and valuation for PSX-listed companies, from Insight Securities research.'),
        meta('og:url', `${site}${base}`),
        meta('og:image', `${site}${base}images/og-pharma.jpg`),
        meta('og:image:width', '1200'),
        meta('og:image:height', '630'),
        meta('og:image:alt', 'Insight Securities pharmaceutical sector insights'),
        { tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' }, injectTo: 'head' as const },
      ];
    },
  };
}

// Default build targets the subdomain (insights.insightsec.com.pk) at the root.
// `npm run build:path` builds for a sub-path of the main site (/insights/).
export default defineConfig(({ mode }) => ({
  base: mode === 'path' ? '/insights/' : '/',
  plugins: [react(), tailwindcss(), preloadData(), linkPreview()],
  server: {
    port: 5173,
    strictPort: false,
    // Only source files need watching; tool output folders can be locked on Windows.
    watch: { ignored: ['**/.playwright-mcp/**', '**/qa/**', '**/research/**', '**/data-src/**', '**/.impeccable/**', '**/dist/**'] },
  },
  preview: { port: 4173 },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks: {
          echarts: ['echarts/core', 'echarts/charts', 'echarts/components', 'echarts/renderers', 'echarts/features'],
          react: ['react', 'react-dom', 'react-router'],
        },
      },
    },
  },
}));
