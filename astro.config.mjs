// @ts-check
import { defineConfig, envField } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import vercel from '@astrojs/vercel';
import sitemap from '@astrojs/sitemap';

// https://astro.build/config
export default defineConfig({
  site: 'https://fechitat-website.vercel.app',
  output: 'server',
  adapter: vercel({
    isr: {
      // Las páginas de Digital respetan la caducidad del cliente, no una copia de HTML en Vercel.
      exclude: ['/', '/no-disponible', '/blog-sitemap.xml', '/eventos-sitemap.xml',
        '/api/eventos-pasados.json', /^\/(?:blog|eventos|federacion|escuelas)(?:\/|$)/],
    },
  }),
  env: {
    schema: {
      CORE_API_ORIGIN: envField.string({ context: 'server', access: 'secret', optional: true }),
      CORE_WEBSITE_TOKEN: envField.string({ context: 'server', access: 'secret', optional: true }),
      CORE_WEBSITE_SCOPES: envField.string({ context: 'server', access: 'secret', optional: true }),
    },
  },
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
      customSitemaps: ['https://fechitat-website.vercel.app/blog-sitemap.xml', 'https://fechitat-website.vercel.app/eventos-sitemap.xml'],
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