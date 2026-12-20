import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { createVerifierServer } from "../src/server.js";
import { hashPassword, verifyPassword } from "../src/crypto.js";
import {
  buildCanonicalRequest,
  buildCanonicalResponse,
  sha256Hex,
  signHmacHex,
  verifyHexSignature,
} from "../src/security.js";

const SECRET = "test-shared-secret-key-with-plenty-of-entropy-123456";
const PREV_SECRET = "previous-shared-secret-key-for-rotation-abcdefg987654";
const PEPPER = "test-password-pepper-secret-value";

function makeNonce(): string {
  return randomBytes(18).toString("base64url");
}

async function signedPost(
  baseUrl: string,
  pathname: string,
  bodyObj: unknown,
  opts: {
    secret?: string;
    timestamp?: string;
    nonce?: string;
    signatureOverride?: string;
    signPath?: string;
    signMethod?: string;
    rawBody?: string;
    contentType?: string;
  } = {}
) {
  const rawBody = opts.rawBody ?? JSON.stringify(bodyObj);
  const bodyBuf = Buffer.from(rawBody, "utf8");
  const timestamp = opts.timestamp ?? String(Math.floor(Date.now() / 1000));
  const nonce = opts.nonce ?? makeNonce();
  const canonical = buildCanonicalRequest(
    opts.signMethod ?? "POST",
    opts.signPath ?? pathname,
    timestamp,
    nonce,
    sha256Hex(bodyBuf)
  );
  const signature = opts.signatureOverride ?? signHmacHex(opts.secret ?? SECRET, canonical);

  const res = await fetch(`${baseUrl}${pathname}`, {
    method: "POST",
    headers: {
      "Content-Type": opts.contentType ?? "application/json",
      "X-Verifier-Timestamp": timestamp,
      "X-Verifier-Nonce": nonce,
      "X-Verifier-Signature": signature,
    },
    body: rawBody,
  });
  return { res, nonce, timestamp, signature, rawBody, text: await res.text() };
}

function sendRawDuplicateHeaderRequest(port: number, rawBody: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const bodyBuf = Buffer.from(rawBody, "utf8");
    const ts = String(Math.floor(Date.now() / 1000));
    const nonce = makeNonce();
    const sig = signHmacHex(
      SECRET,
      buildCanonicalRequest("POST", "/v1/password/hash", ts, nonce, sha256Hex(bodyBuf))
    );
    const req = httpRequest({
      host: "127.0.0.1",
      port,
      method: "POST",
      path: "/v1/password/hash",
      headers: [
        "Content-Type", "application/json",
        "Content-Length", String(bodyBuf.byteLength),
        "X-Verifier-Timestamp", ts,
        "X-Verifier-Nonce", nonce,
        "X-Verifier-Signature", sig,
        "X-Verifier-Signature", "0".repeat(64),
      ],
    });
    req.on("response", (res) => {
      res.resume();
      resolve(res.statusCode || 0);
    });
    req.on("error", reject);
    req.end(bodyBuf);
  });
}

test("PBKDF2 hash/verify matches Worker format with and without pepper", async () => {
  const pw = "CorrectHorseBatteryStaple!2026";
  const plainHash = await hashPassword(pw);
  assert.ok(plainHash.startsWith("pbkdf2-sha256$100000$"));
  assert.equal(await verifyPassword(pw, plainHash), true);
  assert.equal(await verifyPassword("WrongPassword!2026", plainHash), false);

  const pepperedHash = await hashPassword(pw, PEPPER);
  assert.ok(pepperedHash.startsWith("pbkdf2-hmac-sha256$100000$"));
  assert.equal(await verifyPassword(pw, pepperedHash, PEPPER), true);
  assert.equal(await verifyPassword(pw, pepperedHash, "wrong-pepper"), false);
  assert.equal(await verifyPassword(pw, pepperedHash), false);
});

