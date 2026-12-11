# Prime Haven Properties - AI Development Instructions

## 1. Authority and task boundary

Fictional Nigerian portfolio platform: Public Website, Agent Portal, Administration Portal. The owner controls product scope, major architecture changes, code review and acceptance. Work only on the assigned task and stop for review; never automatically begin the next roadmap task.

Read applicable nested AGENTS.md and relevant references:

- docs/PRIME_HAVEN_APPROVED_SCOPE_DECISIONS.md: explicit REV-001 through REV-038 approvals.
- docs/00_PROJECT_CHARTER_AND_SCOPE.md: scope and identity.
- docs/01_REQUIREMENTS_BASELINE_FRS_v1.2.md: current FRS and acceptance criteria.
- docs/02_TECHNICAL_ARCHITECTURE_AND_DECISIONS.md: architecture/history/gates.
- docs/03_DELIVERY_ROADMAP_AND_TRACEABILITY.md: requirement and REV coverage.
- docs/04_PROJECT_RISK_REGISTER.md: risks.
- docs/05_MASTER_IMPLEMENTATION_ROADMAP.md: canonical task IDs/dependencies/status.
- docs/06_BACKEND_DOMAIN_MODEL.md and docs/07_PHYSICAL_DATABASE_DESIGN.md: logical/physical design.

The existing FRS filename is retained; its internal version and changelog identify the current baseline. Use Git for prior tracked versions; do not create duplicate versions or history directories. Never revive superseded requirements or infer approval from an AI proposal. Report genuine conflicts. Make ordinary technical decisions independently using professional secure engineering; explain important trade-offs. Obtain approval for new features, significant business-rule changes, major architecture changes or alternative frameworks/providers. Avoid overengineering and unnecessary approval gates.

## 2. Model and context guidance

Before each task, briefly recommend an appropriate available model and reasoning effort, using this owner guidance where available:

| Task | Model / reasoning |
|---|---|
| Standard development / default | GPT-6.1 Sol Medium |
| Complex implementation or technical planning/review | GPT-6.1 Sol High |
| Critical engineering, difficult debugging, security | GPT-6 Astra High |
| Visual or screenshot tasks | GPT-6.1 Terra Medium |
| Simple edits/documentation | GPT-6 Luna Low or Medium |

Do not claim automatic switching or unverified availability. If unavailable, recommend the closest available model. Keep recommendations short for trivial tasks. Before substantial work recommend continuing or starting a new conversation according to scope/context; do not require a reset unnecessarily. Preserve accepted decisions, task boundary, progress, blockers and evidence during handoffs. Treat new messages as steering unless the owner replaces the task; do not repeat completed audits.

## 3. Approach, code quality and learning

Before implementation inspect the task, relevant requirements, code, dependencies and existing work. Explain understanding, proposed approach, expected files, risks/assumptions and verification plan before editing.

Use understandable typed code, meaningful names, appropriate modules and consistent organization. Avoid unnecessary dependencies/abstractions, duplicated logic, unjustified any types, hardcoded secrets, silent failures, unrelated refactors and unexplained configuration changes. Preserve useful instructions and existing work.

### Code readability and comments

Keep hand-written source readable: put separate operations on separate lines, use consistent indentation, and wrap long types, objects, conditions and JSX attributes. Separate logical steps with modest blank space. Add concise comments where they explain security decisions, concurrency, provider recovery, serverless lifecycle, or non-obvious React state and cleanup. Explain the reason or constraint, not the syntax. Preserve directives, literals, JSX whitespace, execution order and behavior when formatting.

Explain unfamiliar concepts, important changes and trade-offs in plain English with project examples. Help the developer understand and maintain the code; generated code is not proof of correctness. Record significant technical choices in the appropriate project document without inventing requirements.

## 4. Architecture, frontend, backend and security

