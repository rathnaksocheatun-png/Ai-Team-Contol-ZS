import test from "node:test";
import assert from "node:assert/strict";
import { createOpenIdClientAdapter } from "./openid-client-adapter.mjs";

const issuer = "https://identity.example.test/";
const clientId = "client-123";
const redirectUri = "https://app.example.test/auth/callback";
const metadata = {
  issuer,
  authorization_endpoint: "https://identity.example.test/authorize",
  token_endpoint: "https://identity.example.test/token",
  jwks_uri: "https://identity.example.test/jwks"
};
const claims = {
  iss: issuer, aud: clientId, nonce: "n".repeat(43), sub: "subject-123",
  iat: 1800000000, exp: 1800003600
};

function fakeClient(overrides = {}) {
  const calls = { discovery: [], authorization: [], grant: [], signature: [] };
  const config = { serverMetadata: () => ({ ...metadata, ...(overrides.metadata || {}) }) };
  const client = {
    customFetch: Symbol.for("test.openid-client.customFetch"),
    ClientSecretBasic: () => ({ kind: "client_secret_basic" }),
    enableNonRepudiationChecks(configuration) { calls.signature.push(configuration); },
    async discovery(...args) { calls.discovery.push(args); return config; },
    buildAuthorizationUrl(configuration, parameters) {
      calls.authorization.push({ configuration, parameters });
      const url = new URL(metadata.authorization_endpoint);
      url.searchParams.set("client_id", clientId);
      url.searchParams.set("response_type", "code");
      for (const [key, value] of Object.entries(parameters)) url.searchParams.set(key, value);
      return url;
    },
    async authorizationCodeGrant(configuration, currentUrl, checks) {
      calls.grant.push({ configuration, currentUrl, checks });
      return { claims: () => claims };
    },
    ...overrides.client
  };
  return { client, calls, config };
}

const makeInput = overrides => ({
  currentUrl: redirectUri + "?code=code-value&state=" + "s".repeat(43),
  redirectUri,
  codeVerifier: "v".repeat(43),
  expectedState: "s".repeat(43),
  expectedNonce: "n".repeat(43),
  clientId,
  issuer,
  ...overrides
});

test("discovers issuer metadata with explicit client_secret_basic and bounded fetch", async () => {
  const { client, calls } = fakeClient();
  const adapter = await createOpenIdClientAdapter({
    issuer, clientId, clientSecret: "test-client-credential-value",
    redirectUri, client
  });
  assert.equal(calls.discovery.length, 1);
  assert.equal(calls.signature.length, 1);
  assert.equal(calls.discovery[0][0].href, issuer);
  assert.equal(calls.discovery[0][1], clientId);
  assert.equal(calls.discovery[0][2].client_secret, "test-client-credential-value");
  assert.deepEqual(calls.discovery[0][3], { kind: "client_secret_basic" });
  assert.equal(typeof calls.discovery[0][4][client.customFetch], "function");
  assert.deepEqual(adapter.metadata, {
    issuer, authorizationEndpoint: metadata.authorization_endpoint,
    tokenEndpoint: metadata.token_endpoint, jwksUri: metadata.jwks_uri
  });
});

test("builds authorization requests from discovered metadata and preserves PKCE, state, and nonce", async () => {
  const { client, calls } = fakeClient();
  const adapter = await createOpenIdClientAdapter({
    issuer, clientId, clientSecret: "test-client-credential-value", redirectUri, client
  });
  const parameters = {
    redirect_uri: redirectUri, scope: "openid profile email",
    state: "s".repeat(43), nonce: "n".repeat(43),
    code_challenge: "c".repeat(43), code_challenge_method: "S256"
  };
  const url = new URL(adapter.buildAuthorizationUrl(parameters));
  assert.equal(url.origin, "https://identity.example.test");
  assert.equal(url.pathname, "/authorize");
  assert.equal(url.searchParams.get("state"), parameters.state);
  assert.equal(url.searchParams.get("nonce"), parameters.nonce);
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(calls.authorization.length, 1);
});

test("authorization-code grant receives all library checks and returns only validated claims", async () => {
  const { client, calls } = fakeClient();
  const adapter = await createOpenIdClientAdapter({
    issuer, clientId, clientSecret: "test-client-credential-value", redirectUri, client
  });
  const result = await adapter.completeAuthorizationCode(makeInput());
  assert.deepEqual(result, claims);
  assert.equal(calls.grant.length, 1);
  assert.equal(calls.grant[0].checks.pkceCodeVerifier, "v".repeat(43));
  assert.equal(calls.grant[0].checks.expectedState, "s".repeat(43));
  assert.equal(calls.grant[0].checks.expectedNonce, "n".repeat(43));
  assert.equal(calls.grant[0].checks.idTokenExpected, true);
  assert.equal(calls.grant[0].currentUrl.searchParams.get("code"), "code-value");
});