test("HTTP server enforces HMAC, same-instance replay block, strict raw path, duplicate headers, and size limits", async () => {
  const server = createVerifierServer({
    sharedSecret: SECRET,
    previousSharedSecret: PREV_SECRET,
    pepper: PEPPER,
    maxRequestsPerMinute: 100,
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const health = await fetch(`${baseUrl}/healthz`);
    assert.equal(health.status, 200);
    assert.equal(health.headers.get("set-cookie"), null);

    // Valid hash call
    const hashRes = await signedPost(baseUrl, "/v1/password/hash", {
      password: "SuperStrongAdminPassword!2026",
    });
    assert.equal(hashRes.res.status, 200);
    assert.equal(hashRes.res.headers.get("set-cookie"), null);
    assert.equal(hashRes.res.headers.get("cache-control"), "no-store");
    assert.equal(hashRes.res.headers.get("x-content-type-options"), "nosniff");

    const respTs = hashRes.res.headers.get("x-verifier-timestamp") || "";
    const respSig = hashRes.res.headers.get("x-verifier-signature") || "";
    const respCanonical = buildCanonicalResponse(
      hashRes.nonce,
      respTs,
      hashRes.res.status,
      sha256Hex(Buffer.from(hashRes.text, "utf8"))
    );
    assert.equal(verifyHexSignature(SECRET, respCanonical, respSig), true);

    // Direct replay attack within 30s window -> 409 Conflict
    const replay = await signedPost(baseUrl, "/v1/password/hash", null, {
      rawBody: hashRes.rawBody,
      timestamp: hashRes.timestamp,
      nonce: hashRes.nonce,
      signatureOverride: hashRes.signature,
    });
    assert.equal(replay.res.status, 409);

    const { hash } = JSON.parse(hashRes.text) as { hash: string };
    assert.ok(hash.startsWith("pbkdf2-hmac-sha256$100000$"));

    // Valid verify using previous secret (dual-secret zero-downtime rotation)
    const rotatedVerify = await signedPost(
      baseUrl,
      "/v1/password/verify",
      { password: "SuperStrongAdminPassword!2026", hash },
      { secret: PREV_SECRET }
    );
    assert.equal(rotatedVerify.res.status, 200);
    assert.equal(JSON.parse(rotatedVerify.text).valid, true);
    const rotSig = rotatedVerify.res.headers.get("x-verifier-signature") || "";
    const rotTs = rotatedVerify.res.headers.get("x-verifier-timestamp") || "";
    const rotCanonical = buildCanonicalResponse(
      rotatedVerify.nonce,
      rotTs,
      200,
      sha256Hex(Buffer.from(rotatedVerify.text, "utf8"))
    );
    assert.equal(verifyHexSignature(PREV_SECRET, rotCanonical, rotSig), true);

    // Query string & path normalization bypass attempts -> 404
    const withQuery = await signedPost(baseUrl, "/v1/password/hash?bypass=1", {
      password: "SuperStrongAdminPassword!2026",
    }, { signPath: "/v1/password/hash" });
    assert.equal(withQuery.res.status, 404);

    const doubleSlash = await fetch(`${baseUrl}//v1/password/hash`, { method: "POST" });
    assert.equal(doubleSlash.status, 404);

    const encodedPath = await fetch(`${baseUrl}/v1/password/%68ash`, { method: "POST" });
    assert.equal(encodedPath.status, 404);

    // Duplicate HMAC signature header -> 400
    const dupStatus = await sendRawDuplicateHeaderRequest(
      addr.port,
      JSON.stringify({ password: "SuperStrongAdminPassword!2026" })
    );
    assert.equal(dupStatus, 400);

    // Whitespace body tampering after signing -> 403
    const bodyTamper = await signedPost(
      baseUrl,
      "/v1/password/verify",
      { password: "x", hash },
      { rawBody: JSON.stringify({ password: "x", hash }) + " " }
    );
    // Note: helper signs rawBody; manually re-sign without trailing space to verify tamper rejection
    assert.equal(bodyTamper.res.status, 200);
    const origRaw = JSON.stringify({ password: "x", hash });
    const origSig = signHmacHex(
      SECRET,
      buildCanonicalRequest("POST", "/v1/password/verify", bodyTamper.timestamp, makeNonce(), sha256Hex(Buffer.from(origRaw, "utf8")))
    );
    const tampered = await fetch(`${baseUrl}/v1/password/verify`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Verifier-Timestamp": bodyTamper.timestamp,
        "X-Verifier-Nonce": makeNonce(),
        "X-Verifier-Signature": origSig,
      },
      body: origRaw + " ",
    });
    assert.equal(tampered.status, 403);

    // Expired timestamp -> 401
    const stale = await signedPost(
      baseUrl,
      "/v1/password/verify",
      { password: "x", hash },
      { timestamp: String(Math.floor(Date.now() / 1000) - 120) }
    );
    assert.equal(stale.res.status, 401);

    // Wrong content type -> 415
    const badCt = await signedPost(
      baseUrl,
      "/v1/password/hash",
      { password: "SuperStrongAdminPassword!2026" },
      { contentType: "text/plain" }
    );
    assert.equal(badCt.res.status, 415);

    // Oversized body (> 4 KB) -> 413
    const huge = await signedPost(baseUrl, "/v1/password/hash", {
      password: "a".repeat(5000),
    });
    assert.equal(huge.res.status, 413);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("Unauthenticated bad-signature flood does NOT exhaust authenticated PBKDF2 rate limit", async () => {
  const server = createVerifierServer({
    sharedSecret: SECRET,
    maxRequestsPerMinute: 2,
    maxUnauthenticatedPerMinute: 20,
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // Send 5 invalid-signature requests (> PBKDF2 cap of 2)
    for (let i = 0; i < 5; i++) {
      const bad = await signedPost(
        baseUrl,
        "/v1/password/hash",
        { password: "StrongPassword123!" },
        { secret: "invalid-attacker-secret-with-plenty-of-entropy-0000" }
      );
      assert.equal(bad.res.status, 403);
    }

    // Legitimate authenticated calls STILL succeed up to maxRequestsPerMinute (2), then 429
    const r1 = await signedPost(baseUrl, "/v1/password/hash", { password: "StrongPassword123!" });
    const r2 = await signedPost(baseUrl, "/v1/password/hash", { password: "StrongPassword123!" });
    const r3 = await signedPost(baseUrl, "/v1/password/hash", { password: "StrongPassword123!" });
    assert.equal(r1.res.status, 200);
    assert.equal(r2.res.status, 200);
    assert.equal(r3.res.status, 429);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
