import { beforeAll, describe, expect, it } from "vitest";
import { createLocalJWKSet, errors, exportJWK, generateKeyPair, SignJWT, type CryptoKey } from "jose";
import { AuthUnavailableError, createVerifier, type VerifyToken } from "./verify";

const ISSUER = "https://proj.supabase.co/auth/v1";
const SUB = "11111111-1111-1111-1111-111111111111";

let key: CryptoKey;
let otherKey: CryptoKey;
let verify: VerifyToken;

beforeAll(async () => {
  const pair = await generateKeyPair("ES256");
  key = pair.privateKey;
  otherKey = (await generateKeyPair("ES256")).privateKey;
  const jwk = await exportJWK(pair.publicKey);
  verify = createVerifier({ issuer: ISSUER, jwks: createLocalJWKSet({ keys: [{ ...jwk, kid: "k1", alg: "ES256" }] }) });
});

function token(
  over: { sub?: string | null; aud?: string; iss?: string; exp?: number; email?: string; signer?: CryptoKey } = {},
) {
  const claims: Record<string, unknown> = {};
  if (over.sub !== null) claims.sub = over.sub ?? SUB;
  if (over.email !== undefined) claims.email = over.email;
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "ES256", kid: "k1" })
    .setIssuer(over.iss ?? ISSUER)
    .setAudience(over.aud ?? "authenticated")
    .setIssuedAt()
    .setExpirationTime(over.exp ?? Math.floor(Date.now() / 1000) + 3600)
    .sign(over.signer ?? key);
}

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");

describe("createVerifier", () => {
  it("accepts a valid token and returns sub as authId", async () => {
    await expect(verify(await token())).resolves.toEqual({ authId: SUB, email: null });
  });
  it("returns the email claim when the token carries one", async () => {
    await expect(verify(await token({ email: "user@example.com" }))).resolves.toEqual({
      authId: SUB,
      email: "user@example.com",
    });
  });
  it("rejects an expired token", async () => {
    await expect(verify(await token({ exp: Math.floor(Date.now() / 1000) - 60 }))).rejects.toThrow();
  });
  it("tolerates small clock skew (expired 10s ago)", async () => {
    await expect(verify(await token({ exp: Math.floor(Date.now() / 1000) - 10 }))).resolves.toEqual({
      authId: SUB,
      email: null,
    });
  });
  it("rejects a wrong issuer", async () => {
    await expect(verify(await token({ iss: "https://evil.example/auth/v1" }))).rejects.toThrow();
  });
  it("rejects a wrong audience", async () => {
    await expect(verify(await token({ aud: "anon" }))).rejects.toThrow();
  });
  it("rejects a token signed by a key not in the JWKS", async () => {
    await expect(verify(await token({ signer: otherKey }))).rejects.toThrow();
  });
  it("rejects an unsigned alg:none token", async () => {
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const t = `${b64({ alg: "none", typ: "JWT" })}.${b64({ sub: SUB, aud: "authenticated", iss: ISSUER, exp })}.`;
    await expect(verify(t)).rejects.toThrow();
  });
  it("rejects a token without sub", async () => {
    await expect(verify(await token({ sub: null }))).rejects.toThrow();
  });
});

describe("key set unavailable", () => {
  it("a JWKS fetch failure is AuthUnavailableError, not a bad token", async () => {
    const down = createVerifier({
      issuer: ISSUER,
      jwks: async () => {
        throw new TypeError("fetch failed");
      },
    });
    await expect(down(await token())).rejects.toBeInstanceOf(AuthUnavailableError);
  });
  it("a JWKS timeout is AuthUnavailableError", async () => {
    const slow = createVerifier({
      issuer: ISSUER,
      jwks: async () => {
        throw new errors.JWKSTimeout();
      },
    });
    await expect(slow(await token())).rejects.toBeInstanceOf(AuthUnavailableError);
  });
  it("a bad token is still a plain rejection", async () => {
    await expect(verify(await token({ signer: otherKey }))).rejects.not.toBeInstanceOf(AuthUnavailableError);
  });
});
