import { test } from "node:test";
import assert from "node:assert/strict";
import { assignPrimeHavenFolderManager, confirmTargetKey, inspectPrimeHavenFolderAccess } from "../scripts/lib/prime-haven-folder-access.js";

const cloud = "test-cloud";
const target = { key: "123456789012345", secret: "target-secret" };
const admin = { key: "987654321098765", secret: "admin-secret" };
const rootId = "aabbcc001122";

function provider(options: { missingChild?: boolean; wrongCloud?: boolean; assigned?: boolean; inherited?: boolean;
  denied?: "target" | "admin" | "folders" | "roles" } = {}) {
  const calls: { path: string; method: string; body?: unknown }[] = [];
  let assigned = options.assigned ?? false;
  const request: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const path = url.pathname + url.search;
    const method = init?.method ?? "GET";
    assert.equal(url.origin, "https://api.cloudinary.com");
    assert.equal(url.pathname.startsWith(`/v1_1/${cloud}/`), true);
    assert.equal(init?.redirect, "error");
    assert.equal(init?.cache, "no-store");
    const authorized = Buffer.from(new Headers(init?.headers).get("Authorization")!.slice(6), "base64").toString();
    assert.equal(authorized, path.includes("/config?") && calls.length === 0
      ? `${target.key}:${target.secret}` : `${admin.key}:${admin.secret}`);
    const body = init?.body ? JSON.parse(String(init.body)) as unknown : undefined;
    calls.push({ path, method, body });
    if (options.denied === "target" && path.endsWith("/config?settings=true") && calls.length === 1 ||
      options.denied === "admin" && path.endsWith("/config?settings=true") && calls.length === 2 ||
      options.denied === "folders" && path.includes("/folders?") ||
      options.denied === "roles" && path.includes("/folder_operations/invite/"))
      return Response.json({ error: { message: "sensitive provider detail" } }, { status: 403 });
    if (path.endsWith("/config?settings=true"))
      return Response.json({ cloud_name: options.wrongCloud ? "other-cloud" : cloud, settings: { folder_mode: "dynamic" } });
    if (path.includes("/folders?")) return Response.json({ folders: [{ path: "storehatch", external_id: "store001" },
      { path: "prime-haven", external_id: rootId }], next_cursor: null });
    if (path.includes("/folders/prime-haven?")) return Response.json({ folders: options.missingChild ? [] :
      [{ path: "prime-haven/properties", external_id: "aabbcc334455" },
        { path: "prime-haven/profiles", external_id: "aabbcc667788" }], next_cursor: null });
    if (path.includes(`/folder_operations/invite/${rootId}`)) {
      if (method === "POST") {
        assert.deepEqual(body, { principal: { id: target.key, type: "apiKey" }, operation: "add",
          roles: ["cld::role::folder::manager"] });
        assert.equal(new Headers(init?.headers).get("Content-Type"), "application/json");
        assigned = true;
        return Response.json({ success: true });
      }
      return Response.json({ shared_with: assigned ? [{ type: "apiKey", id: target.key,
        roles: [{ id: "cld::role::folder::manager", inherited: options.inherited ?? false }] }] : [] });
    }
    throw new Error("Unexpected Cloudinary setup request.");
  };
  return { request, calls };
}

test("folder setup verifies exact cloud, target key and folder before a scoped role assignment", async () => {
  const mock = provider();
  const inspection = await inspectPrimeHavenFolderAccess({ cloud, target, admin, request: mock.request });
  assert.deepEqual(inspection, { folderId: rootId, alreadyAssigned: false });
  assert.equal(mock.calls.some(call => call.method === "POST"), false);
  assert.equal(await assignPrimeHavenFolderManager({ cloud, target, admin, folderId: inspection.folderId, request: mock.request }), "assigned");
  assert.equal(mock.calls.filter(call => call.method === "POST").length, 1);
  assert.equal(mock.calls.find(call => call.method === "POST")?.path, `/v1_1/${cloud}/folder_operations/invite/${rootId}`);
});

test("folder setup refuses a missing Prime Haven subfolder, wrong cloud or shared admin key", async () => {
  for (const options of [{ missingChild: true }, { wrongCloud: true }]) {
    const mock = provider(options);
    await assert.rejects(inspectPrimeHavenFolderAccess({ cloud, target, admin, request: mock.request }));
    assert.equal(mock.calls.some(call => call.method === "POST"), false);
  }
  const mock = provider();
  await assert.rejects(inspectPrimeHavenFolderAccess({ cloud, target, admin: target, request: mock.request }));
  assert.equal(mock.calls.length, 0);
  await assert.rejects(assignPrimeHavenFolderManager({ cloud, target, admin, folderId: "store001", request: mock.request }));
  assert.equal(mock.calls.some(call => call.method === "POST"), false);
});

test("already assigned folder manager is idempotent and makes no POST", async () => {
  const mock = provider({ assigned: true });
  const inspection = await inspectPrimeHavenFolderAccess({ cloud, target, admin, request: mock.request });
  assert.equal(inspection.alreadyAssigned, true);
  assert.equal(await assignPrimeHavenFolderManager({ cloud, target, admin, folderId: inspection.folderId, request: mock.request }), "already-assigned");
  assert.equal(mock.calls.some(call => call.method === "POST"), false);
});

test("inherited manager access is not mistaken for an isolated direct assignment", async () => {
  const mock = provider({ assigned: true, inherited: true });
  await assert.rejects(inspectPrimeHavenFolderAccess({ cloud, target, admin, request: mock.request }));
  assert.equal(mock.calls.some(call => call.method === "POST"), false);
});

test("key comparison and preflight rejection diagnostics identify the step without provider details", async () => {
  assert.doesNotThrow(() => confirmTargetKey(` ${target.key} `, target.key));
  assert.throws(() => confirmTargetKey(admin.key, target.key), /does not match the Prime Haven application API key/);
  for (const [denied, expected] of [
    ["target", "Checking Prime Haven API key: Cloudinary returned HTTP 403."],
    ["admin", "Checking administrative API key: Cloudinary returned HTTP 403."],
    ["folders", "Listing root folders: Cloudinary returned HTTP 403."],
    ["roles", "Reading folder roles: Cloudinary returned HTTP 403."],
  ] as const) {
    const mock = provider({ denied });
    await assert.rejects(inspectPrimeHavenFolderAccess({ cloud, target, admin, request: mock.request }),
      (error: unknown) => error instanceof Error && error.message === expected);
    assert.equal(mock.calls.some(call => call.method === "POST"), false);
  }
});
