import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import {
  FirestoreNonceStore,
  hashNonceSha256,
  ReplayStoreError,
} from "../src/replay-store.js";
import { createVerifierServer } from "../src/server.js";
import { buildCanonicalRequest, sha256Hex, signHmacHex } from "../src/security.js";

const PROJECT_ID = "wicketly-test-proj";
const DATABASE_ID = "wicketly-verifier-nonces";
const SECRET = "firestore-replay-test-shared-secret-key-entropy-987654";

interface StoredDoc {
  name: string;
  updateTime: string;
  fields: {
    createdAt: { timestampValue: string };
    expiresAt: { timestampValue: string };
  };
}

function createFakeFirestoreFetch(opts: { forceStatus?: number } = {}) {
  const docs = new Map<string, StoredDoc>();
  const createdDocIds: string[] = [];
  const deleteCalls: Array<{ docId: string; updateTimeParam: string | null; status: number }> = [];
  let rev = 1;
  const nextUpdateTime = () => new Date(1_700_000_000_000 + rev++ * 1000).toISOString();

  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url);
    if (opts.forceStatus) {
      return new Response(JSON.stringify({ error: "forced error" }), { status: opts.forceStatus });
    }

    const prefix = `/v1/projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents`;
    const method = (init?.method || "GET").toUpperCase();

    // Atomic createDocument: POST .../documents/nonces?documentId=<sha256>
    if (method === "POST" && url.pathname === `${prefix}/nonces`) {
      const docId = url.searchParams.get("documentId") || "";
      createdDocIds.push(docId);
      if (docs.has(docId)) {
        return new Response(JSON.stringify({ error: { status: "ALREADY_EXISTS" } }), { status: 409 });
      }
      const body = JSON.parse(String(init?.body || "{}")) as { fields: StoredDoc["fields"] };
      const name = `projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents/nonces/${docId}`;
      const updateTime = nextUpdateTime();
      docs.set(docId, { name, updateTime, fields: body.fields });
      return new Response(JSON.stringify({ name, updateTime, fields: body.fields }), { status: 200 });
    }

    // runQuery for expired docs
    if (method === "POST" && url.pathname === `${prefix}:runQuery`) {
      const body = JSON.parse(String(init?.body || "{}")) as {
        structuredQuery?: {
          where?: { fieldFilter?: { value?: { timestampValue?: string } } };
          limit?: number;
        };
      };
      const cutoff = body.structuredQuery?.where?.fieldFilter?.value?.timestampValue || "";
      const limit = body.structuredQuery?.limit ?? 10;
      const matches = Array.from(docs.values())
        .filter((d) => d.fields.expiresAt.timestampValue < cutoff)
        .sort((a, b) => a.fields.expiresAt.timestampValue.localeCompare(b.fields.expiresAt.timestampValue))
        .slice(0, limit)
        .map((document) => ({ document }));
      return new Response(JSON.stringify(matches), { status: 200 });
    }

    // DELETE expired doc with currentDocument.updateTime precondition enforcement
    if (method === "DELETE" && url.pathname.startsWith(`${prefix}/nonces/`)) {
      const docId = url.pathname.slice(`${prefix}/nonces/`.length);
      const updateTimeParam = url.searchParams.get("currentDocument.updateTime");
      const existing = docs.get(docId);
      if (!existing) {
        deleteCalls.push({ docId, updateTimeParam, status: 404 });
        return new Response(JSON.stringify({ error: { status: "NOT_FOUND" } }), { status: 404 });
      }
      if (updateTimeParam !== null && existing.updateTime !== updateTimeParam) {
        deleteCalls.push({ docId, updateTimeParam, status: 400 });
        return new Response(JSON.stringify({ error: { status: "FAILED_PRECONDITION" } }), { status: 400 });
      }
      docs.delete(docId);
      deleteCalls.push({ docId, updateTimeParam, status: 200 });
      return new Response(JSON.stringify({}), { status: 200 });
    }

    return new Response(JSON.stringify({ error: "unexpected mock call" }), { status: 404 });
  };

  return { docs, createdDocIds, deleteCalls, fetchImpl };
}

