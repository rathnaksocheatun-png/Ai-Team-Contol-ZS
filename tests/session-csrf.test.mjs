import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  buildLogoutCookie,
  buildSessionCookie,
  createCsrfToken,
  createSessionId,
  readSessionCookie,
  verifyCsrfToken
} from "../backend/security/session-csrf.mjs";

test("creates high-entropy session identifiers and validates their format", () => {
  const first = createSessionId();
  const second = createSessionId();
  assert.match(first, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(first, second);
  assert.equal(readSessionCookie("__Host-aitcc_session=" + first), first);
});

test("binds CSRF tokens to the exact session and signing secret", () => {
  const sessionId = createSessionId();
  const secret = randomBytes(32);
  const token = createCsrfToken({ sessionId, secret });
  assert.equal(verifyCsrfToken({ sessionId, secret, suppliedToken: token }), true);
  assert.equal(verifyCsrfToken({ sessionId: createSessionId(), secret, suppliedToken: token }), false);
  assert.equal(verifyCsrfToken({ sessionId, secret: randomBytes(32), suppliedToken: token }), false);
  assert.equal(verifyCsrfToken({ sessionId, secret, suppliedToken: token.slice(1) + "A" }), false);
});

test("builds secure HttpOnly SameSite session and logout cookies", () => {
  const sessionId = createSessionId();
  const cookie = buildSessionCookie({ sessionId });
  assert.match(cookie, /^__Host-aitcc_session=/);
  assert.match(cookie, /; Path=\//);
  assert.match(cookie, /; HttpOnly/);
  assert.match(cookie, /; SameSite=Lax/);
  assert.match(cookie, /; Secure/);
  assert.match(cookie, /; Max-Age=3600/);
  assert.match(buildLogoutCookie(), /; Max-Age=0/);
  assert.doesNotMatch(buildSessionCookie({ sessionId, secure: false }), /; Secure/);
  assert.throws(() => buildSessionCookie({ sessionId, maxAgeSeconds: 90000 }), /max-age/);
});

test("parses only the expected session cookie and rejects malformed headers", () => {
  const id = createSessionId();
  assert.equal(readSessionCookie("other=value; __Host-aitcc_session=" + id), id);
  assert.equal(readSessionCookie("__Host-aitcc_session=bad!"), null);
  assert.equal(readSessionCookie("__Host-aitcc_session="), null);
  assert.equal(readSessionCookie("unrelated=value"), null);
  assert.equal(readSessionCookie("x".repeat(9000)), null);
});

test("rejects invalid CSRF secret and malformed session identifiers", () => {
  assert.throws(() => createCsrfToken({ sessionId: "bad", secret: randomBytes(32) }), /session identifier/);
  assert.throws(() => createCsrfToken({ sessionId: createSessionId(), secret: Buffer.alloc(16) }), /32-byte/);
  assert.equal(verifyCsrfToken({ sessionId: "bad", secret: randomBytes(32), suppliedToken: "bad" }), false);
});
