# Final Architecture Plan — Design Review (Review-Only)

> **Status: Review-Only.** Do **not** deploy, create cloud resources, enable billing, run migrations, modify secrets, or change the live Worker until explicitly approved.

---

## 1. Firestore Database-Level IAM Isolation

- Create a **dedicated named Firestore Standard (Native mode) database** — e.g. `wicketly-verifier-nonces` (do **not** reuse `(default)`).
- Store documents only under collection `nonces` with **document ID = `SHA-256(nonce)`** (hex, 64 chars) and minimal metadata fields:
  - `createdAt` (`timestampValue`)
  - `expiresAt` (`timestampValue`)
  - Never store raw nonces, passwords, password hashes, usernames, cookies, or secrets.
- Bind Cloud Run's runtime service account (`wicketly-verifier-runtime@<PROJECT_ID>.iam.gserviceaccount.com`) with an **IAM Condition scoped strictly to that single database ID**:
  ```bash
  gcloud projects add-iam-policy-binding <PROJECT_ID> \
    --member="serviceAccount:wicketly-verifier-runtime@<PROJECT_ID>.iam.gserviceaccount.com" \
    --role="roles/datastore.user" \
    --condition='expression=resource.name=="projects/<PROJECT_ID>/databases/wicketly-verifier-nonces",title=verifier-nonce-db-only,description=Restrict verifier service account solely to the dedicated nonce database'
  ```
- Cloud Run has **no** Cloudflare API token, **no** D1 binding, **no** access to `(default)` Firestore database, and **no** access to admin users, sessions, roles, or audit logs.

---

## 2. Exact Cloudflare WIF Trust Policy & Service-Account Permissions

- Cloudflare's `federated_credentials` binding signs OIDC tokens using the **dedicated federated issuer** (distinct from raw `oidc_tokens`):
  ```text
  https://oidc.cloudflare.com/accounts/<CLOUDFLARE_ACCOUNT_ID>/federated
  ```
- Create a GCP Workload Identity Pool & OIDC provider trusting **only** that issuer and scoping the principal to this specific Worker:
  ```bash
  gcloud iam workload-identity-pools create "cloudflare-workers-pool" \
    --project="<PROJECT_ID>" \
    --location="global" \
    --display-name="Cloudflare Workers Pool"

  gcloud iam workload-identity-pools providers create-oidc "cloudflare-cricket-worker" \
    --project="<PROJECT_ID>" \
    --location="global" \
    --workload-identity-pool="cloudflare-workers-pool" \
    --issuer-uri="https://oidc.cloudflare.com/accounts/<CLOUDFLARE_ACCOUNT_ID>/federated" \
    --attribute-mapping="google.subject=assertion.sub" \
    --attribute-condition="assertion.sub == 'worker:<WORKER_ID>' && assertion.execution == 'deployed'"
  ```
- Create a dedicated **caller** service account (zero exported JSON keys!):
  - `wicketly-worker-invoker@<PROJECT_ID>.iam.gserviceaccount.com`
  - Grant `roles/iam.workloadIdentityUser` on that service account **only** to the federated Worker principal set.
  - Grant `roles/run.invoker` on `wicketly-password-verifier` **only** to `wicketly-worker-invoker@...`.
  - Do **not** grant `allUsers` or `allAuthenticatedUsers` on Cloud Run.
- **Important:** `<WORKER_ID>` must be the actual **immutable Cloudflare Worker ID** (from Cloudflare Dashboard/API), **not** an assumed script name. Requiring `assertion.execution == 'deployed'` blocks preview deployments, local dev, and non-deployed executions. Confirm the exact emitted `sub` and `execution` claims during staging validation before finalizing the provider.

---

## 3. Exact Private Cloud Run Binding Configuration & Wrangler Compatibility

Official `wrangler.jsonc` block (saved separately in `cloudflare-worker/cricket-api-worker/wrangler.federated.example.jsonc` — **not** applied to live `wrangler.jsonc` yet):

```jsonc
"federated_credentials": [
  {
    "binding": "PASSWORD_VERIFIER_GCP",
    "provider": "gcp",
    "workload_identity_provider": "projects/<PROJECT_NUMBER>/locations/global/workloadIdentityPools/cloudflare-workers-pool/providers/cloudflare-cricket-worker",
    "service_account": "wicketly-worker-invoker@<PROJECT_ID>.iam.gserviceaccount.com",
    "target_url": "https://<SERVICE>-<HASH>-<REGION>.a.run.app"
  }
]
```

**Compatibility check performed against installed `wrangler@4.172.1`:**
- `federated_credentials` is **NOT** present in `node_modules/wrangler/config-schema.json` for `wrangler@4.172.1` (only `oidc_tokens` exists in this installed schema).
- **Deployment prerequisite:** Upgrade `wrangler` to a release whose schema includes `federated_credentials`, confirm `federated_credentials` availability (beta/GA) on your Cloudflare Workers Free account, and verify `compatibility_date` requirements before copying the block into `wrangler.jsonc`.
- `target_url` must be the exact base `*.a.run.app` origin (no trailing slash, path, port, query, fragment, tag URL, or custom domain) and must **not** be combined with `scopes` or `subject`.
- Calling `env.PASSWORD_VERIFIER_GCP.fetch(...)` keeps Google ID tokens strictly inside the Cloudflare runtime (never exposed in Worker memory) and restricts outbound calls to `target_url`.

---

