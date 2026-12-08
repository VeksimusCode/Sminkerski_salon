import type { MetadataRoute } from 'next';
export default function sitemap(): MetadataRoute.Sitemap {
  if (!process.env.SITE_URL) return [];
  return ['/', '/zakazivanje'].map(path => ({ url: new URL(path, process.env.SITE_URL).href }));
}
