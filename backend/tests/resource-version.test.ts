import { test } from "node:test";
import assert from "node:assert/strict";
import type { Request, Response } from "express";
import { precondition } from "../src/admin/common.js";
import { ApiError } from "../src/http/errors.js";
import { resourceVersionFromRequest, setResourceVersion } from "../src/http/resource-version.js";

const current = `"${"a".repeat(64)}"`;

function request(headers: Record<string, string>): Request {
  const values = new Headers(headers);
  return { get: (name: string) => values.get(name) ?? undefined } as Request;
}

test("application version preserves exact optimistic concurrency checks", () => {
  assert.doesNotThrow(() => precondition(current, resourceVersionFromRequest(request({ "X-Resource-Version": current }))));

  for (const stale of [`W/${current}`, `"${"b".repeat(64)}"`]) {
    assert.throws(
      () => precondition(current, resourceVersionFromRequest(request({ "X-Resource-Version": stale }))),
      (error: unknown) => error instanceof ApiError && error.status === 412 && error.code === "STALE_RESOURCE"
    );
  }

  assert.doesNotThrow(() => precondition(current, resourceVersionFromRequest(request({ "If-Match": current }))));
  assert.throws(
    () => precondition(current, resourceVersionFromRequest(request({ "If-Match": `W/${current}` }))),
    (error: unknown) => error instanceof ApiError && error.status === 412
  );
  assert.throws(
    () => precondition(current, resourceVersionFromRequest(request({}))),
    (error: unknown) => error instanceof ApiError && error.status === 428
  );
  assert.throws(
    () => resourceVersionFromRequest(request({ "X-Resource-Version": current, "If-Match": `W/${current}` })),
    (error: unknown) => error instanceof ApiError && error.status === 400
  );
});

test("resource responses expose an application token beside HTTP ETag", () => {
  const headers = new Headers();
  setResourceVersion({ setHeader: (name: string, value: string) => headers.set(name, value) } as Response, current);
  assert.equal(headers.get("X-Resource-Version"), current);
  assert.equal(headers.get("ETag"), current);
});
