import test from "node:test";
import assert from "node:assert/strict";
import { createOidcSessionVerifier } from "./oidc-session-verifier.mjs";

const current = 1800000000;
const baseClaims = { iss: "https://identity.example.test", sub: "user-subject", aud: ["ai-team-control-center"], iat: current - 60, exp: current + 3600 };
function setup({ claims = baseClaims, token = "a".repeat(32), reader, verifier } = {}) {
  const verify = createOidcSessionVerifier({
    readSessionToken: reader ?? (async () => token),
    verifyToken: verifier ?? (async (received, options) => {
      assert.equal(received, token);
      assert.equal(options.issuer, baseClaims.iss);
      assert.equal(options.audience, "ai-team-control-center");
      return claims;
    }),
    issuer: baseClaims.iss, audience: "ai-team-control-center", now: () => current
  });
  return verify;
}
test("accepts verified unexpired claims and returns minimal identity", async () => {
  assert.deepEqual(await setup()({}), {
    issuer: baseClaims.iss, subject: "user-subject", audience: baseClaims.aud,
    expiresAt: current + 3600, issuedAt: current - 60
  });
});
test("rejects missing, short, oversized, and newline-containing tokens", async () => {
  for (const token of [null, "", "short", "x".repeat(16385), "valid-token" + String.fromCharCode(10) + "forged"]) {
    await assert.rejects(() => setup({ token })({ url: "/api/providers?token=attacker" }), { code: "unauthorized" });
  }
});
test("rejects invalid issuer, audience, subject, expiry, issued-at, and not-before", async () => {
  const cases = [
    { ...baseClaims, iss: "https://evil.example" },
    { ...baseClaims, aud: "another-app" },
    { ...baseClaims, sub: "" },
    { ...baseClaims, exp: current - 100 },
    { ...baseClaims, iat: current + 500 },
    { ...baseClaims, nbf: current + 500 }
  ];
  for (const claims of cases) await assert.rejects(() => setup({ claims })({}), { code: "unauthorized" });
});
test("rejects sessions exceeding maximum lifetime", async () => {
  const claims = { ...baseClaims, iat: current - 86400, exp: current + 100 };
  await assert.rejects(() => setup({ claims })({}), { code: "unauthorized" });
});
test("maps cryptographic verifier failures to a generic error", async () => {
  const verify = setup({ verifier: async () => { throw new Error("private signature details"); } });
  await assert.rejects(() => verify({}), error => error.code === "unauthorized" && error.message === "Session is invalid.");
});

test("maps secure session reader failures to a generic unauthorized error", async () => {
  const verify = createOidcSessionVerifier({
    readSessionToken: async () => { throw new Error("private cookie adapter detail"); },
    verifyToken: async () => { throw new Error("must not run"); },
    issuer: baseClaims.iss, audience: "ai-team-control-center", now: () => current
  });
  await assert.rejects(() => verify({}), error =>
    error.code === "unauthorized" && error.message === "Session is invalid."
  );
});

test("maps clock failures to a generic unauthorized error after token verification", async () => {
  for (const now of [
    () => { throw new Error("private clock detail"); },
    () => Number.NaN,
    () => Infinity
  ]) {
    const verify = createOidcSessionVerifier({
      readSessionToken: async () => "a".repeat(32),
      verifyToken: async () => baseClaims,
      issuer: baseClaims.iss, audience: "ai-team-control-center", now
    });
    await assert.rejects(() => verify({}), error =>
      error.code === "unauthorized" && error.message === "Session is invalid."
    );
  }
});
