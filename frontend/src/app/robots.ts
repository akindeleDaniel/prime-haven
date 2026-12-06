import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const origin = new URL(process.env.SITE_URL ?? process.env.APP_ORIGIN ?? "http://localhost:3000").origin;
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/admin/", "/agent/", "/staff/", "/activate", "/favourites"] },
    sitemap: new URL("/sitemap.xml", origin).href,
  };
}