test("FirestoreNonceStore stores only SHA-256(nonce), enforces atomic 409, cleans expired docs, and fails closed", async () => {
  const fake = createFakeFirestoreFetch();
  const store = new FirestoreNonceStore({
    projectId: PROJECT_ID,
    databaseId: DATABASE_ID,
    ttlMs: 60_000,
    maxCleanupPerCall: 5,
    getAccessToken: async () => "fake-adc-token",
    fetchImpl: fake.fetchImpl,
  });

  const rawNonce = "raw_secret_nonce_value_1234567890";
  const expectedId = hashNonceSha256(rawNonce);

  assert.equal(await store.tryReserve(rawNonce, 1_000_000), true);
  assert.equal(fake.createdDocIds[0], expectedId);
  assert.notEqual(fake.createdDocIds[0], rawNonce);
  assert.equal(fake.docs.size, 1);

  // Duplicate nonce rejected atomically
  assert.equal(await store.tryReserve(rawNonce, 1_000_000), false);

  // Seed an expired doc and verify bounded cleanup removes it while keeping live doc
  await store.tryReserve("expired_nonce_value_9999999999", 100_000);
  const deleted = await store.cleanupExpired("fake-adc-token", new Date(500_000).toISOString());
  assert.equal(deleted, 1);
  assert.equal(fake.docs.size, 1);
  assert.equal(fake.docs.has(expectedId), true);

  // Store outage fails closed with ReplayStoreError
  const downFake = createFakeFirestoreFetch({ forceStatus: 503 });
  const downStore = new FirestoreNonceStore({
    projectId: PROJECT_ID,
    databaseId: DATABASE_ID,
    getAccessToken: async () => "fake-adc-token",
    fetchImpl: downFake.fetchImpl,
  });
  await assert.rejects(() => downStore.tryReserve("another_nonce_1234567890"), ReplayStoreError);
});

test("Cross-instance adversarial replay is blocked (409) across two separate Cloud Run server instances sharing Firestore", async () => {
  const fake = createFakeFirestoreFetch();
  const makeStore = () =>
    new FirestoreNonceStore({
      projectId: PROJECT_ID,
      databaseId: DATABASE_ID,
      maxCleanupPerCall: 0,
      getAccessToken: async () => "fake-adc-token",
      fetchImpl: fake.fetchImpl,
    });

  const serverA = createVerifierServer({ sharedSecret: SECRET, replayStore: makeStore() });
  const serverB = createVerifierServer({ sharedSecret: SECRET, replayStore: makeStore() });

  await new Promise<void>((resolve) => serverA.listen(0, "127.0.0.1", resolve));
  await new Promise<void>((resolve) => serverB.listen(0, "127.0.0.1", resolve));
  const portA = (serverA.address() as AddressInfo).port;
  const portB = (serverB.address() as AddressInfo).port;

  try {
    const rawBody = JSON.stringify({ password: "CrossInstanceStrongPassword!2026" });
    const ts = String(Math.floor(Date.now() / 1000));
    const nonce = randomBytes(18).toString("base64url");
    const sig = signHmacHex(
      SECRET,
      buildCanonicalRequest("POST", "/v1/password/hash", ts, nonce, sha256Hex(Buffer.from(rawBody, "utf8")))
    );
    const headers = {
      "Content-Type": "application/json",
      "X-Verifier-Timestamp": ts,
      "X-Verifier-Nonce": nonce,
      "X-Verifier-Signature": sig,
    };

    // Instance A accepts the request
    const resA = await fetch(`http://127.0.0.1:${portA}/v1/password/hash`, {
      method: "POST",
      headers,
      body: rawBody,
    });
    assert.equal(resA.status, 200);

    // Replaying exact same signed request to Instance B (or after restart) MUST return 409!
    const resB = await fetch(`http://127.0.0.1:${portB}/v1/password/hash`, {
      method: "POST",
      headers,
      body: rawBody,
    });
    assert.equal(resB.status, 409);

    // Firestore outage on verifier returns 503 fail-closed BEFORE PBKDF2
    const downStore = new FirestoreNonceStore({
      projectId: PROJECT_ID,
      databaseId: DATABASE_ID,
      getAccessToken: async () => "fake-adc-token",
      fetchImpl: createFakeFirestoreFetch({ forceStatus: 500 }).fetchImpl,
    });
    const serverDown = createVerifierServer({ sharedSecret: SECRET, replayStore: downStore });
    await new Promise<void>((resolve) => serverDown.listen(0, "127.0.0.1", resolve));
    const portDown = (serverDown.address() as AddressInfo).port;
    try {
      const nonce2 = randomBytes(18).toString("base64url");
      const sig2 = signHmacHex(
        SECRET,
        buildCanonicalRequest("POST", "/v1/password/hash", ts, nonce2, sha256Hex(Buffer.from(rawBody, "utf8")))
      );
      const resDown = await fetch(`http://127.0.0.1:${portDown}/v1/password/hash`, {
        method: "POST",
        headers: { ...headers, "X-Verifier-Nonce": nonce2, "X-Verifier-Signature": sig2 },
        body: rawBody,
      });
      assert.equal(resDown.status, 503);
    } finally {
      await new Promise<void>((resolve) => serverDown.close(() => resolve()));
    }
  } finally {
    await new Promise<void>((resolve) => serverA.close(() => resolve()));
    await new Promise<void>((resolve) => serverB.close(() => resolve()));
  }
});