test("rejects discovered issuer mismatch and insecure provider endpoints", async () => {
  const mismatch = fakeClient({ metadata: { issuer: "https://attacker.example.test/" } });
  await assert.rejects(createOpenIdClientAdapter({
    issuer, clientId, clientSecret: "test-client-credential-value", redirectUri, client: mismatch.client
  }), /invalid/);
  const insecure = fakeClient({ metadata: { token_endpoint: "http://identity.example.test/token" } });
  await assert.rejects(createOpenIdClientAdapter({
    issuer, clientId, clientSecret: "test-client-credential-value", redirectUri, client: insecure.client
  }), /invalid/);
});

test("rejects callback origin, path, duplicate parameters, and mismatched state before token exchange", async () => {
  const { client, calls } = fakeClient();
  const adapter = await createOpenIdClientAdapter({
    issuer, clientId, clientSecret: "test-client-credential-value", redirectUri, client
  });
  await assert.rejects(adapter.completeAuthorizationCode(makeInput({
    currentUrl: "https://evil.example.test/auth/callback?code=x&state=" + "s".repeat(43)
  })), /invalid/);
  await assert.rejects(adapter.completeAuthorizationCode(makeInput({
    currentUrl: redirectUri + "?code=x&code=y&state=" + "s".repeat(43)
  })), /invalid/);
  await assert.rejects(adapter.completeAuthorizationCode(makeInput({
    currentUrl: redirectUri + "?code=x&state=" + "x".repeat(43)
  })), /invalid/);
  assert.equal(calls.grant.length, 0);
});

test("bounds upstream response size before passing it to openid-client", async () => {
  const { client, calls } = fakeClient();
  await createOpenIdClientAdapter({
    issuer, clientId, clientSecret: "test-client-credential-value", redirectUri,
    client, maxResponseBytes: 16384,
    fetchImpl: async () => new Response("x".repeat(16385), {
      headers: { "content-length": "16385" }
    })
  });
  const boundedFetch = calls.discovery[0][4][client.customFetch];
  await assert.rejects(
    boundedFetch("https://identity.example.test/oversized", {}),
    /size limit/
  );
});


test("bounds discovery network time and returns a sanitized failure without provider details", async () => {
  const secret = "private-provider-error-detail";
  const { client } = fakeClient({
    client: {
      async discovery(issuerUrl, id, credentials, auth, options) {
        await options[this.customFetch]("https://identity.example.test/.well-known/openid-configuration", {});
        throw new Error(secret);
      }
    }
  });
  await assert.rejects(
    createOpenIdClientAdapter({
      issuer, clientId, clientSecret: "test-client-credential-value",
      redirectUri, client, timeoutMs: 1000,
      fetchImpl: (_url, { signal }) => new Promise((_resolve, reject) => {
        if (signal.aborted) reject(signal.reason);
        else signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      })
    }),
    error => error.message === "OIDC provider discovery failed." && !error.message.includes(secret)
  );
});

test("propagates caller cancellation to the bounded OIDC upstream request", async () => {
  let boundedFetch;
  const { client } = fakeClient({
    client: {
      async discovery(...args) {
        boundedFetch = args[4][this.customFetch];
        return { serverMetadata: () => ({ ...metadata }) };
      }
    }
  });
  await createOpenIdClientAdapter({
    issuer, clientId, clientSecret: "test-client-credential-value", redirectUri, client,
    fetchImpl: (_url, { signal }) => new Promise((_resolve, reject) => {
      if (signal.aborted) reject(signal.reason);
      else signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    })
  });
  const caller = new AbortController();
  const pending = boundedFetch("https://identity.example.test/metadata", {
    signal: caller.signal
  });
  caller.abort(new Error("caller cancelled"));
  await assert.rejects(pending, /caller cancelled/);
});

test("rejects discovery network errors with a stable message that does not expose credentials", async () => {
  const credential = "test-client-credential-value";
  const { client } = fakeClient({
    client: {
      async discovery() { throw new Error("request failed while using " + credential); }
    }
  });
  await assert.rejects(
    createOpenIdClientAdapter({
      issuer, clientId, clientSecret: credential, redirectUri, client
    }),
    error => error.message === "OIDC provider discovery failed." && !error.message.includes(credential)
  );
});
