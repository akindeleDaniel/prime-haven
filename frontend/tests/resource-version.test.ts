import { test } from "node:test";
import assert from "node:assert/strict";
import { forwardResourceVersionRequest, forwardResourceVersionResponse, resourceVersionFromResponse } from "../src/lib/resource-version";
import { agentRequest } from "../src/lib/agent-client";
import { adminRequest } from "../src/lib/admin-client";
import { inquiryRequest } from "../src/lib/inquiries";

const version = `"${"a".repeat(64)}"`;

test("a transformed weak HTTP ETag does not replace the application version", () => {
  const upstream = new Response(JSON.stringify({ data: { etag: version } }), {
    headers: { ETag: version, "X-Resource-Version": version }
  });
  const browserResponse = new Response(null, { headers: { ETag: `W/${version}` } });
  forwardResourceVersionResponse(upstream, browserResponse);

  assert.equal(resourceVersionFromResponse(browserResponse, null), version);
  assert.equal(resourceVersionFromResponse(new Response(null, { headers: { ETag: `W/${version}` } }), { etag: version }), version);
  assert.equal(resourceVersionFromResponse(new Response(null, { headers: { ETag: `W/${version}` } }), null), null);
});

test("the BFF forwards only explicit application and direct-client preconditions", () => {
  const headers = new Headers();
  forwardResourceVersionRequest(new Request("https://example.test", { headers: { "X-Resource-Version": version } }), headers);
  assert.equal(headers.get("X-Resource-Version"), version);
  assert.equal(headers.get("If-Match"), null);
});

test("property, administration and inquiry clients send the application version", async () => {
  const originalFetch = globalThis.fetch;
  const sent: Headers[] = [];
  globalThis.fetch = async (_input, init) => {
    sent.push(new Headers(init?.headers));
    return new Response(JSON.stringify({ data: { etag: version } }), {
      headers: { "Content-Type": "application/json", ETag: `W/${version}`, "X-Resource-Version": version }
    });
  };

  try {
    const options = { method: "PATCH" as const, body: {}, etag: version };
    const results = await Promise.all([
      agentRequest("/property", options),
      adminRequest("/admin", options),
      inquiryRequest("/inquiry", options)
    ]);
    assert.deepEqual(results.map(result => result.etag), [version, version, version]);
    for (const headers of sent) {
      assert.equal(headers.get("X-Resource-Version"), version);
      assert.equal(headers.get("If-Match"), null);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});
