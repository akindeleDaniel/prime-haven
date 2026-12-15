import { resourceVersionFromResponse } from "./resource-version";

export type InquiryStatus = "NEW" | "CONTACTED" | "VIEWING_SCHEDULED" | "CLOSED";

export type InquiryType = "GENERAL" | "VIEWING_REQUEST";

export type Inquiry = {
  id: string;
  propertyId: string | null;
  propertySnapshot: {
    title: string | null;
    slug: string | null;
    reference: string;
  } | null;
  name: string | null;
  phone: string | null;
  email: string | null;
  message: string | null;
  inquiryType: InquiryType;
  preferredViewingDate: string | null;
  preferredViewingTimeSlot: string | null;
  consentAcceptedAt: string;
  status: InquiryStatus;
  anonymizedAt: string | null;
  createdAt: string;
  updatedAt: string;
  etag: string;
};

export type Note = {
  id: string;
  body: string | null;
  createdAt: string;
  author: {
    id: string;
    name: string;
  };
};

export type Notification = {
  id: string;
  recipientKind: string;
  status: string;
  startedAt: string | null;
  sentAt: string | null;
  lastErrorCode: string | null;
  updatedAt: string;
};

export type InquiryPage = {
  data: Inquiry[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
};

export const inquiryStatuses: Record<InquiryStatus, string> = { NEW: "New", CONTACTED: "Contacted", VIEWING_SCHEDULED: "Viewing scheduled", CLOSED: "Closed" };

export function inquiryActions(status: InquiryStatus): {
  status: InquiryStatus;
  label: string;
  viewingAgreed?: true;
}[] {
  if (status === "CLOSED")
    return [{ status: "CONTACTED", label: "Reopen as Contacted" }];
  return [...(status === "NEW" ? [{ status: "CONTACTED" as const, label: "Mark Contacted" }] : []),
  ...(["NEW", "CONTACTED"].includes(status) ? [{ status: "VIEWING_SCHEDULED" as const, label: "Mark Viewing Scheduled", viewingAgreed: true as const }] : []),
  { status: "CLOSED", label: "Close inquiry" }];
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function inquiryQuery(input: Record<string, string | string[] | undefined>, admin: boolean) {
  const query = new URLSearchParams({ page: "1", pageSize: "20", sort: "created_desc" });
  if (typeof input.page === "string" && /^[1-9]\d{0,5}$/.test(input.page))
    query.set("page", input.page);
  if (typeof input.status === "string" && Object.hasOwn(inquiryStatuses, input.status))
    query.set("status", input.status);
  if (typeof input.propertyId === "string" && uuid.test(input.propertyId))
    query.set("propertyId", input.propertyId);
  if (admin && typeof input.agentId === "string" && uuid.test(input.agentId))
    query.set("agentId", input.agentId);
  if (admin && (input.inquiryType === "GENERAL" || input.inquiryType === "VIEWING_REQUEST"))
    query.set("inquiryType", input.inquiryType);
  return query.toString();
}

export function inquiryDetailHref(role: "agent" | "admin", id: string, query = "") {
  return `/${role}/inquiries/${id}${query ? `?${query}` : ""}`;
}

export class InquiryRequestError extends Error {
  constructor(message: string, public status: number, public fields: {
    path: string;
    message: string;
  }[] = []) { super(message); }
}

export async function inquiryRequest<T>(path: string, options?: {
  method: "POST" | "PATCH";
  body: object;
  etag?: string;
}, signal?: AbortSignal): Promise<{
  payload: T;
  etag: string | null;
}> {
  const response = await fetch(path, {
    method: options?.method ?? "GET", credentials: "same-origin", cache: "no-store", signal,
    ...(options ? { headers: { "Content-Type": "application/json", "X-Prime-Haven-CSRF": "1", ...(options.etag ? { "X-Resource-Version": options.etag } : {}) }, body: JSON.stringify(options.body) } : {})
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && typeof window !== "undefined")
      window.location.replace("/staff/sign-in?reason=session");
    throw new InquiryRequestError(typeof payload?.error?.message === "string" ? payload.error.message : "The inquiry service is unavailable. Please try again.", response.status, payload?.error?.fields ?? []);
  }
  if (!payload || !("data" in payload))
    throw new InquiryRequestError("The inquiry service returned an invalid response.", 502);
  return { payload: payload as T, etag: resourceVersionFromResponse(response, payload.data) };
}

export const inquiryError = (error: unknown) => error instanceof InquiryRequestError ? error.message : "The connection was interrupted. Refresh before repeating the action.";
