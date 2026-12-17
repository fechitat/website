// @ts-check
import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import cloudflare from '@astrojs/cloudflare';
import sitemap from '@astrojs/sitemap';

// https://astro.build/config
export default defineConfig({
  site: 'https://fechitat-website.pages.dev',
  output: 'server',
  adapter: cloudflare({
    prerenderEnvironment: 'node',
    imageService: 'passthrough',
  }),
  prefetch: {
    prefetchAll: true,
    defaultStrategy: 'viewport',
  },
  image: {
    // Patrones remotos permitidos para <Image> de astro:assets
    remotePatterns: [
      { protocol: 'https', hostname: 'images.unsplash.com' },
      // Imágenes servidas por el CDN de Sanity
      { protocol: 'https', hostname: 'cdn.sanity.io' },
    ],
  },
  vite: {
    plugins: [tailwindcss()],
  },
  integrations: [
    sitemap({
      customSitemaps: ['https://fechitat-website.pages.dev/blog-sitemap.xml'],
      filter: (page) =>
        ![
          '/federacion/documentos', '/recursos/formacion', '/recursos/herramientas',
          '/recursos/formacion/tuls', '/recursos/formacion/material-estudio', '/estudio', '/examen', '/tools',
        ].includes(new URL(page).pathname.replace(/\/$/, '')) &&
        !page.includes('/admin/') &&
        !page.includes('/blog/pagina/') &&
        !page.includes('/material-de-estudio/') &&
        !page.includes('/material/programa-examen/'),
    }),
  ],
});
