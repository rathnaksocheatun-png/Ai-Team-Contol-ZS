import test from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import * as openidClient from "openid-client";
import { createOpenIdClientAdapter } from "./openid-client-adapter.mjs";

const issuer = "https://identity.example.test/";
const clientId = "local-test-client";
const clientSecret = "local-test-credential-not-real";
const redirectUri = "https://app.example.test/auth/callback";
const state = "s".repeat(43);
const nonce = "n".repeat(43);
const verifier = "v".repeat(43);

function b64url(value) {
  return Buffer.from(value).toString("base64url");
}
function signJwt(privateKey, payload) {
  const header = b64url(JSON.stringify({ alg: "RS256", kid: "local-test-key", typ: "JWT" }));
  const body = b64url(JSON.stringify(payload));
  const input = header + "." + body;
  return input + "." + sign("RSA-SHA256", Buffer.from(input), privateKey).toString("base64url");
}
function jsonResponse(value) {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { "content-type": "application/json" }
  });
}

async function makeProvider({ wrongSigningKey = false } = {}) {
  const keyPair = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const otherPair = wrongSigningKey ? generateKeyPairSync("rsa", { modulusLength: 2048 }) : keyPair;
  const jwk = keyPair.publicKey.export({ format: "jwk" });
  const now = Math.floor(Date.now() / 1000);
  const idToken = signJwt(otherPair.privateKey, {
    iss: issuer, sub: "local-subject", aud: clientId,
    iat: now, exp: now + 600, nonce
  });
  const metadata = {
    issuer,
    authorization_endpoint: "https://identity.example.test/authorize",
    token_endpoint: "https://identity.example.test/token",
    jwks_uri: "https://identity.example.test/jwks",
    response_types_supported: ["code"],
    subject_types_supported: ["public"],
    id_token_signing_alg_values_supported: ["RS256"],
    token_endpoint_auth_methods_supported: ["client_secret_basic"],
    code_challenge_methods_supported: ["S256"]
  };
  const calls = [];
  const fetchImpl = async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    calls.push({ url: url.href, method: init.method ?? "GET", headers: new Headers(init.headers), body: init.body });
    if (url.pathname === "/jwks") return jsonResponse({ keys: [{ ...jwk, kid: "local-test-key", use: "sig", alg: "RS256" }] });
    if (url.pathname === "/token") {
      const form = new URLSearchParams(init.body);
      assert.equal(form.get("grant_type"), "authorization_code");
      assert.equal(form.get("code"), "local-auth-code");
      assert.equal(form.get("redirect_uri"), redirectUri);
      assert.equal(form.get("code_verifier"), verifier);
      assert.equal(new Headers(init.headers).get("authorization")?.startsWith("Basic "), true);
      return jsonResponse({ access_token: "local-access-token", token_type: "Bearer", expires_in: 300, id_token: idToken });
    }
    throw new Error("Unexpected local OIDC request.");
  };
  return { fetchImpl, calls, metadata };
}

function clientUsingLocalMetadata(provider) {
  return {
    ...openidClient,
    async discovery(server, requestedClientId, clientMetadata, clientAuthentication, options) {
      assert.equal(server.href, issuer);
      assert.equal(requestedClientId, clientId);
      const configuration = new openidClient.Configuration(
        provider.metadata, requestedClientId, clientMetadata, clientAuthentication
      );
      configuration[openidClient.customFetch] = options[openidClient.customFetch];
      return configuration;
    }
  };
}

async function makeAdapter(provider) {
  return createOpenIdClientAdapter({
    issuer, clientId, clientSecret, redirectUri,
    fetchImpl: provider.fetchImpl,
    client: clientUsingLocalMetadata(provider)
  });
}

test("real openid-client validates a local signed OIDC authorization-code response without external network", async () => {
  const provider = await makeProvider();
  const adapter = await makeAdapter(provider);
  const redirect = new URL(adapter.buildAuthorizationUrl({
    redirect_uri: redirectUri,
    scope: "openid profile email",
    state, nonce,
    code_challenge: b64url(createHash("sha256").update(verifier).digest()),
    code_challenge_method: "S256"
  }));
  assert.equal(redirect.origin, "https://identity.example.test");
  assert.equal(redirect.pathname, "/authorize");
  const claims = await adapter.completeAuthorizationCode({
    currentUrl: redirectUri + "?code=local-auth-code&state=" + state,
    redirectUri, codeVerifier: verifier, expectedState: state, expectedNonce: nonce,
    clientId, issuer
  });
  assert.equal(claims.iss, issuer);
  assert.equal(claims.sub, "local-subject");
  assert.equal(claims.aud, clientId);
  assert.equal(claims.nonce, nonce);
  assert.ok(provider.calls.some(call => call.url.endsWith("/jwks")));
  assert.ok(provider.calls.some(call => call.url.endsWith("/token")));
});

test("real openid-client rejects an ID token signed by an unknown key", async () => {
  const provider = await makeProvider({ wrongSigningKey: true });
  const adapter = await makeAdapter(provider);
  await assert.rejects(adapter.completeAuthorizationCode({
    currentUrl: redirectUri + "?code=local-auth-code&state=" + state,
    redirectUri, codeVerifier: verifier, expectedState: state, expectedNonce: nonce,
    clientId, issuer
  }), /authorization-code validation failed/);
});
