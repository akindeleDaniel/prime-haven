import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { fetchDiscovery } from "@/lib/server/discovery";

type Feed = {
  data: {
    slug: string;
    updatedAt: string;
  }[];
  pagination: {
    totalPages: number;
  };
};

const origin = () => new URL(process.env.SITE_URL ?? process.env.APP_ORIGIN ?? "http://localhost:3000").origin;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  const base = origin();
  const pages: MetadataRoute.Sitemap = ["/", "/properties", "/about", "/contact", "/privacy", "/terms"].map(path => ({ url: new URL(path, base).href }));
  const listings: MetadataRoute.Sitemap = [];
  try {
    for (let page = 1; page <= 1000; page++) {
      const response = await fetchDiscovery("sitemap", new URLSearchParams({ page: String(page), pageSize: "50" }));
      if (!response.ok)
        return pages;
      const feed = await response.json() as Feed;
      for (const item of feed.data) {
        const updated = new Date(item.updatedAt);
        listings.push({
          url: new URL(`/properties/${encodeURIComponent(item.slug)}`, base).href,
          ...(Number.isNaN(updated.getTime()) ? {} : { lastModified: updated })
        });
      }
      if (page >= feed.pagination.totalPages)
        return [...pages, ...listings];
    }
  } catch {
    return pages;
  }
  return pages;
}
