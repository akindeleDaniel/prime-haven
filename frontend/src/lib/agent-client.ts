import type { Amenity, Pagination } from "./agent-properties";
import { resourceVersionFromResponse } from "./resource-version";

export class AgentRequestError extends Error {
  constructor(message: string, public status = 0, public fields: {
    path: string;
    message: string;
  }[] = [], public code?: string, public requestId?: string) { super(message); }
}

export async function agentRequest<T>(path: string, options?: {
  method: "POST" | "PATCH" | "PUT" | "DELETE";
  body?: object;
  etag?: string;
}, signal?: AbortSignal): Promise<{
  payload: T;
  etag: string | null;
}> {
  const response = await fetch(path, {
    method: options?.method ?? "GET", cache: "no-store", credentials: "same-origin", signal,
    ...(options ? { headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), "X-Prime-Haven-CSRF": "1", ...(options.etag ? { "X-Resource-Version": options.etag } : {}) }, ...(options.body ? { body: JSON.stringify(options.body) } : {}) } : {}),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && typeof window !== "undefined")
      window.location.replace("/staff/sign-in?reason=session");
    const message = response.status === 412 || response.status === 428 ? "This listing may have changed. Load the latest version before saving again. Your unsaved entries are still shown."
      : response.status === 401 ? "Your session has expired. Please sign in again."
        : response.status === 403 ? "You do not have permission to perform this action."
          : response.status === 404 ? "This property is unavailable or is no longer assigned to you."
            : response.status === 409 ? typeof payload?.error?.message === "string" ? payload.error.message : "This listing's status changed. Load the latest version before trying again."
              : response.status >= 500 ? "The property service is unavailable. Please try again shortly."
                : payload?.error?.message ?? "The request could not be completed.";
    throw new AgentRequestError(message, response.status, payload?.error?.fields ?? [], typeof payload?.error?.code === "string" ? payload.error.code : undefined, typeof payload?.error?.requestId === "string" ? payload.error.requestId : undefined);
  }
  if (options?.method === "DELETE") {
    if (response.status !== 204)
      throw new AgentRequestError("Deletion was not confirmed. Reload before trying again.");
    return { payload: undefined as T, etag: null };
  }
  if (!payload || typeof payload !== "object" || !("data" in payload))
    throw new AgentRequestError("The service returned an invalid response. Reload before repeating the action.");
  return { payload: payload as T, etag: resourceVersionFromResponse(response, payload.data) };
}

export function agentError(error: unknown) {
  return error instanceof AgentRequestError ? error.message : "The connection was interrupted. Check the latest inventory before repeating a create or duplicate action.";
}

export async function loadAmenities(signal: AbortSignal): Promise<Amenity[]> {
  const amenities: Amenity[] = [];
  for (let page = 1; ; page++) {
    const { payload } = await agentRequest<{
      data: Amenity[];
      pagination: Pagination;
    }>(`/api/v1/public/amenities?page=${page}&pageSize=50`, undefined, signal);
    amenities.push(...payload.data.filter(item => item.isActive));
    if (page >= payload.pagination.totalPages)
      return amenities;
  }
}
