import { createHmac, pbkdf2, randomBytes, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const pbkdf2Async = promisify(pbkdf2);

export const PBKDF2_ITERATIONS = 100_000;
export const SALT_BYTES = 16;
export const KEY_BYTES = 32;
export const MIN_HASH_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 256;
export const MAX_STORED_HASH_LENGTH = 512;

export function constantTimeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    // Perform a dummy comparison of equal length to avoid short-circuit timing leaks.
    const dummy = Buffer.alloc(a.length);
    timingSafeEqual(a, dummy);
    return false;
  }
  return timingSafeEqual(a, b);
}

function applyPepper(password: string, pepper?: string): Buffer {
  const raw = Buffer.from(password, "utf8");
  if (!pepper) return raw;
  return createHmac("sha256", Buffer.from(pepper, "utf8")).update(raw).digest();
}

export async function hashPassword(password: string, pepper?: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const material = applyPepper(password, pepper);
  const derived = await pbkdf2Async(material, salt, PBKDF2_ITERATIONS, KEY_BYTES, "sha256");
  const scheme = pepper ? "pbkdf2-hmac-sha256" : "pbkdf2-sha256";
  return `${scheme}$${PBKDF2_ITERATIONS}$${salt.toString("base64")}$${derived.toString("base64")}`;
}

export async function verifyPassword(
  password: string,
  storedHash: string,
  pepper?: string
): Promise<boolean> {
  if (storedHash.length > MAX_STORED_HASH_LENGTH) return false;
  const parts = storedHash.split("$");
  if (parts.length !== 4) return false;

  const scheme = parts[0];
  if (scheme !== "pbkdf2-sha256" && scheme !== "pbkdf2-hmac-sha256") return false;
  if (scheme === "pbkdf2-hmac-sha256" && !pepper) return false;

  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > PBKDF2_ITERATIONS) {
    return false;
  }

  try {
    const salt = Buffer.from(parts[2], "base64");
    const expected = Buffer.from(parts[3], "base64");
    if (salt.length < 8 || expected.length !== KEY_BYTES) return false;

    const material = applyPepper(password, scheme === "pbkdf2-hmac-sha256" ? pepper : undefined);
    const actual = await pbkdf2Async(material, salt, iterations, KEY_BYTES, "sha256");
    return constantTimeEqualBytes(actual, expected);
  } catch {
    return false;
  }
}
