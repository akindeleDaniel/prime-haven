# Prime Haven Properties

Fictional Nigerian property portfolio project. Concept project: listings are fictional.

## Task 01 serverless foundation (awaiting owner review)

The approved deployment uses two Vercel Hobby projects from this repository (`frontend` and `backend` project roots) and Neon Free PostgreSQL. The backend project uses [backend/index.ts](backend/index.ts) as its Express Function entry and [backend/vercel.json](backend/vercel.json) for generated Prisma code inclusion; local `npm run dev` and `npm start` still use `src/server.ts`. Do not deploy or run migrations as part of Task 01.

For deployment, set backend `DATABASE_URL` to Neon's restricted pooled PostgreSQL URL. Do not configure `DIRECT_DATABASE_URL` in Vercel: Prisma client generation uses the pooled URL configuration without connecting to the database, and Vercel builds and startup do not run migrations. Production migrations are a separate operator action using the direct, unpooled TLS URL supplied temporarily in an operator shell. Local PostgreSQL may leave `DIRECT_DATABASE_URL` empty and use its existing `DATABASE_URL` for local migration commands. Keep the URLs and all secrets out of Git. Set frontend `API_BASE_URL` to the backend HTTPS origin and set both apps' `APP_ORIGIN` to the exact frontend HTTPS origin. Match server-only `BFF_SHARED_SECRET` in both projects. Set `AUTH_ALLOW_LOCAL_HTTP=false` in deployed environments. Backend-only email/OTP and Cloudinary settings remain as in the examples; production provider configuration is a later release gate. Native `sharp` tracing, Prisma generation, Function routing and aggregate Neon pool behavior require a deployment/build check in release readiness.

The backend runtime accepts the existing pooled `sslmode=require` URL and explicitly configured `sslmode=verify-full`; it passes `verify-full` to `PrismaPg` so certificate and hostname checks remain mandatory across driver upgrades. Conflicting TLS options and weaker remote SSL modes are rejected. Loopback PostgreSQL still permits a plain local connection. The separate Prisma migration connection configuration is unchanged.

To apply already-reviewed production migrations, use a fresh local PowerShell session after obtaining deployment approval. The command explicitly runs `migrate deploy`; Prisma rejects remote migration commands without a validated direct URL and refuses all migration commands when `VERCEL=1`.

```powershell
Set-Location 'C:\Users\Daniel\dev\prime-haven\backend'
$directUrl = Read-Host 'Neon direct, unpooled DIRECT_DATABASE_URL (hidden input)' -AsSecureString
$urlPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($directUrl)
try {
  $env:DIRECT_DATABASE_URL = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($urlPointer)
  npm run db:migrate:deploy
  $migrationExitCode = $LASTEXITCODE
  if ($migrationExitCode -ne 0) {
    throw "Migration command failed with exit code $migrationExitCode."
  }
} finally {
  Remove-Item Env:DIRECT_DATABASE_URL -ErrorAction SilentlyContinue
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($urlPointer)
  $directUrl.Dispose()
}
```

The direct URL is not stored in `.env` or Vercel settings. Existing loopback `db:migrate:local`, local `db:migrate:dev`, and `db:migrate:status` workflows remain available.

The restricted `prime_haven_app` role also needs `USAGE` on `public.property_reference_seq` to create property drafts. After confirming the intended Neon database, an authorized database owner should run `GRANT USAGE ON SEQUENCE public.property_reference_seq TO prime_haven_app;` once. This grants reference allocation without granting sequence ownership or migration privileges.

For deployed edits, the browser sends the strong application concurrency token in `X-Resource-Version`. The BFF forwards it to Express, which compares it exactly with the current resource version and returns 412 for a genuine stale write. HTTP `ETag` remains available for direct API clients, but intermediaries may replace it with a weak representation validator; browser application code does not use that header for writes.

Current image-byte routes still pass through the BFF and cannot handle the full approved 5,000,000-byte limit on Vercel. The owner approved direct signed browser-to-Cloudinary transfer, but its implementation is a separate task. Likewise, current process-local rate limiting, post-response email work and the local retention interval are not serverless-ready; daily scheduled maintenance endpoints are a separate task. Hosting spend is strictly zero.

## Local authentication slice