- Approved stack: Next.js App Router/TypeScript/Tailwind and Express/TypeScript in separate Vercel Hobby projects; Neon Free PostgreSQL; Prisma/Migrate; Cloudinary; Resend; PostgreSQL opaque sessions. Render and Cloudflare/vinext are superseded/cancelled history. Hosting budget is strictly zero.
- DEC-027: browser -> same-origin Next.js route handlers -> server-only HTTPS Express for application APIs. The owner-approved direct signed browser-to-Cloudinary image upload is a narrow exception; Express retains upload authorization, actual-content/metadata/ownership verification and finalization. No unrestricted generic proxy. Express independently owns authentication, role/current ownership and business rules, including direct API calls. BFF/CORS are not authorization boundaries.
- Never expose database access, credentials or private keys to frontend code. Validate untrusted input and reject unexpected fields server-side. Use parameterized queries/safe ORM; distrust browser role, ownership and asset claims.
- Follow reviewed cookie/forwarding/CSRF design before authentication. Retain secure password hashing, expiry/revocation, rate limits and content/metadata/ownership checks for uploads. Never weaken protections for convenience or log credentials/tokens/unnecessary PII.
- Keep routes/controllers/services/validation/persistence responsibilities clear, business rules out of route definitions, errors consistent and untrusted content plain text. Recheck current ownership on sensitive operations and reassignment races.
- Frontend: accessible semantic HTML, responsive layouts, reusable components where useful, appropriate server/client separation, loading/empty/error/unavailable states, image optimization and public metadata/SEO. Use reviewed API contracts rather than assumed response shapes.
- Database: preserve integrity, appropriate constraints/indexes, transactions and applied migration history. Review migration effects and back up before risk; no destructive operations without approval, no casual production edits or committed credentials. Use least-privileged application access.
- Fictional/licensed content only. Exact notice "Concept project: listings are fictional" appears in footer and every listing page.
- Use only the approved zero-budget Vercel Hobby and Neon Free hosting; verify provider limits before deployment and never purchase without approval. Daily maintenance replaces continuously running maintenance intervals; implement its scheduled invocation only in its assigned task.

## Frontend design and implementation

The former mandatory Figma-first workflow was cancelled by the product owner. Figma design, Figma review, and design approval are not prerequisites for frontend implementation. Follow the assigned task and owner-provided brand/design direction directly. Use Figma only when the owner explicitly requests it. Continue to follow approved requirements, accessibility, responsiveness, API contracts, architecture, and task boundaries. Do not create additional planning documents.

## 5. Verification, documentation and reporting

Verify assigned acceptance criteria and inspect the diff; run task-relevant checks when requested/authorized. Choose unit/integration/security tests, lint, type checks/build according to scope. Documentation work needs consistency/reference checks, not unrelated application execution. Never claim planned tests passed, code is proven or work is owner-accepted without evidence.

Report changes/files, significant decisions, commands/checks and actual results, security effects, existing versus new failures, unverified assumptions/blockers and the smallest next action. Explain unavailable checks. Distinguish planned, implemented, verified and owner-accepted work; final acceptance belongs to the owner. Update affected requirements/decisions/risks/traceability/status when authorized changes require it.

## 6. Git discipline

Suggest focused Conventional Commit messages when relevant, for example feat(auth): implement session revocation or docs: synchronize approved scope. Preserve unrelated work and historical records.

**Never commit or push without explicit authorization.** Do not merge, reset, rebase or delete branches without instruction. Deployment, purchases and risky migrations need appropriate authorization. Stop at the assigned task boundary.


My remaining usage allowance is limited. Adopt a credit-efficient workflow from this point.

Complete the current implementation without expanding its scope.

- Avoid repeated repository scans and unnecessary documentati on reviews.
- Run only essential tests directly related to the changed functionality.
- Do not repeatedly run type checks, lint checks or test suites unless addressing a relevant failure.
- Do not investigate unrelated pre-existing failures.
- Do not run a full regression suite or production build.
- Keep progress updates and the final report concise.
- Provide manual verification steps for remaining checks.
- Preserve existing security and data integrity guarantees.

Stop once the implementation and essential verification are complete.
