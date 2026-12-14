export function resourceVersionFromResponse(response: Response, data: unknown): string | null {
  // HTTP ETag may describe the BFF representation rather than the backend resource.
  const header = response.headers.get("X-Resource-Version");
  if (header)
    return header;

  if (data && typeof data === "object" && "etag" in data && typeof data.etag === "string")
    return data.etag;

  return null;
}

export function forwardResourceVersionRequest(request: Request, headers: Headers): void {
  for (const name of ["X-Resource-Version", "If-Match"]) {
    const value = request.headers.get(name);
    if (value !== null)
      headers.set(name, value);
  }
}

export function forwardResourceVersionResponse(upstream: Response, response: Response): void {
  const version = upstream.headers.get("X-Resource-Version");
  if (version)
    response.headers.set("X-Resource-Version", version);
}
