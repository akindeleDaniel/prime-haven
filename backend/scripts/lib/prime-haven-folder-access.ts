// One-time operator setup only. Administrative credentials are supplied by the caller,
// never read from the application's environment or persisted here.
import { timingSafeEqual } from "node:crypto";

export const PRIME_HAVEN_FOLDER = "prime-haven";

export const PROPERTY_FOLDER = "prime-haven/properties";

export const PROFILE_FOLDER = "prime-haven/profiles";

export const FOLDER_MANAGER_ROLE = "cld::role::folder::manager";

type Credentials = {
  key: string;
  secret: string;
};

type Request = typeof fetch;

type Folder = {
  path: string;
  external_id: string;
};

export class CloudinarySetupError extends Error {
  constructor(message: string) { super(message); }
}

export function confirmTargetKey(entered: string, configured: string) {
  const supplied = Buffer.from(entered.trim()), expected = Buffer.from(configured);
  if (!expected.length)
    throw new CloudinarySetupError("Prime Haven application API key is not loaded from backend/.env.");
  if (!supplied.length || supplied.length !== expected.length || !timingSafeEqual(supplied, expected))
    throw new CloudinarySetupError("The entered key does not match the Prime Haven application API key in backend/.env.");
}

function validCloud(cloud: string) {
  if (!/^[a-z0-9_-]+$/i.test(cloud))
    throw new CloudinarySetupError("Configured Cloudinary cloud name is missing or invalid.");
}

function validCredentials(value: Credentials, label: string) {
  if (!/^\d{6,32}$/.test(value.key) || !value.secret || /[\r\n]/.test(value.secret))
    throw new CloudinarySetupError(`${label} API key or secret is missing or invalid.`);
}

function base(cloud: string) {
  validCloud(cloud);
  return `https://api.cloudinary.com/v1_1/${cloud}`;
}

