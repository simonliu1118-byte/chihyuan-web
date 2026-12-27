# CY Web CYCloud Identity Deployment

> Scope: the existing CY Web portal uses canonical production CYCloud Identity. The original business D1 and Module Access remain in place; this is not a clean business-data launch.

## Runtime shape

```text
CY Web browser
  ↓ employeeNo + password (login only)
CY Web Worker
  ↓ private Service Binding `IDENTITY`
CYCloud Identity
  ↓ opaque provider session token
CY Web Worker
  ↓ HttpOnly / Secure / SameSite=Strict cookie
browser
  ↓ later requests
CY Web Worker
  ↓ CYCloud Identity session resolve / logout
CYCloud Identity
```

CY Web does not read Identity D1, copy credential verifiers, persist OTP/recovery material or keep a competing local Identity session table.

## Deployment inputs

Secrets:

- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_ACCOUNT_ID`

Resource identifiers are no longer GitHub variables (V0.21.4). The Actions runner prints every job/step `env` value in clear text before any `::add-mask::` can run, and this repository's logs are public. `scripts/resolve-deploy-runtime.mjs` runs first in the deploy and identity-audit jobs: starting from the public hostname (`admin.chihyuancm.com`) it reads, from Cloudflare, the Worker serving that hostname and its live bindings, masks every value, and only then writes them to the job environment:

- `CF_WORKER_NAME` ← Worker serving the hostname (Workers Custom Domain);
- `CF_D1_DATABASE_ID` / `CF_D1_DATABASE_NAME` ← `DB` binding and its D1 metadata;
- `CF_IDENTITY_SERVICE` / `CYID_LOOKUP_SERVICE` ← `IDENTITY` binding (production name), handed directly to the canonical resolver, which accepts production names since CYapps governance 2.3.63 and re-verifies the provider;
- `CF_IDENTITY_APPLICATION_ID` / `CF_IDENTITY_WORKSPACE_ID` ← live Worker vars, then re-verified against the production CYID provider by `resolve-production-identity.mjs`;
- optional `HR_FILES`, `CYINVOICE_RECOVERY`, and (when `CF_BACKUP_ENABLED=true`) `BACKUP_R2` / `GCS_BUCKET` ← live bindings;
- the account `workers.dev` subdomain is masked too, because `wrangler deploy` prints the Worker URL.

The live Worker is the source of truth for its own bindings: to retarget one, change it in Cloudflare first. The resolver refuses to continue when the hostname, the CY Web build markers or a required binding cannot be verified. Only on/off switches (`CF_BACKUP_ENABLED`, `CF_BACKUP_SCHEDULE_ENABLED`) remain GitHub variables.

Resolution:

- `CF_IDENTITY_SERVICE` → canonical development lookup seed; the verified production resolver output becomes the private `IDENTITY` Service Binding target on every real deployment;
- `CF_IDENTITY_APPLICATION_ID` → Worker runtime `IDENTITY_APPLICATION_ID`;
- `CF_IDENTITY_WORKSPACE_ID` → Worker runtime `IDENTITY_WORKSPACE_ID`.
- `IDENTITY_RESOLVE_CACHE_SECONDS` is fixed at `30` in the deployment template (user-approved 2026-11-03, CYID standard §11 short-lived server cache). A successful Session resolve is reused for at most 30 s and never past the Session expiry; this site's logout drops it at once. Disable, role change or logout elsewhere takes effect within 30 s. Absent or `0` (tests, local) asks the provider on every request.

Real Workspace IDs, service targets and Cloudflare resource IDs remain deployment-environment data and are not committed to Public source.

## Deployment source path

- `wrangler.deploy.template.jsonc`
- `scripts/resolve-deploy-runtime.mjs`
- `scripts/resolve-production-identity.mjs`
- `scripts/audit-account-portal.mjs`
- `scripts/render-deploy-config.mjs`
- `scripts/validate-deploy-config.mjs`
- `.github/workflows/development-deploy.yml`

Generated `wrangler.*.generated.jsonc` files are ephemeral and ignored by Git.

## PR validation gate

Relevant pull requests:

1. validate the template renderer with synthetic values;
2. render a CI-only Wrangler config;
3. apply all forward migrations to local D1;
4. run the Cloudflare Vite production build;
5. locate Vite's generated deployment `wrangler.json`;
6. run `wrangler deploy --dry-run` against that output.

Pull-request validation never receives real Workspace IDs, Identity service targets or protected deployment credentials. It also tests the production resolver/audit against the current canonical CYapps guard with synthetic provider responses.

## Existing portal deployment gate

The existing portal deployment uses the protected GitHub `development` Environment. Authorized releases have two supported entrypoints: `workflow_dispatch` from **main** with operation **deploy-development**, or a `push` to the exact `deploy/cyweb-development` branch (restored 2026-11-08 for ChatGPT/Claude GitHub Connector deployment). Both paths require the event and checkout commit to be identical to current reviewed **main** before any remote migration. Publishing an old branch commit is rejected.

Normal pushes to `main`, branch creation alone, or merging a PR never automatically deploy. After the relevant PR checks and merge, Work can publish when instructed:

```bash
gh workflow run development-deploy.yml --ref main -f operation=deploy-development
```

GitHub UI: Actions → **CY Web Deploy** → Run workflow → Branch **main** → operation **deploy-development**. The `audit-identity` operation is read-only and does not publish. Dispatching again republishes the same source.

ChatGPT/Claude alternative: read the latest full `main` commit SHA, then use the GitHub Connector `update_ref` on `deploy/cyweb-development` with that SHA and `force=false`. A genuine fast-forward push starts the same `CY Web Deploy` workflow; a no-op to an unchanged SHA creates no new run. The release branch is a long-lived pointer to reviewed main, not a separate development line; never commit directly to it or force-update it. The `rotate-recovery`, `audit-identity`, and `audit-backup` operations remain main-dispatch-only.

After release-branch push, find the new `push` run on the exact SHA, ensure both `validate-deployment-contract` and `deploy-development` pass, and confirm canonical and workers.dev `/api/health` report expected version, sourceCommit and database=ok. If a deployed UI must be reverted, make a reviewed revert commit on main and fast-forward the release branch to that new commit. D1 migrations do not automatically roll back. If the release branch is already at current main, use the manual main dispatch for republishing the identical SHA.

All real deployments share the fixed `cyweb-production` lock with `cancel-in-progress: false`. PR validation may cancel older validation, while identity audits have a separate lock. Immediately before remote migration the source guard fetches current main and requires the event SHA, the checkout and current main to be the same commit. If main advances while a run waits, the run stops; dispatch again from main or fast-forward the release branch for the newly reviewed main. GitHub concurrency does not lock a manual Dashboard deployment or a separate Cloudflare Builds writer.

After the run, `/api/health` at both entry points must report the new `version`, the main commit as `sourceCommit` and `database: ok`. Confirm the run's source SHA, successful `validate-deployment-contract` **and** `deploy-development` jobs, plus the existing health, schedule, invalid-session and production portal checks. A green PR or skipped deploy is not deployment evidence:

```bash
gh run list --workflow development-deploy.yml --branch main --event workflow_dispatch --limit 5
gh run view <RUN_ID> --json status,conclusion,jobs,url
```

The historical GitHub `development` Environment still supplies the existing settings; this change does not require creating another environment, Worker, database or Secret. Web publication does not create a tag or GitHub Release.

The workflow:

1. validates required Cloudflare/Identity inputs;
2. resolves canonical production Identity while verifying the original Worker/business D1, Workspace and core App;
3. renders an ephemeral config for the existing Worker;
4. verifies the current reviewed main source and applies only forward migrations to the original business D1;
5. builds and deploys the original Worker/assets;
6. verifies exact source/consumer/D1 health and invalid-session rejection with cookie clearing at both entry points;
7. requires the original canonical strict production portal guard to pass;
8. removes generated input config.

The explicit deploy signal updates the existing portal. It does not provision a second Worker, switch the business D1, change Module Access or authorize cleanup of existing business/test data.

## Browser acceptance

### HTTPS entry and static assets

Public HTTP requests receive a 308 redirect to the same host, path and query over
HTTPS before any request body, Identity, D1 or assets binding is accessed.
HTTPS responses from the Worker receive `Strict-Transport-Security:
max-age=31536000`, without `includeSubDomains` or `preload`. The loopback hosts
`localhost`, `127.0.0.1` and `[::1]` retain local HTTP development and do not set HSTS.
Forwarded headers do not override the request URL's transport or redirect host.

Both the deployment template and local configuration route **all** requests
through the Worker, then serve frontend files and SPA routes with the `ASSETS`
binding. `/api/*` retains JSON routing and never falls through to SPA HTML.
This closes the previous static-asset bypass; static requests now invoke the
Worker before asset delivery, while asset response headers/cache behavior remain.
Account for those Worker invocations when reviewing usage.

After the exact source/consumer/D1 health gate, deployment runs
`scripts/verify-secure-entry.mjs` against the canonical host and workers.dev. It
checks HTTP-to-HTTPS redirects, HTTPS HTML HSTS and a real same-origin built JS
asset's redirects/HSTS. The bounded observation accepts propagation within the
same run; a failed check stops the run without automatically redeploying. The
check sends no credentials and does not change the parent Zone's HTTPS/TLS settings.

After deployment verify:

```text
POST /api/auth/login
GET  /api/auth/me
POST /api/auth/logout
```

Acceptance requires:

- valid CYCloud Identity credentials create a provider session;
- CY Web stores only the opaque session token in an HttpOnly/Secure/SameSite=Strict cookie;
- `/api/auth/me` asks CYCloud Identity to re-resolve current authority;
- Identity disabled/revoked/expired state invalidates later requests;
- logout revokes the provider session before clearing the browser cookie;
- Workspace authority resolves to `SUPER_ADMIN / ADMIN / USER` plus the separate `isIdentityAdmin` capability;
- CY Web core entry remains mandatory for every valid Employee/User while App Access is enforced by CYID;
- invalid credentials, Application Access denial, rate limit and provider outage map to stable CY Web errors.

Real credentials, session tokens and runtime identifiers must not be committed to source or CI fixtures.

## Migration note

`0003_identity_web_sessions.sql` records the historical temporary bridge schema. `0004_remove_local_identity_sessions.sql` removes that table after the CYCloud Identity cutover. Forward migration history is retained rather than rewriting an already-applied migration.


## Account portal authority read-only audit

CYACCweb first-login handoff 2026-10-15 requires the configured CYID production
`ACCOUNT_PORTAL_URL` to reach the same verified authority and Workspace as CYACC.
A working CYWEB development login is not evidence of production readiness.

The existing `development-deploy.yml` supports `workflow_dispatch` operation
`audit-identity` on main (the former `audit/cyweb-identity` push trigger was retired
on 2026-11-03). It uses the existing protected environment and credentials; PR
validation never gets those credentials. The audit operation cannot enter
`deploy-development`. No remote Worker is created.

`audit-account-portal.mjs` imports the current CYapps production resolver and strict
portal verifier from a separate temporary checkout (not a second contract mirror).
The configured development Identity target is first verified as development; the
canonical resolver then checks its production counterpart's actual runtime metadata.
A name suffix alone never establishes the authority. The script also reads the
production D1 metadata, checks provider DB separation, resolves the managed portal
domain's single Worker, verifies its business D1 metadata without reading rows,
and repeats canonical strict readiness. Resource drift fails closed.

All network operations are bounded GETs with redirects rejected. Authorization
headers are allowed only at the fixed Cloudflare account API; portal health receives
no credential. No D1 query/SQL, login/Session creation, Email, deployment, settings
write, migration, IAM or Secret operation exists. The allowlisted report and step
summary contain only check time, booleans, normalized consumer version/environment
and stable failure codes; raw settings and real identifiers are never artifacts.

The report explicitly distinguishes (1) the current portal Worker equals the
configured development deployment target, (2) its business D1 equals the configured
development business D1, and (3) its Identity target equals the canonical production
provider. This is a read-only observation, not permission to combine those scopes.
The formal account address previously served development. The later explicit
full-module approval and existing-resource rollout are documented below.
Keep the normal CYACC production authority untouched.

Local regression (set the path to a current read-only CYapps checkout):

```sh
CYAPPS_SOURCE_ROOT=/path/to/CYapps node --test scripts/audit-account-portal.test.mjs
```

After the live audit, record its run/time and non-sensitive conclusions in root
TODO, together with any remaining concrete rollout gate. CYACC must rerun its
canonical protected `resolve-cyid-production-runtime.mjs --require-account-portal`
after a verified correction. CI and a green read-only audit job do not mean that
`productionPortalReady` is true: inspect the allowlisted result. Actual first-login
Email/browser acceptance remains separate.


### Observed account portal topology — 2026-10-15

PR #152 (accepted source f13f4772, merge 9b3fbb51) added the GET-only audit.
Protected push run `38693835413`, checked at `2026-10-15T06:41:22.615Z`
(14:41:22 Asia/Taipei), completed validation and audit; deploy-development was
skipped. `mutationPerformed=false`.

The configured production provider and isolated Identity D1 metadata verified.
The managed portal domain resolves to the same Worker and business D1 used by
CYWEB's existing development deployment. At that audit time its IDENTITY binding pointed to the
configured development provider. Workspace, core application, consumer 1.0.4 and
health matched; canonical strict readiness was **false**, with
`CYWEB_PRODUCTION_AUTHORITY_MISMATCH`.

### Approved single-portal rollout — 2026-10-15 17:09 Asia/Taipei

The user explicitly approved opening all existing modules and will restrict other
employees with the existing Module Access. The earlier account-only proposal is
not adopted: no mode flag, hidden module renderer, second login site or new Worker.
The existing business D1, module grants and synthetic fixtures remain; no grants,
Identity authority rows, credentials, business data or financial data are migrated
or cleaned by this Identity binding correction.

The same deployment workflow now runs `resolve-production-identity.mjs` before
rendering every real deployment. It uses the current canonical production resolver
and existing GET-only topology audit. The original protected `CF_IDENTITY_SERVICE`
value remains the canonical lookup seed (`CYID_LOOKUP_SERVICE`), not the final
binding authority. The resolver verifies the current domain is the configured
Worker/business D1; Workspace/core App/health must match. Only the explicitly
approved sole authority mismatch, or an already-correct production portal, can
proceed. It injects only the verified production Identity service/core App/Workspace
into this run's GITHUB_ENV. It never changes the Worker, D1, grants or provider.
This happens on every later deployment, preventing a silent development rebind.

The established GitHub environment/operation/ref names containing `development`
are historical execution labels, not proof of the deployed Identity authority.
They continue to use the same existing credentials and resource targets. No new
production/test Worker or IAM is provisioned. The post-deployment
`audit-account-portal.mjs --require-production` must pass the actual canonical
strict portal guard. A log label alone is not readiness evidence.

First-login completion still requires explicit verified/password-changed/relogin
acknowledgments and no normal provider Session. Negative response tests cover
partial/false success, unexpected Session, expired/missing ticket and outage.
They do not replace the colleague's actual Email/new-password/browser readback.
No real credential or Email is reissued during deployment.

### CYACCweb handback — verified 2026-10-15 17:24:39 Asia/Taipei

The CYWEB correction is deployed and the original canonical strict portal guard
passes. [PR #154](https://github.com/simonliu1118-byte/chihyuan-web/pull/154)
accepted head `70e6e9862b60e290ce0e9fb4125a6827a1840fb5` passed Governance
`38712073846`, Runtime `38712073567` (all four jobs), and deployment contract
`38712073611`; PR deployment was skipped. Main merge:
`9a76a1ac1337c82aa1db3c046edf48448feea64c`.

[Actual deployment run 38712562070](https://github.com/simonliu1118-byte/chihyuan-web/actions/runs/38712562070)
advanced the original deployment ref without force, using commit
`0be73dd96d81421f54f11f1e177f7365128f1bfb` with the previous deployment and reviewed
main as parents. Its tree `4ca0d9ba876f0acb9acc10d255469e7d7ca34f74` exactly matches
reviewed main. No new migration was applied. Both entry points returned source
0.7.26 / consumer 1.0.4 / this exact deployment commit / D1 ok within 1527ms.
The fallback initially returned the prior source and became current on the next
bounded observation; no redeployment was performed. Both invalid-session checks
returned the expected rejection and cleared the Web cookie.

The post-deployment audit at `2026-10-15T09:24:39.512Z` confirmed:

| Check | Observed result |
| --- | --- |
| Original configured Worker / business D1 | Both retained and verified |
| Development Identity binding | false |
| Canonical production Identity binding | true |
| Provider environment | production |
| Production provider / separate Identity D1 metadata | Verified |
| Workspace / core application / consumer / health | Match; consumer 1.0.4 |
| Original canonical strict production portal guard | productionPortalReady=true; failureCode=null |

The audit report's `mutationPerformed=false` describes the GET-only inspection,
not the enclosing run: the existing Worker was deployed before that inspection.
No provider authority, credentials, Module Access, IAM, business rows, accounting
D1 or CYInvoice source were changed by this work. Existing business/test data were
retained; a clean business-data release remains a separate pending step.

CYACCweb can now rerun its unchanged canonical
`resolve-cyid-production-runtime.mjs --require-account-portal` in its own protected
runner. Reconcile Draft #435 with current CYapps main before proceeding; this
CYWEB work does not merge that draft or deploy the accounting application. Do not
relax the strict guard or switch CYACC to development Identity.

Actual Email/initial-password/permanent-password/relogin/CYACC acceptance remains
pending. The colleague's report is compatible with the previous authority
mismatch, but no account-specific request/readback proves its entire root cause.
Confirm the formal account state before deciding whether reissue is needed; the
Web binding correction does not copy a password set in the old development
provider into production. No real Email or password was reissued in this work.
CYInvoice's separate provider/workline and other consumers' real logins were not
changed or accepted by this deployment. Root TODO remains the only progress list.

## Backup configuration and activation procedure

Use the original business D1 and the existing tiered backup implementation. These
inputs belong to the protected deployment Environment; actual bucket names and
credentials stay outside Public source:

| Input | Scope | Initial activation |
| --- | --- | --- |
| `CF_BACKUP_R2_BUCKET` | Environment variable | Confirm CY Web ownership and lifecycle of the selected existing bucket |
| `GCS_BUCKET` | Environment variable | Confirm the approved GCS bucket and retention/IAM configuration |
| `GCS_SERVICE_ACCOUNT_JSON` | Environment Secret | Bucket-scoped object create/get/list/delete access; passed to the runtime through the existing protected secrets-file step |
| `CF_BACKUP_ENABLED` | Environment variable | `true` only when the targets and credential are ready |
| `CF_BACKUP_SCHEDULE_ENABLED` | Environment variable | Keep `false` for initial manual backup/recovery acceptance |

The deploy renderer validates required targets; the credential renderer validates
the service-account key structure and writes only a protected temporary file.
These checks do not prove real GCS IAM access. Use the existing SUPER_ADMIN
manual backup operation after an authorized publication to verify one logical
backup with matching, read-back-verified R2 and GCS copies. Do not reuse another
App's backup objects or assume a similarly named empty bucket has the right owner.

The normal Super Admin backup page now exposes **驗證隔離還原** when the server
has a fixed `RECOVERY_DB` binding and the selected event has a verified provider.
Choose **GCS** for the off-cloud recovery acceptance, review time/version/count,
check the source-review checkbox and type the displayed confirmation phrase.
The production route accepts only this fixed isolated empty target, never a
client database ID or primary-database replacement. It uses the existing
SUPER_ADMIN checks, explicit source/target confirmation, verified safety backup,
integrity/reconciliation and Audit; never deploy the acceptance Worker as a
production shortcut or point the target at the live D1.

After the real provider and isolated recovery evidence is recorded, enable the
separate backup schedule. Every scheduled job runs inside the single `*/5 * * * *` CY Web cron (V0.9.86):
the catalog at UTC 19:00 and the opt-in backup in steps from UTC 19:30 to 21:55 except 20:00 (Taiwan 03:30–05:55); the backup adds no cron trigger. The backup schedule was enabled on 2026-11-03. Application retention remains R2 30 days
and GCS 182 days, with GCS scheduled Wednesday/Sunday Taiwan time. Current rollout
state and missing inputs belong in root TODO.


## HTTPS release checkpoint — 2026-10-17

HTTPS [#180](https://github.com/simonliu1118-byte/chihyuan-web/pull/180) and
publication guard [#178](https://github.com/simonliu1118-byte/chihyuan-web/pull/178)
are merged. After explicit user authorization, main dispatch operation
`deploy-development` [39008172352](https://github.com/simonliu1118-byte/chihyuan-web/actions/runs/39008172352)
completed successfully at **2026-10-17 13:59:43 Asia/Taipei**. Deployed source:
`f70cc561d1f373a93381eb93a0ab59103371af9b`, app **0.8.2**, consumer **1.0.5**.

The run passed the current-main source guard, schedule, both exact health checks,
HTTP redirect and HTTPS HTML/built JS MIME/HSTS checks, both invalid-session
rejection/cookie-clearing checks, and the canonical production portal authority
gate. Cloudflare metadata read-back confirmed one active version at 100% traffic
with the original business D1 and Identity bindings. No new migration or backup
activation was introduced.

Independent HTTPS checks also passed for both origins, including real frontend
assets, API JSON404 and invalid-session rejection. The cloud workspace proxy
closed plain HTTP sockets; its additional full transport probe failed at that
network boundary. HTTP redirect acceptance uses the successful GitHub runner
step above; repository checks were kept intact. Real-account Email verification,
recovery and backup/restore acceptance remain separate pending work in TODO.


## Phase D schedule comparison with CYACC

CYACC's accepted Phase D rollout is the operational reference: R2 daily at
03:30 Asia/Taipei with 30-day application retention; GCS Wednesday/Sunday at
03:30 with 182-day retention; manual and pre-restore backups request both copies.
CY Web already implements this schedule and retention in its own BackupService;
its backups, catalog and restore mappings remain application-specific.

Version 0.8.5 removes the R2 failure short-circuit: a failed R2 write is recorded
without suppressing the GCS attempt when GCS is due. Both providers still use the
same single-export bytes and independently verify their copies. A GCS-only
success is available to the existing verified-reader fallback; it does not satisfy
the double-provider pre-restore safety requirement. On an ordinary R2-only day,
an R2 failure does not create an unplanned GCS copy.

Before activation, confirm the dedicated CY Web GCS bucket, bucket-scoped service
account and protected inputs above. An existing non-public bucket screenshot is
useful ownership evidence, not an IAM, lifecycle or credential test. Keep GCS
lifecycle deletion longer than 182 days, including any earlier-matching rule;
keep R2 lifecycle longer than 30 days. The 45-day R2 lifecycle previously read
back meets that condition. Soft-delete settings alone do not establish retention.

The current portable exporter is bounded to 500 total durable rows and 5 MiB.
Exceeding either limit fails closed; check capacity against the actual source
before scheduling and do not truncate data or remove Audit rows to fit. Initial
paired copy verification and isolated restore remain activation prerequisites.
CYACC's prior 14-run Phase C proof and production GCS restore are its own evidence;
they do not constitute CY Web backup/restore acceptance. The production recovery
entrypoint gap above remains explicit.


### Read-only protected GCS configuration check

After adding the Web service-account JSON Secret and GCS bucket variable to the
existing deployment Environment, Work can test them without deploying or enabling
backup: dispatch `development-deploy.yml` from **main**, operation **audit-backup**.
The audit is a separate main-only job; it cannot enter the deployment job or access
Cloudflare credentials. It validates the JSON/RSA format and uses the existing
GCS provider JWT flow to call bucket `iam/testPermissions` for object create/get/
list/delete. No object content is read, no object is written/deleted, no SQL runs,
and no schedules or Worker settings change.

The report contains binding-presence booleans, `gcsAccessVerified`,
`manualConfigurationReady`, backup/schedule opt-in booleans and stable codes only.
`gcsAccessVerified=true` confirms this credential's required bucket permissions;
it does not prove a paired backup, restore or enabled schedule. Missing R2 or
manual-backup inputs remain visible even when the GCS check passes. Protected
credential files are mode0600 in a private temporary folder and removed in finally.

Resolved bucket inputs cross a reusable-workflow Secret boundary before use, so
GitHub runner env summaries mask resource identifiers as well as the JSON Secret.
The input-resolution job emits no values into shell scripts or logs.

- V0.33.47 商品照片：選用的私有 R2 綁定 `ITEM_FILES`（與 `HR_FILES` 分開）。部署流程不會建立 bucket：先在 Cloudflare 建好 bucket 並綁定到正式 Worker，之後 `resolve-deploy-runtime.mjs` 會從 live bindings 讀到 `CF_ITEM_FILES_R2_BUCKET`，`render-deploy-config.mjs` 再把同一個綁定帶進每次部署；未綁定時商品照片上傳回 503，其他功能不受影響。
