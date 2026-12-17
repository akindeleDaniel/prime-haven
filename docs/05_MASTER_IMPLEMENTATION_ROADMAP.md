# Prime Haven Properties - Master Implementation Roadmap

**Baseline:** [FRS v1.5](01_REQUIREMENTS_BASELINE_FRS_v1.2.md) and [40 approved REV decisions](PRIME_HAVEN_APPROVED_SCOPE_DECISIONS.md)

**Updated:** 17 December 2026

**Authority:** Canonical task IDs, dependencies and status. DOC-03 maps requirements to these tasks; it does not maintain another competing phase sequence.

## 1. Current execution status and evidence

**10 December 2026 — Task 01 serverless foundation, awaiting owner review:** The owner approved separate Vercel Hobby frontend/Express projects, Neon Free PostgreSQL, signed browser-to-Cloudinary image-byte transfer under the existing 5,000,000-byte rules, daily scheduled maintenance and zero hosting spend. Task 01 adds a serverless Express entry and separates pooled runtime from direct Prisma migration connections while retaining local development and schema history. Prisma validation with dummy local/Neon URLs, backend source and focused entry/tool type checks, frontend lint, entry import, pooled-schema guard and direct-migration URL rejection passed. The broad tools/test type check still reports 325 existing auth/admin test/script typing errors, with none in Task 01 files; full regression/build and deployed behavior remain unverified. Direct uploads, email lifecycle and scheduled maintenance invocation remain later tasks; the limiter status is recorded below.

**11 December 2026 — Task 03 persistent rate limiting, implemented locally and awaiting owner review:** Replaced process-local route counters with an atomic PostgreSQL upsert and indexed expiry storage. Counters are scoped by method/route and HMAC of the client IP; the Vercel BFF validates and forwards Vercel's `x-vercel-forwarded-for` only over the existing authenticated BFF transport, while local development uses the backend socket address. Existing policies, `429` and `Retry-After` behavior remain; database or missing-identity failures return sanitized `503` without a process-local fallback. Expired rows are opportunistically pruned in bounded batches; scheduled cleanup invocation remains Task 04. Account lockout, OTP limits, authorization and CSRF behavior are unchanged. Apply the additive migration before deploying this code. It has only been applied by focused tests to a temporary isolated schema; no persistent local or deployed database was migrated. Four focused limiter tests and the backend source type check passed; deployment and owner acceptance remain pending.

**11 December 2026 — Task 04 email reliability and scheduled maintenance, implemented locally and awaiting owner review:** Password-reset and inquiry email work now use local awaited or Vercel `waitUntil()` delivery where appropriate; maintenance uses an authenticated daily Express/Cron route and owner-fenced PostgreSQL lease. Privacy, image and rate-counter phases are bounded and isolate phase failures. The deployment check for actual Vercel `waitUntil()` execution, Function lifetime and interrupted delivery recovery remains explicitly assigned to Task 06; no live provider/deployment work was performed.

**6 December 2026 — transactional email provider replacement, awaiting review:** The owner directed a single-provider switch to Resend. The server-only SDK now handles invitations, resets and inquiry notifications through shared branded HTML/plain-text templates; disabled delivery remains the default. Existing persisted inquiry states, guarded retry, token hashing and session revocation remain in force. Password recovery request and completion screens now use existing BFF routes. Development-sender testing and any live delivery remain unapproved and unperformed. Earlier provider notes below describe historical implementation, not current configuration.

The scope audit and earlier implementation slices below are historical evidence. REV-039 retains agent-only property-content editing. REV-040 narrows administrator visibility to properties ever submitted or published, restricts permanent deletion to the owner and provides count-only private draft preservation/recovery. Task 07I.4A changes are implemented locally and await owner review. Deployment and owner acceptance remain separate.

**17 December 2026 — Task 07I.4B cancelled by the owner:** Do not add an administrator inquiry deletion interface. Retain the protected Q10 verified-deletion backend and automatic 24-month anonymisation. The absent interface is not a portfolio release blocker; Q10 still requires independent identity, authority and retention-obligation checks before its operator-issued reference can be used.

| Work | Observed evidence | Status / limits |
|---|---|---|
| Repository | Git history and working tree inspected | Established; existing untracked documents preserved |
| PH-SETUP-001 frontend | frontend/src/app, package/config files; initialization commit 250e826 | Scaffold present; local check/acceptance and Vercel deployment evidence not established by this update |
| PH-SETUP-002 backend | Express app/server/config/health route; commit 2607774; Task 01 Vercel entry/config awaiting review | Foundation present; health is process liveness, not database readiness; Vercel deployment unverified |
| PH-SETUP-003 database tooling | Existing Prisma adapter and preserved empty initial migration; User/Session slice added 27 November | Local connectivity/additive migration verified for the slice below; independent restore/provider limits remain unverified |
| PH-SETUP-004 transport | DEC-027; commit a453c8f documents approval | BFF topology approved; implementation and deployed cookie/CSRF evidence pending |
| PH-DESIGN-001 | DOC-06 and DOC-07 synchronized to scope | Documentation prepared for review; no domain schema/migration implemented |
| PH-DESIGN-002 | DOC-08 API contracts | Prepared for owner review; A01-A03 transport details resolved by the authorized authentication slice |
| PH-DESIGN-003, PH-DESIGN-004 | Remaining workflow/security design deliverables below | Authentication subset resolved in DOC-08 Section 1.5; other scoped work remains |
| Domain features/integration/quality/release | Auth models, Property/Amenity/PropertyAmenity, PropertyImage/CloudinaryAsset and focused account/property/inquiry audit events plus inquiry/note/notification/duplicate-guard models | Remaining work planned; local slice verification below does not establish release/owner acceptance |