async function call(cloud: string, credentials: Credentials, path: string, request: Request, step: string, body?: object): Promise<unknown> {
  let response: Response;
  try {
    response = await request(base(cloud) + path, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: "Basic " + Buffer.from(`${credentials.key}:${credentials.secret}`).toString("base64"),
        ...(body ? { "Content-Type": "application/json" } : {})
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new CloudinarySetupError(`${step}: connection failed or timed out.`);
  }
  if (!response.ok)
    throw new CloudinarySetupError(`${step}: Cloudinary returned HTTP ${response.status}.`);
  try {
    return await response.json();
  } catch {
    throw new CloudinarySetupError(`${step}: Cloudinary returned an invalid response.`);
  }
}

function record(value: unknown, step: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new CloudinarySetupError(`${step}: Cloudinary returned an invalid response.`);
  return value as Record<string, unknown>;
}

async function folders(cloud: string, admin: Credentials, parent: string | null, request: Request): Promise<Folder[]> {
  const result: Folder[] = [];
  let cursor: string | undefined;
  const step = parent ? "Listing Prime Haven subfolders" : "Listing root folders";
  for (let page = 0; page < 5; page++) {
    const path = parent ? `/folders/${parent}` : "/folders";
    const query = new URLSearchParams({ max_results: "500", ...(cursor ? { next_cursor: cursor } : {}) });
    const data = record(await call(cloud, admin, `${path}?${query}`, request, step), step);
    if (!Array.isArray(data.folders))
      throw new CloudinarySetupError(`${step}: Cloudinary omitted the folder list.`);
    for (const item of data.folders) {
      const folder = record(item, step);
      if (typeof folder.path !== "string" || typeof folder.external_id !== "string" || !/^[a-z0-9_-]+$/i.test(folder.external_id))
        throw new CloudinarySetupError(`${step}: Cloudinary returned an invalid folder identity.`);
      result.push({ path: folder.path, external_id: folder.external_id });
    }
    if (data.next_cursor == null)
      return result;
    if (typeof data.next_cursor !== "string" || !data.next_cursor)
      throw new CloudinarySetupError(`${step}: Cloudinary returned an invalid folder cursor.`);
    cursor = data.next_cursor;
  }
  throw new CloudinarySetupError(`${step}: Cloudinary folder listing was incomplete.`);
}

async function hasManagerRole(cloud: string, admin: Credentials, folderId: string, targetKey: string, request: Request, step = "Reading folder roles") {
  if (!/^[a-z0-9_-]+$/i.test(folderId))
    throw new CloudinarySetupError(`${step}: invalid folder identity.`);
  const data = record(await call(cloud, admin, `/folder_operations/invite/${encodeURIComponent(folderId)}`, request, step), step);
  if (!Array.isArray(data.shared_with))
    throw new CloudinarySetupError(`${step}: Cloudinary omitted the role list.`);
  for (const item of data.shared_with) {
    const principal = record(item, step);
    if (principal.type !== "apiKey" || principal.id !== targetKey)
      continue;
    if (!Array.isArray(principal.roles))
      throw new CloudinarySetupError(`${step}: Cloudinary returned invalid roles.`);
    for (const value of principal.roles) {
      const role = record(value, step);
      if (role.id === FOLDER_MANAGER_ROLE) {
        if (role.inherited === true)
          throw new CloudinarySetupError("Prime Haven key has inherited folder manager access; review broader permissions manually.");
        return true;
      }
    }
  }
  return false;
}

export async function inspectPrimeHavenFolderAccess(input: {
  cloud: string;
  target: Credentials;
  admin: Credentials;
  request?: Request;
}) {
  const { cloud, target, admin, request = fetch } = input;
  validCloud(cloud);
  validCredentials(target, "Prime Haven application");
  validCredentials(admin, "Entered administrative");
  if (target.key === admin.key)
    throw new CloudinarySetupError("The administrative key must be separate from the Prime Haven application key.");
  for (const [credentials, step] of [[target, "Checking Prime Haven API key"], [admin, "Checking administrative API key"]] as const) {
    const config = record(await call(cloud, credentials, "/config?settings=true", request, step), step);
    if (config.cloud_name !== cloud)
      throw new CloudinarySetupError(`${step}: the authenticated cloud does not match backend/.env.`);
    if (record(config.settings, step).folder_mode !== "dynamic")
      throw new CloudinarySetupError(`${step}: this cloud is not in dynamic folder mode.`);
  }
  const root = (await folders(cloud, admin, null, request)).filter(folder => folder.path === PRIME_HAVEN_FOLDER);
  if (root.length !== 1)
    throw new CloudinarySetupError("Folder lookup: the prime-haven root folder was not found uniquely. Create or inspect it in this cloud.");
  const children = await folders(cloud, admin, PRIME_HAVEN_FOLDER, request);
  const properties = children.filter(folder => folder.path === PROPERTY_FOLDER);
  if (properties.length !== 1)
    throw new CloudinarySetupError("Folder lookup: prime-haven/properties was not found uniquely. Create or inspect it in this cloud.");
  const profiles = children.filter(folder => folder.path === PROFILE_FOLDER);
  if (profiles.length !== 1)
    throw new CloudinarySetupError("Folder lookup: prime-haven/profiles was not found uniquely. Create or inspect it in this cloud.");
  return {
    folderId: root[0].external_id,
    alreadyAssigned: await hasManagerRole(cloud, admin, root[0].external_id, target.key, request)
  };
}

export async function assignPrimeHavenFolderManager(input: {
  cloud: string;
  target: Credentials;
  admin: Credentials;
  folderId: string;
  request?: Request;
}) {
  const { cloud, target, admin, folderId, request = fetch } = input;
  validCloud(cloud);
  validCredentials(target, "Prime Haven application");
  validCredentials(admin, "Entered administrative");
  if (target.key === admin.key)
    throw new CloudinarySetupError("The administrative key must be separate from the Prime Haven application key.");
  const roots = (await folders(cloud, admin, null, request)).filter(folder => folder.path === PRIME_HAVEN_FOLDER && folder.external_id === folderId);
  if (roots.length !== 1)
    throw new CloudinarySetupError("Folder identity changed after confirmation; no role was assigned.");
  if (await hasManagerRole(cloud, admin, folderId, target.key, request))
    return "already-assigned";
  const step = "Assigning Prime Haven folder manager";
  const result = record(await call(cloud, admin, `/folder_operations/invite/${encodeURIComponent(folderId)}`, request, step, {
    principal: { id: target.key, type: "apiKey" }, operation: "add", roles: [FOLDER_MANAGER_ROLE],
  }), step);
  if (result.success !== true)
    throw new CloudinarySetupError("Assignment request returned without success; check the folder's role list before retrying.");
  if (!await hasManagerRole(cloud, admin, folderId, target.key, request, "Verifying folder manager assignment"))
    throw new CloudinarySetupError("Assignment could not be verified in the folder's role list; check it before retrying.");
  return "assigned";
}