test("HTTP 409 returns duplicate (false/409) ONLY for ALREADY_EXISTS; ABORTED, malformed JSON, missing status, and other statuses fail closed (ReplayStoreError/503)", async () => {
  const cases: Array<{ name: string; body: string; expectDuplicate: boolean }> = [
    { name: "ALREADY_EXISTS", body: JSON.stringify({ error: { status: "ALREADY_EXISTS" } }), expectDuplicate: true },
    { name: "ABORTED", body: JSON.stringify({ error: { status: "ABORTED" } }), expectDuplicate: false },
    { name: "FAILED_PRECONDITION", body: JSON.stringify({ error: { status: "FAILED_PRECONDITION" } }), expectDuplicate: false },
    { name: "missing error.status", body: JSON.stringify({ error: { code: 409, message: "conflict" } }), expectDuplicate: false },
    { name: "empty JSON object", body: JSON.stringify({}), expectDuplicate: false },
    { name: "malformed JSON", body: "{not-valid-json", expectDuplicate: false },
    { name: "null JSON body", body: "null", expectDuplicate: false },
  ];

  for (const tc of cases) {
    const store = new FirestoreNonceStore({
      projectId: PROJECT_ID,
      databaseId: DATABASE_ID,
      maxCleanupPerCall: 0,
      getAccessToken: async () => "fake-adc-token",
      fetchImpl: async () =>
        new Response(tc.body, {
          status: 409,
          headers: { "Content-Type": "application/json" },
        }),
    });

    if (tc.expectDuplicate) {
      assert.equal(await store.tryReserve(`nonce_${tc.name}`), false, tc.name);
    } else {
      await assert.rejects(() => store.tryReserve(`nonce_${tc.name}`), ReplayStoreError, tc.name);
    }

    // Verify end-to-end HTTP mapping through createVerifierServer
    const server = createVerifierServer({ sharedSecret: SECRET, replayStore: store });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;
    try {
      const rawBody = JSON.stringify({ password: "TestPassword!2026" });
      const ts = String(Math.floor(Date.now() / 1000));
      const nonce = randomBytes(18).toString("base64url");
      const sig = signHmacHex(
        SECRET,
        buildCanonicalRequest("POST", "/v1/password/hash", ts, nonce, sha256Hex(Buffer.from(rawBody, "utf8")))
      );
      const res = await fetch(`http://127.0.0.1:${port}/v1/password/hash`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Verifier-Timestamp": ts,
          "X-Verifier-Nonce": nonce,
          "X-Verifier-Signature": sig,
        },
        body: rawBody,
      });
      assert.equal(res.status, tc.expectDuplicate ? 409 : 503, `HTTP status for ${tc.name}`);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }
});

test("Metadata token fetch requests explicit datastore OAuth scope with Metadata-Flavor: Google and fails closed on non-200", async () => {
  const seenCalls: Array<{ url: string; flavor: string | null }> = [];
  let tokenStatus = 200;

  const store = new FirestoreNonceStore({
    projectId: PROJECT_ID,
    databaseId: DATABASE_ID,
    maxCleanupPerCall: 0,
    fetchImpl: async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith("http://metadata.google.internal/")) {
        const headers = new Headers(init?.headers);
        seenCalls.push({ url, flavor: headers.get("Metadata-Flavor") });
        if (tokenStatus !== 200) {
          return new Response("denied", { status: tokenStatus });
        }
        return new Response(JSON.stringify({ access_token: "scoped-token", expires_in: 300 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ name: "ok" }), { status: 200 });
    },
  });

  assert.equal(await store.tryReserve("metadata_scope_nonce_1"), true);
  assert.equal(seenCalls.length, 1);
  assert.equal(
    seenCalls[0].url,
    "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token?scopes=https://www.googleapis.com/auth/datastore"
  );
  assert.equal(seenCalls[0].flavor, "Google");

  // Fresh store with failing metadata server must fail closed with ReplayStoreError
  tokenStatus = 403;
  const failingStore = new FirestoreNonceStore({
    projectId: PROJECT_ID,
    databaseId: DATABASE_ID,
    maxCleanupPerCall: 0,
    fetchImpl: async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith("http://metadata.google.internal/")) {
        return new Response("forbidden", { status: 403 });
      }
      throw new Error("Firestore must not be called when metadata token fetch fails");
    },
  });
  await assert.rejects(() => failingStore.tryReserve("metadata_scope_nonce_2"), ReplayStoreError);
});

