import { randomUUID } from "node:crypto";

const required = (value, name, max = 512) => {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new TypeError(name + " is invalid.");
  }
  return value;
};

export class PostgresUserStore {
  constructor({ pool, makeId = randomUUID }) {
    if (!pool || typeof pool.query !== "function") {
      throw new TypeError("A PostgreSQL-compatible query pool is required.");
    }
    this.pool = pool;
    this.makeId = makeId;
  }

  // Call only with claims returned by a trusted OIDC/session verifier.
  async resolveVerifiedIdentity({ issuer, subject }) {
    const trustedIssuer = required(issuer, "issuer", 512);
    const trustedSubject = required(subject, "subject", 255);
    let parsed;
    try { parsed = new URL(trustedIssuer); } catch { throw new TypeError("issuer must be an HTTPS URL."); }
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
      throw new TypeError("issuer must be an HTTPS URL.");
    }
    const authSubject = trustedIssuer.replace(/\/$/, "") + "|" + trustedSubject;
    const result = await this.pool.query(
      `INSERT INTO app_users (id, auth_subject)
       VALUES ($1, $2)
       ON CONFLICT (auth_subject) DO UPDATE SET auth_subject = EXCLUDED.auth_subject
       RETURNING id`,
      [this.makeId(), authSubject]
    );
    if (!result.rows?.[0]?.id) throw new Error("Unable to resolve authenticated user.");
    return result.rows[0].id;
  }
}
