import type { Pagination } from "./admin-client";
import type { PrivateProperty } from "./agent-properties";

export const adminStatuses = {
  DRAFT: "Draft", PENDING_REVIEW: "Pending review", PUBLISHED: "Published",
  UNDER_OFFER: "Under offer", CLOSED: "Closed", ARCHIVED: "Archived",
} as const;

export type AdminProperty = Omit<PrivateProperty, "status"> & {
  status: keyof typeof adminStatuses;
  ownerId: string;
  createdAt: string;
  submittedAt: string | null;
  publishedAt: string | null;
  archivedAt: string | null;
  featured: boolean;
  verified: boolean;
};

export type AdminPropertyList = {
  data: AdminProperty[];
  pagination: Pagination;
};

export function adminPropertyQuery(input: Record<string, string | string[] | undefined>, reviewQueue = false): string {
  const query = new URLSearchParams({ page: "1", pageSize: "20" });
  if (typeof input.page === "string" && /^[1-9]\d{0,6}$/.test(input.page) && Number(input.page) <= 1_000_000)
    query.set("page", input.page);
  if (reviewQueue) {
    query.set("status", "PENDING_REVIEW");
    query.set("sort", "submitted_asc");
    return query.toString();
  }
  if (typeof input.status === "string" && Object.hasOwn(adminStatuses, input.status))
    query.set("status", input.status);
  if (typeof input.ownerId === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.ownerId))
    query.set("ownerId", input.ownerId);
  if (input.verified === "true" || input.verified === "false")
    query.set("verified", input.verified);
  if (input.featured === "true" || input.featured === "false")
    query.set("featured", input.featured);
  query.set("sort", input.sort === "submitted_asc" ? "submitted_asc" : "updated_desc");
  return query.toString();
}

export function propertyDate(value: string | null | undefined): string {
  return value ? new Date(value).toLocaleDateString("en-NG", { timeZone: "Africa/Lagos", day: "numeric", month: "short", year: "numeric" }) : "—";
}