A file or commit proves presence, not passing tests, deployment or owner acceptance. Do not recreate existing foundations or mark them accepted from this table alone.

### First authentication slice - 27 November 2026

The owner's subsequent instruction explicitly authorizes a bounded subset of PH-DATA-001, PH-BE-001, PH-AUTH-001 and PH-SETUP-004, including resolving the necessary technical security details within implementation. It does not authorize remaining authentication/domain features or imply acceptance of all earlier design documents.

- Implemented User/Session models and additive migration `20261127010000_auth_foundation`; the existing empty initialization migration is unchanged. Applied only to confirmed loopback `prime_haven_dev`, after an independent local `pg_dump` backup; no reset or production access.
- Implemented controlled interactive local first-admin initialization, bcrypt hashing, A01 sign-in/A02 sign-out/A03 current user, hashed opaque PostgreSQL sessions, expiry/revocation, current-account/role middleware and the corresponding three explicit Next.js BFF handlers. [DOC-08 Section 1.5](08_API_CONTRACTS.md#15-implemented-authentication-transport-slice) records cookie/CSRF/transport choices; README records local commands.
- Local verification: 13 automated tests passed against real PostgreSQL in a temporary isolated `auth_test_*` schema and a built Next.js server; schema removed after tests. Covers concurrent bootstrap/lockout, safe tokens/projections, 12h/7d expiry, revocation races, active/activated accounts, role denial, validation/abuse controls and BFF cookie/CSRF/header handling. Backend/source/tool/test TypeScript, backend build, Prisma validation, frontend lint/TypeScript/production build passed.
- Real development administrator is not initialized automatically: owner supplies the hidden password through `npm run admin:init`. Ignored local environment files contain matching generated server-only transport configuration; no credential is committed.
- Invitation/activation, reset/change-password, account deactivation workflows, general audit browsing/event coverage, other domain models, full authentication UI and deployment remain unimplemented. The coarse per-process request limiter is not a distributed limiter; deployed proxy/HTTPS/cookie/abuse/provider evidence remains required. Full PH-AUTH-001/PH-DATA-001/PH-SETUP-004 and owner acceptance remain pending.

### Agent invitation and activation slice - 27 November 2026

The owner explicitly authorized administrator agent creation, resend, single-use 48-hour invitation acceptance, former email provider delivery integration and same-origin Next.js BFF handlers. This is a bounded implementation, not completion of all PH-AUTH-001 account administration.

- Added additive migration `20261127020000_agent_invitations` for hashed Invitation records, delivery state, relationships and the three account lifecycle AuditLog events. Applied only to confirmed loopback `prime_haven_dev` using `db:migrate:local`, which created a pre-migration backup. No data reset or real account creation was performed.
- Administrator-only `POST /admin/agents` creates an AGENT with no password hash/activation timestamp, persists account and invitation before email delivery, and reports delivery state. Although administratively ACTIVE, the account cannot sign in until activated; it remains distinct from a deactivated account. `POST /admin/agents/{id}/invitations` atomically revokes prior links before issuing a replacement. Public `POST /auth/invitation-acceptances` verifies and consumes one link, sets the bcrypt password/activation timestamp and records a safe audit event in one transaction; it does not sign the agent in.
- former email provider uses a fixed provider endpoint and server-only credentials. Automated tests inject a mock transport; no real email was sent. Provider credentials/domain readiness and live delivery remain unverified. Activation UI is not implemented.
- Verification: 17 auth/invitation tests passed using PostgreSQL in a fresh temporary `auth_test_*` schema and a built Next.js server; schema cleanup is test-scoped. Backend build/type checks, Prisma validation, frontend lint/type check/production build passed. This does not establish full PH-AUTH-001 acceptance.
- Password recovery, agent deactivation/reactivation, general audit endpoints and remaining account-management behavior remain for their assigned scope.

### Password recovery and change slice - 28 November 2026

- Implemented A04 `POST /auth/password-reset-requests`, A05 `POST /auth/password-resets` and A07 `PUT /me/password`, plus matching explicit Next.js BFF handlers. Current-password change rechecks the session in the User-locked mutation transaction; reset/change revoke all sessions and outstanding reset tokens, persist safe audit events and clear the BFF cookie without auto-login.
- Added PasswordResetToken and three audit actions via additive migration `20261128010000_password_recovery`. The guarded local command confirmed loopback `prime_haven_dev` and created a backup before application. Four migrations are up to date; existing data and prior applied migrations were preserved.
- Recovery returns generic responses for eligible/unknown/ineligible emails, uses a 250 ms minimum processing window and excludes provider delivery latency from the response. Reset tokens expire after 30 minutes and are single-use. Reissuance revokes prior links; persistent 60-second account cooldown and separate per-process 30/minute socket limiters reduce abuse. General proxy/distributed controls remain deployment work.
- Reused former email provider with a trusted-origin reset URL and mocked transport/provider HTTP in tests. In-process email delivery may be interrupted by restart; user-requested reissuance after cooldown is the recovery path. No real email, frontend UI, Google authentication, deployment or additional planning document was created.
- Verification: 23 automated tests passed, including successful recovery, unknown/inactive/unactivated responses, mail failure, expired/replaced/reused tokens, concurrent consumption, current-password failure, authorization, session revocation, rate limits, audit sanitization and real Next BFF cookie/CSRF behavior. Backend source/tool/test TypeScript and build, Prisma validation, frontend lint/type check/production build and whitespace checks passed. Temporary test schemas were removed; public local data remained one existing user, zero sessions/reset tokens.
- General account deactivation/reactivation, profile management, broader audit endpoints, frontend design/implementation and deployed provider verification remain outside this slice. Full roadmap/owner acceptance remains pending.

### First property draft slice - 28 November 2026

- The owner authorized a bounded PH-DATA-001/PH-LIST-001 slice: incomplete manual Draft creation, own-draft list/read/edit and content/amenity-only duplication. Implemented the Draft subset of L02-L05/L08 with server-side Agent/session/current-owner checks, typed validation, opaque version ETags, audit events and explicit non-visual Next BFF handlers.
- Additive migration `20261128020000_property_drafts` introduces Property, Amenity/PropertyAmenity, enums and owner/verifier/audit relationships, checks and a sequence-backed reference function that grows beyond six digits. Applied only to confirmed loopback `prime_haven_dev` after a guarded pg_dump backup; all five migrations are up to date. Prior migrations and existing data were preserved.
- Slug generation is implemented/tested for first publication, while all newly created/duplicated drafts retain null slug/publication date as approved. Draft validation follows residential/commercial/land applicability, signed-BigInt whole-naira prices, decimal area bounds and canonical Nigerian states. Hidden exact addresses remain available only in the authorized private draft projection; public data access is not implemented.
- Verification: 29 combined auth/property tests passed against real PostgreSQL in a fresh temporary schema and a built Next.js server. Covers Zod invalid inputs/type changes, partial drafts/defaults, reference concurrency beyond six digits, pagination/filtering, manual editing/stale-write races, neutral duplication, material-edit Verified clearing, ownership/role/deactivation and BFF cookie/CSRF/precondition forwarding. Backend source/tool/test TypeScript/build, Prisma validation, frontend lint/type check/production build passed.
- Uploads, permanent deletion, submission, moderation, public discovery, broader lifecycle access and frontend UI remain outside this task. Other models remain designs; this is not acceptance of the entire PH-LIST-001 task or release.

### Draft property image management - 28 November 2026

- Implemented Draft I01-I03, explicit same-origin BFF handlers, Cloudinary HTTP upload/metadata/destroy adapter and Sharp-based decoding. Native Cloudinary signatures last an hour, so the approved bounded server-mediated fallback uses a ten-minute single-use scoped HMAC capability and raw byte gateway before internally signed provider upload. Actual bytes, detected format and declarations must match; authoritative metadata and downloaded content fingerprint must match before READY. DOC-08 Section 1.9 records the exact contract and technical limits.
- Additive migration `20261128030000_property_images` implements PropertyImage/CloudinaryAsset, uploader/property relationships, image position/asset uniqueness, partial cover uniqueness and asset state/metadata checks. Applied only to confirmed loopback `prime_haven_dev` after a pg_dump backup; six migrations are up to date and previous migration history/data was preserved.
- Gallery replacement checks current owner/admin, session/account and Property ETag under User/Property/Asset locks. Reorder/caption/alt/cover/removal commit atomically with version and safe audit. Removed assets retire before external cleanup; duplicates still copy no images. At most 15 attached images and one cover for non-empty galleries; partial Draft galleries may have fewer than three.
- Bounded local cleanup CLI defaults to inventory only; executing Cloudinary deletion requires explicit owner authorization and --execute. It rechecks attachment, retries failed deletions after five minutes and includes 24-hour abandoned-upload grace and daily tombstone reconciliation for late/uncertain arrivals. No scheduler, worker service, cleanup API or attempt-history infrastructure was added.
- Verification: 37 automated tests passed, using mocked Cloudinary operations and mocked HTTP with real image decoding/PostgreSQL/Next BFF. Includes JPEG/PNG/WebP/corrupt/spoofed content, exact 5,000,000-byte boundary, scoped authorization expiry/replay, provider identity/URL checks, gallery/cover/count/stale-write constraints, removal retry, abandoned/late uploads and cleanup races against attach/verification. Backend type checks/build, Prisma validation, frontend lint/type check/production build passed. No real Cloudinary upload/deletion occurred.
- Cloudinary account credentials/folder mode, deployed body limits and live provider behavior remain unverified. Public/Closed gallery editing, listing submission/moderation and frontend UI remain outside this slice; full PH-LIST-001/owner acceptance is pending.

### Property submission and administrator moderation - 28 November 2026

- Implemented the owner-authorized PH-LIST-001/PH-ADMIN-001 slice: complete atomic L06 submissions from Draft/Published/Under Offer; L07 approved lifecycle actions; M01 review queue, M02 inspection and M04 approval/rejection/unpublish/archive/restore. Extended private inventory/read/duplication to owned non-Archived statuses and retained safe non-public editing. No frontend UI or separate revision persistence was added.
- Reused authoritative content/Zod/image validation, current role/account/session/ownership locks, ETags, transactional gallery replacement and sanitized audit. Public changes remain unchanged until valid complete submission, then enter review with Featured cleared and material-change Verified removal. Rejection retains submitted data; first approval creates permanent slug/date and republication preserves both. Queue defaults to oldest latest-submission first with stable ID ties. Public candidate uploads remain unattached until submission.
- Additive migration 20261128040000_property_moderation adds audit actions and the moderation queue index. Applied only to confirmed loopback prime_haven_dev after the existing guarded pg_dump backup procedure; seven migrations are up to date, with prior history/data preserved.
- Verification: 43 automated regression/workflow tests passed against temporary local PostgreSQL schemas and the built Next BFF, using mocked Cloudinary/email. Covers complete/invalid submissions, image scope/readiness, queue ordering after resubmission, rejection, immutable first-publication identity, public-edit badge rules, status/role/owner enforcement, stale writes and concurrent HTTP approval versus withdrawal. Backend source/tools/tests TypeScript/build, frontend lint/TypeScript/production build, Prisma validation/migration status and Git diff checks passed; owner acceptance remains separate. Administrator direct edits/badge selection/reassignment, permanent deletion, public discovery, deployed cache/provider behavior and UI remain outside this slice.

### Public property discovery - 29 November 2026

- Implemented the owner-authorized PH-PUBLIC-001 slice: P01 search/home/ID-batch/Featured retrieval, P02 permanent-slug detail and generic unavailable response, P03 similar, P04 approximate views, P05 settings, P06 amenity labels and P07 sitemap feed. Explicit non-visual BFF handlers and reusable server-only public access use the same approved transport; no frontend page, design or SEO presentation was added.
- Centralized public visibility, minimized Prisma selects and explicit safe projections omit hidden addresses and private listing/asset/account fields. Search supports all approved filters, all-selected amenities, literal case-insensitive text, stable original-publication/price sorts, exact counts and fixed 12-item pages. Featured is bounded to six, similar to four, supporting pages to fifty; public reads remain uncached.
- Applied additive migration 20261128050000_public_discovery only to confirmed local prime_haven_dev after the existing guarded pg_dump backup. Adds public sort indexes, approximate-view aggregate and settings singleton; no settings/sample listing data is seeded and no existing data was reset. Eight migrations are up to date. Missing settings correctly return 503 until approved configuration is supplied through later settings work.
- Verification: full regression run 52/52 passed, followed by discovery-focused 10/10 (including added land/commercial and exact large-price checks) and final built Next BFF 1/1 after error-projection refinement. Backend source/tool/test TypeScript and build, frontend lint/TypeScript/production build, Prisma validation/migration status and Git diff checks passed. Tests use isolated local schemas and mocked provider operations, with no real emails/uploads/deletions. A non-failing pg deprecation warning originates in Prisma internal relation-query execution; provider/dependency upgrade compatibility remains follow-up work. Administrative badge selection/global cap enforcement, settings management, deployed proxy/load/provider validation, browser view suppression and frontend/SEO presentation remain outside this slice; owner acceptance is separate.

### Inquiry management and email notifications - 29 November 2026

- Implemented the owner-authorized PH-INQ-001 slice Q01-Q09: validated general/property/viewing inquiries, mandatory visitor email/consent and normalized phone, current public-property eligibility, honeypot/socket rate limit and persistent short-lived HMAC duplicate guard. Inquiry/notification/audit commit precedes bounded in-process email work; visitor storage success survives provider/configuration failure.
- Reused former email provider through a shared fixed-endpoint transport and mocked mailers/HTTP in tests. Slots resolve current owner/configured administrator/visitor at each guarded claim; safe FAILED/UNKNOWN states, two-minute interrupted-send recovery, administrator-controlled acknowledgement/retry and completion token fencing prevent simultaneous/replayed sends. No real email, external queue, automatic retry scheduler, attempt history or frontend UI was added.
- Added current-owner/administrator list/filter/detail/status/private-note BFF/API handlers with transactional authorization, stable pagination, ETags, approved close/reopen/viewing agreement and sanitized audit. Nullable fields, due-read redaction and late-write/send guards preserve future 24-month anonymisation/verified deletion compatibility; automatic cleanup and Q10 remain outside this slice.
- Applied additive migration 20261129010000_inquiries only to confirmed local prime_haven_dev after the existing guarded pg_dump backup procedure. Nine migrations are up to date; existing data/applied history were preserved.
- Verification: 64/64 full regression tests passed, followed by 11/11 inquiry-focused tests including the added persisted Viewing Request check. Coverage includes public validation/eligibility/abuse, durable storage before email, duplicate races, owner transfer/access loss, staff filters/notes/status/reopening, concurrent retry, uncertain/interrupted delivery, missing recipient configuration, privacy-due guards/cancellation fencing and real Next BFF workflows. mailers were mocked throughout; no real email was sent. Backend source/tools/tests TypeScript/build, frontend lint/TypeScript/production build, Prisma validation/migration status and Git diff checks passed. Existing Prisma/pg relation-query deprecation warning remains non-failing. Live email provider/domain/configured admin delivery, distributed abuse controls, automatic retention/verified deletion and frontend acceptance remain separate work; no owner acceptance or deployment is claimed.

### Remaining administration backend - 29 November 2026

The owner authorized the remaining PH-ADMIN-001 backend operations and eligible permanent Draft deletion. This is implementation/verification evidence; owner acceptance, UI, deployment and privacy anonymisation/verified inquiry deletion remain separate.

- Added agent roster/detail, ETag-protected invitation resend/account transitions, normal/emergency deactivation/session and outstanding-token revocation, current-owner property reassignment, direct validated content/gallery edits, independent Verified and globally serialized six-Featured selection, settings/amenities management and safe audit browsing. Existing creation/invitation/moderation/status/inquiry/provider infrastructure is reused. Explicit Next BFF handlers preserve current authorization, named-cookie forwarding, CSRF and no-store controls.
- Reassignment preserves status/publication/badges and transfers inquiry permissions/future notification responsibility without rewriting authorship. Emergency deactivation returns public properties to Draft, clearing Featured; reactivation restores neither publication nor sessions. Agent-only account targets prevent Administrator eligibility changes through these endpoints.
- Permanent never-published Draft deletion rejects business dependents, preserves audit references and retires assets through existing recoverable cleanup. Admin/Closed-owner galleries enforce merged completeness. Settings initialization is a guarded idempotent local command with fictional non-operational contacts; the missing local singleton is initialized. No real Cloudinary or email operations were performed.
- Migration `20261129020000_administration` adds concurrency tokens, audit enums/indexes and case-insensitive Amenity uniqueness. Applied only to confirmed local `prime_haven_dev` after pg_dump backup. An initial duplicate existing SECURITY enum declaration failed after preceding additions; removed it, verified an empty live/schema diff, reconciled the failed migration using Prisma resolve, then confirmed ten migrations current. No data reset or prior migration edits.
- Verification: **77/77** full automated tests passed, followed by **13/13** administration checks and **1/1** final built BFF integration check against isolated temporary PostgreSQL schemas and the built Next BFF, with mocked Cloudinary/email provider. Covers administrator permissions, stale writes, concurrent invitation replacement/Featured selection/deactivation versus reassignment/deletion, settings initialization/updates, inactive amenity retention, direct-gallery completeness, current-owner notification retry and recoverable deletion cleanup. Frontend lint/TypeScript/production build, backend source/tools/tests TypeScript/build, Prisma validation/schema diff and Git diff checks passed. Existing Prisma/pg parallel-relation-query deprecation remains non-failing.
- Provider requests already claimed/dispatched cannot be recalled after reassignment. Live provider/proxy/load verification, distributed abuse controls and the explicit privacy/UI tasks remain outstanding; no owner acceptance is claimed.

### Inquiry privacy and retention - 29 November 2026

The owner authorized the remaining PH-INQ-001 privacy backend, resolving scoped PH-DESIGN-003/004 mechanics in existing DOC-08 Section 1.14 without new planning documents. Owner acceptance and deployed recovery remain separate.

- Implemented automatic 24-calendar-month anonymisation, bounded startup/15-minute execution while Express runs, protected manual dry-run/execute commands, exact-boundary read/send guards, cancelled/fenced notifications, late-child cleanup and transaction-level interruption recovery. Retain permitted status/date/property-reference/staff history; clear full identifying text rather than claiming automated PII detection.
- Implemented Q10 and its explicit Next BFF handler. Protected operator review confirms independent requester authority/scope and resolved retention obligations before issuing a hashed, one-hour, single-use Administrator/inquiry/version-bound reference. HTTP checkbox/case text alone cannot authorize deletion. Consume proof and remove inquiry/children/linked fingerprints atomically, preserving canonical non-identifying audit history. No identity upload, visitor account, extra public maintenance route or paid infrastructure.
- Added consistent protected privacy-ledger export and isolated restore validation/replay/due-cleanup commands. References must be kept independently and current through the full backup horizon; no traffic/senders resume before reconciliation. Already-dispatched provider calls cannot be recalled. Independent storage/export scheduling/provider recovery drill remain deployment operations, not claimed verified by local replay.
- Migration `20261129030000_inquiry_privacy` adds only verification-capability storage, a UTC due-expression index and nullable duplicate-guard linkage. Applied to confirmed local `prime_haven_dev` after the existing pg_dump backup procedure. Eleven migrations current; empty live/schema diff. Existing development inquiry/note/notification/guard counts were zero and remained unprocessed; verification mutations used isolated temporary test schemas only. No real provider calls, data reset or prior migration edits.
- Verification: **87/87** full regression tests passed, followed by **12/12** expanded privacy tests, **11/11** inquiry regressions and **1/1** built BFF integration check (exact/leap boundaries, text/claims/audit erasure, permitted history, authorization/proof expiry/scope/single use/staleness, concurrent cleanup/deletion, rollback/recovery, in-flight fencing, bounded task overlap and complete-ledger isolated restore). Frontend lint/TypeScript/production build, backend source/tools/tests TypeScript/build, Prisma validation/migration status/schema comparison and Git diff checks passed. Local retention command was verified only in dry-run mode. Existing Prisma/pg deprecation warning remains non-failing.

### Final backend review and stabilization - 30 November 2026

- Reviewed approved backend contracts/requirements and the existing implementation. Completed missing A08/A09 own-profile/photo, L01 dashboard and L10 private preview plus explicit non-visual BFF handlers; no UI or product scope change.
- Corrected post-lock session expiry and invitation revocation checks, persistent sanitized sign-in/out audit events, concurrent image-cleanup lease/completion fencing, bounded concurrent view-counter waits, unsupported parser encoding status and two moderation error-contract mismatches. Profile photos use separate server-generated scope with verified content/metadata and recoverable cleanup; current images remain unchanged on provider failure.
- Added additive migration 20261130010000_backend_stabilization. Verified all migrations with real Prisma deploy/redeploy, empty schema comparison and pg_dump/pg_restore into two fresh random local test databases, removed after checks. Applied only to confirmed prime_haven_dev after the existing guarded backup procedure; twelve migrations current. No reset, retained-record anonymisation/deletion, live email/media operation, staging, commit or deployment.
- Local full regression suite: 97/97 passed, including real built Next BFF checks, mocked providers, privacy replay and new security/concurrency regressions. Backend source/tools/tests TypeScript/build, frontend lint/TypeScript/build, Prisma validation/schema comparison and Git diff checks passed. This is local implementation evidence, not owner acceptance or provider/load certification.
- Prisma/pg warning traces to upstream parallel relation queries in an interactive transaction (Prisma issue 30925); installed pg remains 8.x, with no suppressed warning or dependency patch. R-029 records the default Vercel upload-body conflict and larger-body beta plan requirements. Production transport/provider checks, shared abuse controls, least-privilege credentials, independent privacy-ledger coverage and authorized cleanup remain operational gates. The owner cancelled the former Figma-first prerequisite for frontend work.

## 2. ID reconciliation and phase ownership

Keep these approved task meanings:

| Canonical ID | Meaning | Retired conversation alias |
|---|---|---|
| PH-DESIGN-001 | Domain and physical database design: DOC-06/07 together | Earlier domain-only PH-DESIGN-001 plus physical-design PH-DESIGN-002 |
| PH-DESIGN-002 | API contracts | Never use for physical database design again |
| PH-DESIGN-003 | Business workflows | Earlier proposed Prisma-schema PH-DESIGN-003 is retired |
| PH-DESIGN-004 | Security design | Security contracts and threat/negative-test planning |
| PH-DATA-001 | Future domain Prisma schema and forward migration implementation | New unambiguous implementation task; not authorized by this update |

Original DOC-03 used ten phases; DOC-05 used eight. The eight phases below are canonical. Earlier Phase 5/6 listing/admin work maps to phase 4 backend and phase 5 portals; earlier Phase 7 public work maps to phases 4/5; earlier Phase 8 inquiries maps to phases 4/5; earlier Phase 9 quality maps to phase 7; earlier Phase 10 release maps to phase 8. Git preserves the earlier tracked roadmaps; maintain this reconciliation in place.

## 3. Canonical phases and tasks

### Phase 1 - Scope and architecture

Approved REV-001 through REV-038, FRS v1.3 and retained stack/BFF. Audit complete; owner review of synchronized documents pending. No new product decisions are manufactured from routine engineering work.

### Phase 2 - Existing foundation completion and deployment validation

| Task | Dependencies | Bounded deliverables and acceptance evidence |
|---|---|---|
| PH-SETUP-001 | Existing frontend/repository inspection | Verify local App Router/layouts/dynamic property smoke route, SSR/metadata, build/env handling; when authorized deploy Vercel natively, record URL/date/provider limits and secret-output review. Do not claim complete from scaffold. |
| PH-SETUP-002 | Existing backend inspection | Task 01: Vercel Express entry and separate backend project foundation, retaining local listener. When authorized deploy Vercel Hobby and record plan/region/cold starts/HTTPS/function tracing. Distinguish liveness from readiness. |
| PH-SETUP-003 | Existing Prisma/migration inspection | Task 01: pooled Neon runtime and direct explicit migration URL, preserving local PostgreSQL/schema history. Later verify Neon connectivity/locks, migration history, connection limits and safe repeatable commands; independent backup/restore procedure. Preserve applied empty migration. |
| PH-SETUP-004 | DEC-027, PH-DESIGN-002, PH-DESIGN-004 | Implement bounded Next.js BFF routes/server-only transport and error propagation; verify credential/cookie handling, origins, hostile requests and direct Express authorization. No generic proxy. |

Local design can continue while deployment gates remain pending. Do not require paid/custom-domain deployment to finish domain planning; verify actual provider feasibility before release. No purchases without approval.

### Phase 3 - Detailed design

| Task | Dependencies | Deliverables / acceptance |
|---|---|---|
| PH-DESIGN-001 | FRS v1.3 and REV record | Review DOC-06/07 entities, partial Drafts, lifecycle/ownership, simple notifications, privacy, constraints/indexes and planned concurrency evidence; no revisions/unread/visitor markers/counters. Owner accepts documentation separately from implementation. |
| PH-DESIGN-002 | Reviewed PH-DESIGN-001 | API endpoint/method/schema/error/pagination contracts for all FRS route groups. Include current-owner inquiry access, private preview, duplication without images, manual retry, conditional Draft/submission validation and safe public projections. Map every route to role and acceptance tests. |
| PH-DESIGN-003 | PH-DESIGN-001, PH-DESIGN-002 | Reuse DOC-06/07 workflows; specify atomic operations, stale requests, reassignment/deactivation, inquiry transitions, safe upload/remove/cleanup, manual notification retry/uncertain results, anonymisation/verified deletion and cache invalidation. No separate revision system. |
| PH-DESIGN-004 | DEC-027, PH-DESIGN-002, PH-DESIGN-003 | Cookie/CSRF/origin/forwarding contract, session expiry/revocation, reset/invitation atomicity, rate limits/proxy trust, safe uploads, least privilege, PII/backup recovery, threat scenarios and negative tests. |

Next proposed bounded task: PH-DESIGN-002 after review/acceptance of this synchronization. Complete relevant workflow/security gates before domain implementation; do not start these tasks automatically.

### Phase 4 - Backend implementation

All tasks require their reviewed contracts and focused test/evidence plan. These are planned, not started by this documentation change.

| Task | Dependencies | Scope / acceptance focus |
|---|---|---|
| PH-BE-001 | Reviewed API/security conventions; setup foundations | Reuse foundation; consistent validation/errors/logging/env/database access; no PII/secrets; readiness distinguishes dependencies. |
| PH-DATA-001 | Accepted PH-DESIGN-001 through 004; PH-SETUP-003 | Implement reviewed Prisma domain models and forward migration; inspect SQL/FKs/checks/indexes, safe Draft nullability, uniqueness, deletion/retention and privileges; verify relevant constraints/concurrency on actual PostgreSQL. Never rewrite applied migration. |
| PH-AUTH-001 | PH-BE-001, PH-DATA-001, transport/security contract | Secure bootstrap/invitation, self-service reset/change, sign-in/lockout/logout/current-user, opaque sessions, role/ownership. Prove 12h/7d expiry, immediate revocation, atomic token use and last-active-admin concurrency. |
| PH-LIST-001 | PH-AUTH-001, PH-DATA-001 | Conditional fields/manual Drafts, reference/slug, complete edited-content review, image captions/alt/upload ownership and cleanup, allowed transitions, duplicate without images and eligible deletion. Prove stale-write, gallery/cover and edit-submit races. |
| PH-AGENT-001 | PH-LIST-001, PH-AUTH-001 | Own dashboard/listing/profile and current-owner inquiry operations; preview/private resource isolation. |
| PH-ADMIN-001 | PH-LIST-001, PH-AUTH-001 | Moderation by submittedAt, agent-only property content edits (REV-039), Verified, global six-Featured cap, reassignment, normal/emergency deactivation, archive, contact/social/amenity settings and audit. Verify concurrency and no reassignment approval requirement. |
| PH-PUBLIC-001 | PH-LIST-001, admin visibility rules | Eligible public search/detail/direct-ID/similar/Featured/settings/sitemap projections, filters/all amenities/stable pagination, privacy/cache rules, generic unavailable pages and approximate atomic views. |
| PH-INQ-001 | PH-AUTH-001, PH-LIST-001, workflow/privacy design | Required contact/consent, normalization/anti-spam/duplicate guard, general/viewing inquiries, transitions/notes, per-recipient persisted email/admin retry, current-owner access, 24-month anonymisation/verified deletion. Persist during outage; prove cleanup/send/reassignment races. |

### Phase 5 - Frontend implementation

| Task | Dependencies | Scope / acceptance focus |
|---|---|---|
| PH-FE-001 | Reviewed API/transport; existing Next scaffold | Public/agent/admin layouts/navigation and simple reusable UI; responsive accessible states and correct server/client boundaries. No unnecessary design-system abstraction. |
| PH-AUTH-002 | PH-AUTH-001, PH-FE-001, PH-SETUP-004 | Sign-in/invitation/self-service reset/change/session navigation; expiry and server access checks. |
| PH-PUBLIC-002 | PH-PUBLIC-001, PH-FE-001 | All public pages/gallery/captions/alt/lightbox, URL search, local favourites/clear filters, WhatsApp/share, similar listings, SSR/metadata/canonical/JSON-LD/sitemap/robots and concept notice. |
| PH-AGENT-002 | PH-AGENT-001, PH-AUTH-002, PH-FE-001 | Own dashboard/manual Drafts/conditional forms, unsaved warning, preview, complete public-edit submit, duplicate without images, uploader/profile/status/inquiry UI. |
| PH-ADMIN-002 | PH-ADMIN-001, PH-INQ-001, PH-AUTH-002 | Review, account/reassignment/emergency actions, Verified/Featured, inquiry oversight/manual retry, limited settings and audit viewer; no CSV/banner/admin reset. |
| PH-INQ-002 | PH-INQ-001, PH-FE-001 | General/viewing forms, required email/consent, success/failure states, staff statuses/notes, close/reopen/agreement; no unread tracking or booking. |

**1 December 2026 — bounded PH-AUTH-002 invitation implementation:** `/activate` now reuses the staff authentication layout and existing A06 BFF acceptance contract, with password confirmation/policy validation, visibility controls, loading/error/invalid-link/success states and redirect to sign-in. The guarded `agent:invite:local` terminal command requires a confirmed loopback development database/origin and authenticated Administrator, reuses ETag-protected invitation replacement and prints the link only to the interactive terminal while recording email delivery as FAILED. No new public endpoint, schema change, email send or automatic activation/login was added. Verification: frontend lint/TypeScript/production build, backend source build/tools type checks, **48/48** authentication tests, **2/2** frontend password-policy tests and a focused **1/1** built BFF/page check passed. Tests use isolated temporary PostgreSQL schemas and mocked email; the interactive command was not run. Existing Prisma/pg parallel-query deprecation remains non-failing. Browser visual inspection, owner acceptance and deployment are separate; remaining PH-AUTH-002 password recovery/change UI is outside this task.

**3 December 2026 — bounded PH-ADMIN-002 property review frontend:** `/admin/properties`, `/admin/review-queue` and `/admin/properties/{id}` use M01/M02/M04 with existing role-gated layout and BFF. The queue fixes Pending Review and oldest submission ordering; moderation sends the current ETag and confines approval/rejection controls to pending records. Assigned agent names come from existing U03 reads because PrivateProperty exposes only `ownerId`. No backend contract, image provider or publication rule changed. Frontend tests **7/7**, lint, TypeScript and production build passed; backend full suite **113/113**, source/tools type checks and build passed, including submission, rejection/approval, stale/role/visibility checks. The dates column has a minimum width, aligned labels and only relevant dates for narrow layouts. The existing Prisma/pg deprecation remains non-failing. Browser visual and interaction testing, owner acceptance and deployment remain separate. PH-ADMIN-002 still includes other frontend actions outside this bounded slice.

### Phase 6 - Full-stack integration

Use task ID PH-INT-001. Depends on relevant phase 4/5 tasks. Verify BFF/auth/cookies/CSRF, all portal boundaries, image and inquiry failure handling, ownership transfer, visibility/cache/metadata consistency and complete edit-review flows. Record deployed integration separately from local checks.

### Phase 7 - Quality and security

| Task | Scope / exit evidence |
|---|---|
| PH-TEST-001 | Validation/search unit tests, API/ownership/workflow/privacy/concurrency integration tests, frontend components and search-to-inquiry/create-submit-approve E2E; requirement references and actual results. |
| PH-SEC-001 | Session/CSRF/direct Express access, authorization/stale requests, upload actual-content/ownership, rate limits, secrets/dependencies, audit/PII and recovery checks. CORS only for separately approved direct consumers. |
| PH-TEST-002 | Mobile 360px/slow network, keyboard/screen reader/WCAG target, reproducible FRS performance/SEO thresholds, error/storage failures and independent backup restore drill. |

Tasks depend on the relevant implementation, but focused verification belongs with each task rather than waiting until this phase. Exit: FRS acceptance evidence, no unresolved critical/high security issue, owner review.

### Phase 8 - Release and portfolio

| Task | Scope / exit evidence |
|---|---|
| PH-RELEASE-001 | Authorized separate Vercel Hobby projects/Neon Free configuration and deployment, verified zero-budget limits/eligibility, HTTPS/origins/env, provider credentials, reviewed forward migrations and fictional seed data. No purchase is authorized. |
| PH-RELEASE-002 | Deployed smoke/security/SEO/inquiry/email/recovery verification across all interfaces, concept notices, limitations and owner acceptance. |
| PH-RELEASE-003 | README, architecture/database diagrams, API reference, screenshots, links/demo guide, known limitations and future ideas clearly outside V1. |

## 4. Execution and completion rules

For each assigned task state ID, requirements/REV references, objective/scope/non-goals, dependencies, expected files, risks, acceptance criteria and planned checks before editing. Afterward report actual evidence, failures/blockers, diff and proposed Conventional Commit message. The owner accepts work; commits/pushes/deployment require authorization.

Use distinct states: planned, prepared for review, implemented, verified, owner-accepted, deferred or blocked with evidence. A written mitigation/test plan is not a passed test. Whole-project completion requires implemented or formally deferred FRS requirements, functioning three interfaces, security/recovery/performance evidence and owner acceptance.