Implemented: User/Session models, first-admin initialization, bcrypt hashing, sign-in/out, current user,
PostgreSQL session expiration/revocation, agent invitations/activation and explicit Next.js BFF handlers.
Password recovery/change, property workflows, public discovery, inquiries and the administration backend are implemented locally. Frontend interfaces are being implemented against the approved requirements.

1. Install each app's lockfile with `npm ci` in `backend` and `frontend`.
2. Copy the `.env.example` files to `backend/.env` and `frontend/.env.local`. Use local `prime_haven_dev`
   PostgreSQL credentials. Set the same random `BFF_SHARED_SECRET` (32 random bytes or more) in both
   server environments; never use `NEXT_PUBLIC_*` or commit environment files. Generate a value with
   `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`.
   Keep backend `EMAIL_ENABLED=false` until live delivery is approved. Configure server-only `RESEND_API_KEY`,
   `RESEND_FROM_EMAIL` and optional `RESEND_FROM_NAME`. For a controlled development test, use
   `onboarding@resend.dev` as the sender and Resend test recipients; turn on `EMAIL_ENABLED` only with approval.
   Missing credentials prevent production startup when email is enabled. Automated tests use mocked delivery.
   To view sample branded emails without sending anything, run `npm run email:preview` in `backend`
   and open the printed local HTML files in a browser. Preview links are intentionally invalid.
3. From `backend`, run `npm run db:generate`, then `npm run db:migrate:local`. The guarded command
   confirms named loopback development PostgreSQL, creates a custom-format `pg_dump` backup under the
   OS temporary directory, then applies additive migrations. PostgreSQL tools must be on PATH.
   Keep the backup protected and move it to protected storage for durable retention. No reset is used.
4. From an interactive local terminal in `backend`, run `npm run admin:init`. Enter name, email,
   international phone and the hidden password twice. There is no default password/public registration.
   Bootstrap refuses if any Administrator exists, including an inactive one; it never replaces accounts.
5. From `backend`, run `npm run settings:init` to initialize missing website settings with fictional, non-operational agency contacts. This local-only command preserves existing settings. After initialization, administrators can update approved contact/social fields and the private administrator notification address through authenticated settings. Initialization leaves the private address empty.
6. Run `npm run dev` in both apps. Defaults: Next.js `http://localhost:3000`, Express `http://localhost:3001`.
   Explicit `AUTH_ALLOW_LOCAL_HTTP=true` permits only loopback HTTP. Deployed origins require HTTPS.
   If running the backend with `npm start`, run `npm run build` in `backend` after source changes and before restarting. `npm start` loads the ignored `dist` files; restarting alone does not rebuild them.

### Explicit remote production initialization

The local `admin:init` and `settings:init` commands remain local-only. After the owner has reviewed and approved the deployment target, run the separate interactive `remote:init` procedure from PowerShell in `backend`. It requires an explicitly set temporary authorization variable, a Neon pooled TLS connection using the `prime_haven_app` role, a successful live database/schema identity check, and an exact typed confirmation of the displayed database and endpoint. It initializes only missing values: existing administrators and settings are preserved, and existing amenities are reused. The first-administrator password is prompted twice without echo and is validated and hashed by the existing authentication service.

Run this from a fresh PowerShell session: the cleanup below removes `DATABASE_URL` from that session. The command stores the connection URL only in the current PowerShell process environment. Enter it at the hidden prompt; do not put it in `.env`, a command argument, a script, or shell history. Before typing the confirmation phrase, compare the displayed database name and Neon endpoint with the intended production project in the Neon console.

```powershell
Set-Location 'C:\Users\Daniel\dev\prime-haven\backend'
$remoteUrl = Read-Host 'Neon pooled DATABASE_URL (hidden input)' -AsSecureString
$urlPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($remoteUrl)
try {
  $env:DATABASE_URL = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($urlPointer)
  $env:PRIME_HAVEN_REMOTE_INIT_AUTHORIZED = 'YES'
  npm run remote:init
  $initExitCode = $LASTEXITCODE
  if ($initExitCode -ne 0) {
    throw "Remote initialization failed with exit code $initExitCode."
  }
} finally {
  Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue
  Remove-Item Env:PRIME_HAVEN_REMOTE_INIT_AUTHORIZED -ErrorAction SilentlyContinue
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($urlPointer)
  $remoteUrl.Dispose()
}
```