## 4. Replay-Store Atomicity, Expiry Cleanup & Failure Behavior

- **Atomicity (cross-instance & restart-safe):**
  - Cloud Run uses Firestore Standard REST `POST .../documents/nonces?documentId=<sha256(nonce)>`.
  - Firestore enforces document ID uniqueness atomically across all regions/replicas/restarts:
    - `200 OK` → nonce newly reserved; request proceeds to PBKDF2.
    - `409 ALREADY_EXISTS` → duplicate/replayed nonce; immediately rejected with **`409 Conflict`** before PBKDF2 runs.
  - Worker **also** retains its own D1 `auth_verifier_nonces` table (`0004_auth_verifier_nonces.sql`) and `±30 s` timestamp skew check.
- **Safe expiry cleanup without paid TTL deletes:**
  - Because Firestore TTL policy deletes are billed (excluded from free tier), `FirestoreNonceStore` runs a **lazy, best-effort bounded cleanup** (`runQuery` for up to `10` docs where `expiresAt < now`, followed by `DELETE` per doc).
  - Runs asynchronously after reserving the current nonce (bounded to `10` deletes/call, well within the `20,000` free daily deletes and `50,000` free daily reads for low admin traffic).
  - Even if a cleanup call fails, expired docs remain harmless unless the exact 144-bit CSPRNG nonce collides (negligible) — and replay remains permanently blocked.
- **Failure behavior (strictly fail-closed):**
  - If the Metadata Server token fetch or Firestore REST call fails, times out (`2 s` abort), or returns unexpected status (`5xx`/`401`/`403`), Cloud Run returns **`503 Service Unavailable`** before PBKDF2 runs.
  - Worker maps any verifier `503`/error to `503` **without** falling back to local PBKDF2, **without** burning `admin_bootstrap_state`, and **without** incrementing `failed_login_count`.
  - Existing authenticated sessions (`GET /admin-api/auth/session`, `logout`, `/summary`, etc.) keep working uninterrupted because they use only D1 + `SHA-256`.
- **Startup safety:** Direct production entry (`src/server.ts`) **requires** `FIRESTORE_PROJECT_ID` and `FIRESTORE_DATABASE_ID` and refuses to boot with in-memory fallback unless `ALLOW_IN_MEMORY_REPLAY_FOR_LOCAL_DEV="true"` is explicitly set.

---

## 5. Rollback Strategy

- **Worker:** `npx wrangler rollback` restores the previous Worker version immediately. `src/admin-verifier-client.ts` remains backward-compatible and public cricket routes + collector are untouched.
- **Cloud Run:** `gcloud run revisions list --service wicketly-password-verifier` to route traffic to a prior revision or delete the service. Note: removing `roles/run.invoker` immediately blocks all callers at the GCP edge.
- **Firestore:** Dedicated database `wicketly-verifier-nonces` holds only ephemeral `SHA-256(nonce)` markers; deleting/resetting it never touches admin users, sessions, RBAC, audit logs, or cricket data.
- **D1:** Migration `0004_auth_verifier_nonces.sql` is purely additive (`CREATE TABLE IF NOT EXISTS`); rolling back the Worker leaves `0001`–`0003` untouched.

---

## 6. Possible Costs, Free-Tier Limitations & Cloud Run Spend Cap

**Zero cost is NOT guaranteed.** A GCP billing account is required.

| Component | Free Quota | Beyond Free / Billing Caveat |
|---|---|---|
| **Cloud Run (`run.googleapis.com`)** | `180,000` vCPU-s, `360,000` GiB-s, `2M` requests/mo | Pay-as-you-go CPU, memory, requests. Keep `--min-instances=0`, `--max-instances=1` (or small bound), `--memory=256Mi`, `--timeout=5`. |
| **Firestore Standard (dedicated DB)** | `50k` reads, `20k` writes, `20k` deletes/day, `1 GiB` storage, `10 GiB/mo` egress (note: only **1 free database per project** — verify `(default)` isn't already consuming it!) | Single-region overages: `~$0.03/100k` reads, `~$0.09/100k` writes, `~$0.01/100k` deletes, `~$0.18/GiB-mo`. **TTL policy deletes are NOT free** (avoided via lazy cleanup). |
| **Artifact Registry** | `0.5 GB` storage/mo | Old container images accumulate charges unless cleaned up. |
| **Cloud Build** | `120` min/day | Excess build minutes billed. |
| **Secret Manager** | Small free tier for active versions & accesses | Extra versions/accesses billed. |
| **Network Egress** | `1 GB/mo` NA (Cloud Run) / `10 GiB/mo` (Firestore) | Excess egress billed. |

### Cloud Run Spend Cap (`run.googleapis.com`) Caveats
- Configure a **GCP Budget Spend Cap** scoped to `run.googleapis.com` on this project (e.g., `$1`–`$5`/mo) **plus** traditional budget alerts covering all project services (Artifact Registry, Firestore, egress, Secret Manager).
- **Reporting latency:** Spend caps use accelerated gross estimated list-price tracking, but a telemetry/propagation lag (minutes) still exists — traffic can slightly overshoot the cap before enforcement propagates.
- **In-flight requests:** Already-accepted requests execute to completion and are billed; only new requests are paused (`5xx`).
- **Persistent resources:** Spend caps **do not** pause ongoing fixed/storage charges (Artifact Registry images, Firestore stored data, Secret Manager active versions, or `--min-instances > 0`).