test("Cleanup DELETE sends currentDocument.updateTime precondition and cannot delete concurrently modified or re-reserved docs", async () => {
  const fake = createFakeFirestoreFetch();
  const expiredNonce = "expired_race_nonce_value_123456";
  const expiredId = hashNonceSha256(expiredNonce);

  const seeder = new FirestoreNonceStore({
    projectId: PROJECT_ID,
    databaseId: DATABASE_ID,
    ttlMs: 60_000,
    maxCleanupPerCall: 0,
    getAccessToken: async () => "fake-adc-token",
    fetchImpl: fake.fetchImpl,
  });
  await seeder.tryReserve(expiredNonce, 100_000);
  const originalUpdateTime = fake.docs.get(expiredId)!.updateTime;

  // Intercept runQuery to simulate a concurrent modification / delete+recreate BEFORE DELETE executes
  let racingFetchTriggered = false;
  const raceFetch: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url);
    const res = await fake.fetchImpl(input, init);
    if (!racingFetchTriggered && url.pathname.endsWith(":runQuery")) {
      racingFetchTriggered = true;
      // Simulate stale doc being deleted and re-reserved with a fresh future expiresAt & new updateTime
      fake.docs.delete(expiredId);
      fake.docs.set(expiredId, {
        name: `projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents/nonces/${expiredId}`,
        updateTime: "2026-12-20T12:00:00.000Z",
        fields: {
          createdAt: { timestampValue: new Date(900_000).toISOString() },
          expiresAt: { timestampValue: new Date(965_000).toISOString() },
        },
      });
    }
    return res;
  };

  const racingCleaner = new FirestoreNonceStore({
    projectId: PROJECT_ID,
    databaseId: DATABASE_ID,
    maxCleanupPerCall: 5,
    getAccessToken: async () => "fake-adc-token",
    fetchImpl: raceFetch,
  });
  const deletedCount = await racingCleaner.cleanupExpired("fake-adc-token", new Date(500_000).toISOString());

  // Stale cleanup must NOT delete the newly re-reserved doc
  assert.equal(deletedCount, 0);
  assert.equal(fake.deleteCalls.length, 1);
  assert.equal(fake.deleteCalls[0].updateTimeParam, originalUpdateTime);
  assert.equal(fake.deleteCalls[0].status, 400);
  assert.equal(fake.docs.has(expiredId), true);
  assert.equal(fake.docs.get(expiredId)!.fields.expiresAt.timestampValue, new Date(965_000).toISOString());

  // Parallel cleanup calls from two separate instances handle the same expired doc safely
  const fakeParallel = createFakeFirestoreFetch();
  const seedParallel = new FirestoreNonceStore({
    projectId: PROJECT_ID,
    databaseId: DATABASE_ID,
    ttlMs: 60_000,
    maxCleanupPerCall: 0,
    getAccessToken: async () => "fake-adc-token",
    fetchImpl: fakeParallel.fetchImpl,
  });
  await seedParallel.tryReserve("parallel_expired_nonce_123456", 100_000);

  const makeCleaner = () =>
    new FirestoreNonceStore({
      projectId: PROJECT_ID,
      databaseId: DATABASE_ID,
      maxCleanupPerCall: 5,
      getAccessToken: async () => "fake-adc-token",
      fetchImpl: fakeParallel.fetchImpl,
    });
  const [d1, d2] = await Promise.all([
    makeCleaner().cleanupExpired("fake-adc-token", new Date(500_000).toISOString()),
    makeCleaner().cleanupExpired("fake-adc-token", new Date(500_000).toISOString()),
  ]);
  assert.equal(d1 + d2, 1);
  assert.equal(fakeParallel.docs.size, 0);
  assert.equal(fakeParallel.deleteCalls.every((c) => Boolean(c.updateTimeParam)), true);
});

test("Cleanup skips runQuery rows missing updateTime or invalid non-SHA256 docId without issuing unguarded DELETE", async () => {
  let deleteCalled = false;
  const store = new FirestoreNonceStore({
    projectId: PROJECT_ID,
    databaseId: DATABASE_ID,
    maxCleanupPerCall: 5,
    getAccessToken: async () => "fake-adc-token",
    fetchImpl: async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url);
      if ((init?.method || "GET").toUpperCase() === "DELETE") {
        deleteCalled = true;
        return new Response("{}", { status: 200 });
      }
      if (url.pathname.endsWith(":runQuery")) {
        return new Response(
          JSON.stringify([
            {
              // Missing updateTime -> must be skipped
              document: {
                name: `projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents/nonces/${hashNonceSha256("missing_ut")}`,
              },
            },
            {
              // Non-SHA256 docId -> must be skipped
              document: {
                name: `projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents/nonces/not-a-sha256-id`,
                updateTime: "2026-12-20T00:00:00.000Z",
              },
            },
          ]),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 200 });
    },
  });

  const deleted = await store.cleanupExpired("fake-adc-token", new Date().toISOString());
  assert.equal(deleted, 0);
  assert.equal(deleteCalled, false);
});