The temporary environment variables are removed whether initialization succeeds or fails. The script never starts an HTTP bootstrap endpoint, and it does not apply migrations.

### One-time Cloudinary folder access setup

Prime Haven uses the existing dedicated API key with its Media Library User global role. New property and profile uploads use the dynamic asset folders `prime-haven/properties` and `prime-haven/profiles`; existing public IDs and assets are not moved. In the Cloudinary Media Library, create the `prime-haven` folder and both child folders if they do not already exist. Do not rename or move StoreHatch folders or assets.

From a private local terminal, confirm `backend/.env` contains only Prime Haven's application Cloudinary cloud name, API key and API secret. Do not add administrative credentials to `.env`, shell environment variables, command arguments or files. Run:

```powershell
cd backend
npm run cloudinary:grant-prime-haven-folder
```

The command requires an interactive terminal. Re-enter the Prime Haven API key, then enter a **separate authorized administrative** API key and secret through hidden prompts. It verifies both keys against the configured cloud, dynamic folder mode, the exact parent and child folders, and the current folder assignment. Review the displayed scope, then type `GRANT PRIME HAVEN` to authorize one `cld::role::folder::manager` assignment on the `prime-haven` parent. That role covers its child folders. The command verifies the resulting assignment and makes no change if the direct role is already present. It never grants Master Admin, uploads media, changes existing assets, or touches StoreHatch permissions.
The first hidden prompt expects the Prime Haven application key already configured in `backend/.env`, not the administrative key. A mismatch stops before any Cloudinary request. Failure messages identify the preflight step and, for a rejected Admin API request, its HTTP status without displaying credentials or provider response bodies. If a failure occurs after the confirmation phrase, inspect the folder role in Cloudinary before retrying because the POST may have succeeded.

The current workspace's ignored local environment files have matching transport configuration. The real local
administrator is initialized interactively only when none exists; automated tests create accounts only inside an
isolated test schema. Invitation records are committed before email delivery; delivery failure leaves the account
unactivated and available for an administrator to resend.

Browser calls use `/api/v1/auth/sign-in`, `/api/v1/auth/sign-out` and `/api/v1/me` on Next.js.
POST requires JSON, exact configured `Origin` and `X-Prime-Haven-CSRF: 1`. Sign-in body: `{email,password}`;
sign-out: `{}`. Use same-origin fetch credentials. The custom-header/origin scheme avoids an extra
CSRF-token endpoint; SameSite provides additional protection. Express has no browser CORS allowance.
Administrator invitation handlers use `/api/v1/admin/agents` and `/api/v1/admin/agents/{id}/invitations`;
resending requires the current AgentAccount ETag in `If-Match`.
Public activation uses `/api/v1/auth/invitation-acceptances`. They use the same BFF origin/CSRF checks.

Recovery uses `POST /api/v1/auth/password-reset-requests` with `{email}` and always returns the same
202 message for valid known/unknown/ineligible emails. Eligible active, activated accounts receive a
single-use 30-minute reset link built from APP_ORIGIN. Email delivery runs after persistence in the Express
process, outside public response timing; a restart may lose pending delivery and the user can request again
after the 60-second persistent cooldown. Provider failures log only a safe event code. No automatic retry.
`POST /api/v1/auth/password-resets` takes `{token,newPassword}`; `PUT /api/v1/me/password` takes
`{currentPassword,newPassword}` and requires a live session. Both revoke all existing sessions and outstanding
reset links atomically and clear the caller cookie on success. They do not sign in automatically.
The reset email targets `/reset-password`. Staff can request it from `/forgot-password`, reached from
the sign-in form. These pages use the existing BFF routes and do not reveal whether an email has an account.

