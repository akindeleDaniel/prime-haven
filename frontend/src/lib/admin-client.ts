import { resourceVersionFromResponse } from "./resource-version";

export type AgentAccount = {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: "AGENT";
  accountStatus: "ACTIVE" | "DEACTIVATED";
  passwordActivatedAt: string | null;
  biography: string | null;
  photoUrl: string | null;
  createdAt: string;
  updatedAt: string;
  etag: string;
  invitation: {
    status: "NONE" | "PENDING" | "EXPIRED" | "ACCEPTED";
    expiresAt: string | null;
  };
  privateDrafts?: { count: number; etag: string };
};

export type Pagination = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

export type Delivery = "PENDING" | "SENT" | "FAILED";

export class AdminRequestError extends Error {
  constructor(message: string, public status = 0, public fields: {
    path: string;
    message: string;
  }[] = []) { super(message); }
}

export function deliveryMessage(delivery: Delivery): string {
  if (delivery === "SENT")
    return "Invitation accepted by the email provider. Inbox delivery is not confirmed; the activation link is valid for 48 hours.";
  if (delivery === "PENDING")
    return "The invitation is ready, but sending has not been confirmed. Check delivery before asking the agent to look for it.";
  return "The agent account was saved, but the invitation email did not go through. Check the email setup, then send a new invitation.";
}

export function agentQuery(input: Record<string, string | string[] | undefined>): string {
  const query = new URLSearchParams({ page: "1", pageSize: "20", sort: "created_desc" });
  if (typeof input.page === "string" && /^[1-9]\d{0,5}$/.test(input.page))
    query.set("page", input.page);
  if (input.accountStatus === "ACTIVE" || input.accountStatus === "DEACTIVATED")
    query.set("accountStatus", input.accountStatus);
  if (input.activated === "true" || input.activated === "false")
    query.set("activated", input.activated);
  if (input.sort === "name_asc")
    query.set("sort", input.sort);
  return query.toString();
}

export async function adminRequest<T>(path: string, options?: {
  method: "POST" | "PATCH" | "DELETE";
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
    const code = payload?.error?.code;
    const message = response.status === 412 ? "This account changed since you opened it. Reload the latest details before trying again."
      : response.status === 401 ? "Your session has expired. Please sign in again."
        : response.status === 403 ? "You do not have permission to perform this action."
          : code === "PROPERTIES_REQUIRE_REASSIGNMENT" ? "Reassign every property, including archived properties, before normal deactivation. Open each property and use Actions → Reassign agent."
            : code === "EMAIL_IN_USE" ? "An account already uses this email address."
              : response.status >= 500 ? "The administration service is unavailable. Please try again shortly."
                : payload?.error?.message ?? "The request could not be completed.";
    throw new AdminRequestError(message, response.status, payload?.error?.fields ?? []);
  }
  if (options?.method === "DELETE") {
    if (response.status !== 204)
      throw new AdminRequestError("Deletion was not confirmed. Reload before trying again.");
    return { payload: undefined as T, etag: null };
  }
  if (!payload || typeof payload !== "object" || !("data" in payload))
    throw new AdminRequestError("The service returned an invalid response.");
  return { payload: payload as T, etag: resourceVersionFromResponse(response, payload.data) };
}

export function requestMessage(error: unknown): string {
  return error instanceof AdminRequestError ? error.message : "The connection was interrupted. Reload to check the current state before repeating an action.";
}
