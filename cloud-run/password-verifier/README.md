# Wicketly Password Verifier (Google Cloud Run — Review Only)

Stateless `PBKDF2-SHA256` (`100,000` iterations) hashing and verification microservice built to keep **`cricket-api-worker`** within the **Cloudflare Workers Free** plan's `10 ms` CPU limit.

> **Status: Review only.** Do **not** deploy, configure billing, create Google Cloud resources, or modify production secrets until explicitly approved.

---

## Architecture & Trust Boundary

- **`cricket-api-worker` + `cricket-db` (D1)** remain the **only** database and session authority (users, hashed session tokens, `HttpOnly; Secure; SameSite` cookies, CSRF, session rotation, lockouts, IP rate limits, audit logs, and RBAC).
- **Cloud Run Password Verifier** handles **only**:
  - `POST /v1/password/hash` → `{ hash }` (`pbkdf2-sha256$100000$...` or `pbkdf2-hmac-sha256$100000$...` when `PASSWORD_PEPPER` is set)
  - `POST /v1/password/verify` → `{ valid: true | false }`
  - `GET /healthz` → `{ status: "ok" }`
- Cloud Run has **no D1 credentials**, **no persistent storage**, **never issues cookies or sessions**, and **never logs passwords, password hashes, nonces, signatures, or shared secrets**.
- If Cloud Run is unavailable, login/bootstrap/password-change/user-creation **fail closed (`HTTP 503`)** without burning bootstrap locks or incrementing `failed_login_count`. Existing authenticated sessions continue working uninterrupted because session validation uses only `SHA-256` + D1 in the Worker.

---

## Request Signing & Honest Replay Protection

Every Worker → Verifier request uses HTTPS (`redirect: "error"`) and signs:

```text
METHOD + "\n" + PATH + "\n" + TIMESTAMP + "\n" + NONCE + "\n" + SHA256_HEX(BODY)
```

with `HMAC-SHA256(PASSWORD_VERIFIER_SECRET)` and constant-time comparison on both sides.

**Replay protection disclosure:** Replay protection is enforced across four layers:

1. **Worker D1-backed nonce store (`auth_verifier_nonces`)**: Migration `0004_auth_verifier_nonces.sql` atomically reserves every outgoing request nonce (`PRIMARY KEY`) in D1 before calling Cloud Run. Failed/timed-out requests never delete a reserved nonce. Expired nonces are pruned on subsequent verifier calls.
2. **Short timestamp skew window (`±30 s`)**: Cloud Run rejects requests outside `±30 s`; Worker rejects responses outside `±30 s`.
3. **Cloud Run in-memory nonce cache (`409 Conflict`)**: Rejects direct request replays hitting the **same** container instance within the skew window before PBKDF2 runs (fail-closed if cache hits `10,000` live entries). **Note:** Because this cache is in memory, it does **not** coordinate across multiple container instances or survive restarts unless `--max-instances=1` or a shared store/IAM is used.
4. **Signed response binding**: Cloud Run signs every `200` response over `REQUEST_NONCE\nRESPONSE_TIMESTAMP\nSTATUS\nSHA256_HEX(RESPONSE_BODY)`, preventing response swapping or tampering.

---

## Cloud Run Free-Tier Limits & Possible Charges

**Zero cost is NOT guaranteed.** You must attach a Google Cloud billing account to use Cloud Run, and charges may occur if usage exceeds free quotas or optional resources are enabled:

- **Cloud Run Always Free (request-based billing, per billing account/month):**
  - `180,000` vCPU-seconds
  - `360,000` GiB-seconds
  - `2,000,000` requests
  - Beyond free tier: standard pay-as-you-go CPU, memory, and request pricing (`~$0.000024/vCPU-s`, `~$0.0000025/GiB-s`, `$0.40/M req` in `us-central1`).
- **Possible extra charges outside Cloud Run compute:**
  - **Artifact Registry:** `0.5 GB` free storage/month; older container images accumulate storage charges unless cleaned up.
  - **Cloud Build:** `120` build-minutes/day free tier; excess builds are billed.
  - **Network egress:** `1 GB/month` free egress from North America; traffic to Cloudflare/other regions beyond that is billed.
  - **Secret Manager:** Small free allowance for active secret versions and access operations; excess versions/accesses are billed.
  - **Misconfiguration risk:** Setting `--min-instances > 0` or leaving large containers running incurs continuous billing. Keep `--min-instances=0` and `--max-instances=1` (preferred for replay cache integrity and cost control; raise only if needed with a shared replay store).
  - **Budget alerts:** Configure a low GCP Billing Budget Alert (e.g., `$1`–`$5`) before deploying.

---

## Review-Only Deployment Commands (Do NOT Run Until Approved)