HTTPS cookie: `__Host-ph-session; Path=/; HttpOnly; Secure; SameSite=Strict`, no Domain, seven-day absolute
expiry. Explicit loopback HTTP uses `ph-session` without Secure. Express independently enforces twelve-hour
idle expiry, absolute expiry, revocation, role and current account eligibility. Next forwards only the
cookie credential through server-only transport and strips internal token headers; no general proxy.
See [the implemented authentication transport contract](docs/08_API_CONTRACTS.md#15-implemented-authentication-transport-slice).

## Verification

Property image flow: POST `/api/v1/properties/{id}/uploads` with
`{fileName,byteSize,mimeType}`, PUT raw image bytes to the returned uploadUrl using the returned
parameters.uploadAuthorization as X-Upload-Authorization, then POST an empty JSON object to
`/api/v1/properties/{id}/uploads/{assetId}/verification`. All calls use the existing session and CSRF rules.
PUT `/api/v1/properties/{id}/images` with `{gallery:[{assetId,caption,altText?,isCover}]}` and current If-Match
to attach/reorder/select cover/remove; the full array replaces the gallery atomically. Agent public edits use complete submission; Closed gallery edits and administrator direct edits enforce merged completeness.

Cloudinary cloud name, API key and secret belong only in backend environment variables. The bounded byte
gateway enforces the ten-minute capability and 5,000,000-byte limit before the provider call. Automated
tests mock provider operations and HTTP; never enable real uploads/deletions without owner authorization.
`npm run images:cleanup` from backend only inventories due orphan/removal records. After explicit authorization,
`npm run images:cleanup -- --execute` retries one bounded deletion batch on the confirmed local DB.
Failures remain retryable; tombstones retain late-arrival reconciliation. No scheduler/worker is installed.

The first property slice supports `GET/POST /api/v1/agent/properties`,
`GET/PATCH /api/v1/agent/properties/{id}` and `POST /api/v1/agent/properties/{id}/duplicates`.
Use an active, activated Agent session, the same CSRF headers on writes, and the returned ETag as If-Match
for PATCH. Empty create bodies create incomplete drafts; supplied values must be valid. List filters are
page/pageSize/status/rejectedOnly/sort; returns currently owned non-archived properties. Duplicate copies content and
amenities into a new neutral Draft with a fresh reference. Draft slugs stay null until first publication.
See DOC-08 Section 1.8 for bounds and scope. Images, submission/moderation and public discovery are also implemented; UI remains separate.

From `frontend`: `npm run lint`, `npx tsc --noEmit`, `npm run build`.
Then from `backend`: `npm run type-check`, `npm run type-check:tools`, `npm run build`, `npm test`.
On Windows PowerShell with scripts disabled, use `npm.cmd`/`npx.cmd` for these commands.
Tests require local PostgreSQL and the built frontend. They launch real Express/Next servers with ephemeral
credentials, apply all migrations in fresh random test schemas and drop only those schemas afterward.
The migration/restore test additionally creates two fresh random local databases, runs Prisma Migrate,
round-trips a fictional fixture using pg_dump/pg_restore, then removes only those test databases.
It requires local CREATEDB permission plus PostgreSQL client tools. They never truncate/reset the public schema or create a persistent demo administrator.

The coarse request limiter allows 30 sign-in requests/minute per actual backend socket address per process;
BFF clients share a bucket, and caller forwarding headers are ignored. Persistent five-failure/15-minute
account lockout is serialized in PostgreSQL across instances. Deployment-wide abuse controls/proxy trust
still require provider-specific verification. Bcrypt cost 12 uses a minimum of 10 characters and maximum
of 72 UTF-8 bytes; oversized passwords are rejected rather than truncated
([bcrypt documentation](https://github.com/dcodeIO/bcrypt.js)). Security logs contain only event codes,
opaque IDs where appropriate and timestamps. Persistent AuditLog includes account activation, password recovery/change, profile updates and sign-in/out events;
administrator audit browsing is implemented. Roadmap acceptance remains separate. This does not establish full roadmap acceptance.

### Inquiry delivery operations

Inquiry storage commits before initial email delivery. Inquiry notifications use the same server-only Resend configuration as account emails; the administrator recipient is the separately validated, private `SiteSettings.administratorNotificationEmail`. The nullable additive migration leaves existing settings intact and does not backfill this address. After an approved migration, an administrator must configure an operational address in Website settings; until then, administrator notifications record `RECIPIENT_UNAVAILABLE` without sending to the fictional public contact address. Visitor and assigned-agent notifications continue independently. Resend acceptance is recorded as `SENT` for compatibility, but it does not prove inbox delivery.

Administrators inspect per-inquiry notifications through the approved API: sends interrupted for over two minutes become UNKNOWN; Pending records older than two minutes can be manually recovered. UNKNOWN retries require explicit acknowledgement of possible duplicate delivery. Retry resolves the current property owner; already dispatched mail cannot be recalled. No automatic retry scheduler is installed.

Duplicate protection uses contextual HMACs derived from BFF_SHARED_SECRET. Before rotating that secret, pause/drain inquiry admission for ten minutes so live guards cannot be bypassed. Retention/deletion follow the parent-lock and token-cancellation protocol in DOC-08 Sections 1.12 and 1.14. See the current privacy commands below.

### Administration operations

Explicit BFF handlers cover agent roster/detail/account status, property ownership/badges/direct edits/deletion, settings, amenities and audit queries. Mutations require the current resource ETag (creation excepted), same-origin CSRF headers and a current Administrator session. Agent deletion uses the same never-published Draft/dependency rules.

Normal deactivation requires every property, including Archived records, to be reassigned. Emergency deactivation revokes sessions and returns public properties to Draft with Featured cleared; reactivation restores neither sessions nor publication. Reassignment preserves listing identity/status/badges and transfers inquiry access/future notification responsibility. Already dispatched provider requests cannot be recalled.

Featured selection is serialized globally at six properties. Permanent deletion preserves audit references and schedules assets for existing recoverable cleanup; it never performs immediate Cloudinary deletion. No real provider operations are needed for automated tests. Audit queries expose only safe immutable event fields.

### Inquiry privacy and scheduled maintenance

The backend has no process-local maintenance timer. Vercel Cron invokes `GET /maintenance/daily` at 03:00 UTC (Hobby timing may vary by up to 59 minutes). The endpoint requires a dedicated `CRON_SECRET` of at least 32 URL-safe characters, different from `BFF_SHARED_SECRET`; Vercel Cron supplies it as `Authorization: Bearer <CRON_SECRET>`. Configure it only in the backend project's server-side environment and in the ignored local `backend/.env` when manually exercising the endpoint. Cron failures are visible as non-2xx results but Hobby does not retry them automatically; later daily runs recover from durable work state.

An atomic, owner-fenced PostgreSQL lease prevents overlapping runs and expires after six minutes if a Function is interrupted. Each run processes at most 10 image-cleanup candidates, ten privacy batches of 100 inquiries each, and 1,000 expired rate-limit counters. Individual image, privacy and rate-counter operations remain bounded. The 240-second cooperative execution budget is checkpoint-based: it prevents starting another privacy/rate-counter phase after a deadline check, but is not a hard timeout and cannot interrupt an operation already in progress. Privacy failure is isolated: image and rate-counter cleanup continue and the response identifies only sanitized operation failures. Work already committed by a privacy batch remains committed; image cleanup's existing `DELETE_PENDING`/retry state and indexed expiration allow later recovery. Partial Cloudinary cleanup or another operation failure returns 503 and is reported without exposing provider details. Vercel maintenance is not run by the local Express listener; local verification is an explicit authenticated request to `/maintenance/daily`.

At 24 months, inquiry contact/message/preference/title/slug text and note bodies are cleared, unsent notifications are cancelled, claims/errors are removed and safe status/date/property-reference/staff history is retained. Reads and sends enforce the deadline even if maintenance was delayed. Background reset and inquiry email work is registered with Vercel `waitUntil()` before the HTTP response; local development awaits delivery. `waitUntil()` is bounded by the Function's maximum duration, not a durable queue: interrupted inquiry sends use existing `SENDING`/`UNKNOWN` recovery and duplicate acknowledgement, while a user can request a new reset email after the persistent cooldown.

From `backend`:

- `npm run privacy:retention` inventories the next bounded batch without writing. `npm run privacy:retention -- --execute` processes one bounded batch. Do not execute against development records merely to test; automated checks use isolated schemas.
- Q10 is `DELETE /api/v1/admin/inquiries/{id}` through Next.js, with current Inquiry If-Match and `{verification:{confirmed:true,reference}}`. The checkbox or an arbitrary case number cannot authorize deletion.
- First, a trusted operator reviews the inquiry through authorized staff access, independently verifies requester identity/authority and scope through an established trusted channel, and resolves applicable retention obligations/holds. If authority is uncertain or an obligation remains unresolved, do not issue a reference. Keep any required evidence in the existing protected operational process; never paste identity documents or personal evidence into application fields, logs, Git or this command.
- After that review, run `npm run privacy:verify-deletion -- --administrator <uuid> --inquiry <uuid>` in an interactive protected terminal. Two explicit operator confirmations issue a random single-use reference bound to the eligible Administrator, inquiry and version, valid for one hour. Its hash alone is stored. Treat the displayed reference as a secret and supply it only to Q10; a changed inquiry requires fresh review/verification. Q10 consumes it and removes inquiry/children/fingerprints atomically while retaining sanitized audit/property references.

Commands default to confirmed named local development/test PostgreSQL. For a separately authorized protected deployment maintenance session, `--confirm-database <exact-database-name>` verifies the actual database/schema and requires TLS for non-loopback connections. Use appropriate restricted credentials and do not expose maintenance commands as public routes. No remote command was executed during implementation.

#### Privacy-safe restoration

Keep deletion/anonymisation references for the entire restorable-backup horizon, even if longer than ordinary audit retention. `npm run privacy:export -- --output <protected-new-file.jsonl>` writes a consistent, read-only snapshot containing only inquiry UUID, action and event timestamp, with a completion marker. It refuses to overwrite an existing file. Maintain current protected copies outside the primary database/its backups; an old or missing ledger cannot recover privacy changes that occurred after its export. The independent storage destination and export schedule remain deployment operations, without provisioning here.

Restore into an isolated schema named `restore_<name>`, with traffic, retention timers and all notification senders stopped; select that schema in the maintenance DATABASE_URL. Use `npm run privacy:restore -- --ledger <trusted-latest-file.jsonl> --isolated-restore` to validate the full ledger without writes. After checking the target and ledger coverage, append `--execute` to replay privacy references and drain due cleanup. This command refuses the public schema and NODE_ENV=production. Repeated/interrupted replay is safe. Only release the restored environment after reconciliation and the remaining backup/media checks. Never resume notifications directly from an unreconciled backup. Already-dispatched mail cannot be recalled.

### Backend integration review - 30 November 2026

Own-profile PATCH /me and bounded multipart PUT /me/photo use the existing cookie/CSRF and If-Match contract. Profile photos have separate server-generated profiles/ IDs, actual-content/provider verification, and a unique active user attachment on CloudinaryAsset; they cannot enter a property gallery. Replacements/removal retire old assets for the existing cleanup command. External failures preserve the old photo. Cleanup uses two-minute claim leases and fencing tokens; concurrent or interrupted passes cannot overwrite newer results. No provider call occurs inside a database transaction.

GET /agent/dashboard returns countsByStatus (five non-Archived statuses), rejectedCount and at most five latestInquiries. GET /properties/{id}/preview is current-owner/Admin-only, no-store/noindex and returns only the approved Preview projection, including partial Draft content. These are non-visual handlers, not frontend pages.

The additive backend-stabilization migration is verified in fresh databases. It was applied to confirmed local prime_haven_dev through the existing backup-first npm run db:migrate:local procedure; twelve migrations are current. Use that guarded procedure for other authorized local development installations. No existing development data was used for the restore drill.

Agent property list and count queries now await sequentially within their existing transaction. A focused local property-list test with `--trace-deprecation` still reproduced overlapping relation loads on the pinned transaction client; its stack runs through `PgTransaction.performIO` and Prisma's query interpreter, matching [Prisma issue 30925](https://github.com/prisma/orm/issues/30925). The warning is not suppressed or patched in node_modules. Keep pg below 9 and verify an upstream fix before upgrading, since pg 9 is expected to reject this pattern. Existing dependencies are retained because they support runtime, adapter or build/test tooling.

Deployment remains separate: verify HTTPS/origins/cookies, shared abuse limits, runtime versus migration privileges, provider configuration, independent privacy-ledger exports, cleanup execution and recovery. Vercel's default 4.5 MB request limit cannot carry every approved 5,000,000-byte image through the current BFF byte route. The owner-approved direct signed Cloudinary path must be implemented and verified in its own task before deployed image acceptance. No external resource is provisioned here.
