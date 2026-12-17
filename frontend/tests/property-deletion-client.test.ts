import { test } from "node:test";
import assert from "node:assert/strict";
import { agentRequest, AgentRequestError } from "../src/lib/agent-client";

test("staff deletion sends its resource version without a body and accepts confirmed 204", async () => {
  const originalFetch = globalThis.fetch;
  const calls: { path: string; options: RequestInit }[] = [];
  globalThis.fetch = async (input, options) => {
    calls.push({ path: String(input), options: options ?? {} });
    return new Response(null, { status: 204 });
  };
  try {
    await agentRequest("/api/v1/agent/properties/property-1", { method: "DELETE", etag: '"v1"' });
    assert.equal(calls.length, 1);
    for (const call of calls) {
      assert.equal(call.options.method, "DELETE");
      assert.equal(call.options.body, undefined);
      assert.equal(new Headers(call.options.headers).get("X-Prime-Haven-CSRF"), "1");
    }
    assert.equal(new Headers(calls[0].options.headers).get("X-Resource-Version"), '"v1"');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("failed and stale deletions remain failures", async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => Response.json({ error: { message: "Resource changed." } }, { status: 412 });
    await assert.rejects(
      agentRequest("/api/v1/agent/properties/property-1", { method: "DELETE", etag: '"old"' }),
      (error: unknown) => error instanceof AgentRequestError && error.status === 412,
    );
    globalThis.fetch = async () => Response.json({ error: { message: "Dependent records prevent deletion." } }, { status: 409 });
    await assert.rejects(
      agentRequest("/api/v1/agent/properties/property-2", { method: "DELETE", etag: '"v1"' }),
      (error: unknown) => error instanceof AgentRequestError && error.status === 409,
    );
    globalThis.fetch = async () => Response.json({ data: { id: "property-2" } });
    await assert.rejects(
      agentRequest("/api/v1/agent/properties/property-2", { method: "DELETE", etag: '"v1"' }),
      (error: unknown) => error instanceof AgentRequestError && /not confirmed/.test(error.message),
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