### 1. Apply D1 Migration `0004` (from `cloudflare-worker/cricket-api-worker/`)
```bash
npx wrangler d1 migrations list cricket-db --remote
npx wrangler d1 migrations apply cricket-db --remote
```

### 2. Generate Shared Secrets
```bash
# Generate a 48-byte random HMAC shared secret (store safely; put same value in GCP + Worker)
openssl rand -base64 48
# Optional pepper (if existing Worker hashes use ADMIN_PASSWORD_PEPPER, MUST set the exact same value as PASSWORD_PEPPER here!)
openssl rand -base64 32
```

### 3. Deploy Stateless Verifier to Cloud Run (from `cloud-run/password-verifier/`)
```bash
# Create secrets in Google Secret Manager first:
#   VERIFIER_SHARED_SECRET
#   VERIFIER_SHARED_SECRET_PREVIOUS (optional, for zero-downtime rotation)
#   PASSWORD_PEPPER (optional — must match ADMIN_PASSWORD_PEPPER if previously used)
gcloud run deploy wicketly-password-verifier \
  --source . \
  --region us-central1 \
  --min-instances 0 \
  --max-instances 1 \
  --memory 256Mi \
  --cpu 1 \
  --timeout 5 \
  --concurrency 10 \
  --set-env-vars MAX_REQUESTS_PER_MINUTE=60,MAX_UNAUTH_REQUESTS_PER_MINUTE=600 \
  --set-secrets VERIFIER_SHARED_SECRET=VERIFIER_SHARED_SECRET:latest
  # Add ",PASSWORD_PEPPER=PASSWORD_PEPPER:latest" if using a pepper.
```

> **Note on `--allow-unauthenticated` vs `--no-allow-unauthenticated`:** Because Cloudflare Workers do not natively mint Google IAM ID tokens without extra service-account JWT signing, if you expose the Cloud Run URL with `--allow-unauthenticated`, it relies on **HTTPS + `HMAC-SHA256` (`VERIFIER_SHARED_SECRET`) + `±30 s` window + in-memory nonce cache + strict raw-path & duplicate-header rejection + 4 KB body cap + split pre-auth/post-auth rate limiting + `--max-instances=1`**. To block unauthenticated internet requests at the GCP edge too, implement Worker-side service-account OAuth2 JWT signing and deploy with `--no-allow-unauthenticated`.

### 4. Configure Worker Secrets & Variables (from `cloudflare-worker/cricket-api-worker/`)
```bash
npx wrangler secret put PASSWORD_VERIFIER_SECRET
npx wrangler secret put ADMIN_BOOTSTRAP_TOKEN
# In wrangler.jsonc vars (only after review approval):
#   "AUTH_CRYPTO_MODE": "remote",
#   "PASSWORD_VERIFIER_URL": "https://<YOUR_CLOUD_RUN_SERVICE_URL>"
npx wrangler deploy
```

### 5. Zero-Downtime Secret Rotation
1. Deploy Cloud Run with `VERIFIER_SHARED_SECRET=<NEW>` and `VERIFIER_SHARED_SECRET_PREVIOUS=<OLD>`.
2. Update Worker secret `PASSWORD_VERIFIER_SECRET=<NEW>`.
3. Remove `VERIFIER_SHARED_SECRET_PREVIOUS` from Cloud Run.

### 6. Rollback
- **Worker:** `npx wrangler rollback`
- **Cloud Run:** `gcloud run revisions list --service wicketly-password-verifier` then route traffic back to the prior revision or delete the service.
- **D1:** Migration `0004` only creates `auth_verifier_nonces`; leaving it unused does not affect `0001`–`0003` or the cricket API.

---

## Remaining Security Risks / Blockers

1. **Public Cloud Run ingress (if `--allow-unauthenticated` is used):** Unauthenticated internet traffic can still hit Cloud Run (cheap `401`/`403` rejections, cold starts, and potential request/egress charges under heavy DDoS). Fully eliminated only by deploying `--no-allow-unauthenticated` with IAM token minting.
2. **In-memory replay cache scope:** Effective against direct replays on the same live container (`--max-instances=1` recommended). Does **not** survive container restarts or span multiple instances; a brief window exists across restarts (mitigated by `±30 s` timestamp skew).
3. **Pepper migration coupling:** If any existing D1 user hash uses `pbkdf2-hmac-sha256`, Cloud Run's `PASSWORD_PEPPER` **must** match the original `ADMIN_PASSWORD_PEPPER` exactly or logins will fail.
4. **Cross-cloud latency & cold starts:** Infrequent admin logins may see `~200–800 ms` Cloud Run cold starts plus cross-region RTT (existing sessions and public cricket APIs are unaffected).
5. **PBKDF2 iteration level:** Kept at `100,000` for compatibility with existing Worker hashes. Because hashing now runs on Cloud Run, a follow-up migration can raise new hashes to `600,000` iterations or Argon2id without hitting Cloudflare limits.
