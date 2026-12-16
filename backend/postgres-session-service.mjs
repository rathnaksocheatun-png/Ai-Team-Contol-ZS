import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
const required=(v,n,max=512)=>{if(typeof v!=="string"||!v.trim()||v.length>max)throw new TypeError(n+" is invalid.");return v;};
const hash=v=>createHash("sha256").update(v,"utf8").digest("hex");
const validUserId=value=>typeof value==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const validSubject=value=>typeof value==="string"&&value.length>0&&value.length<=255&&value.trim().length>0&&/^[\x20-\x7e]+$/.test(value);
const validAudience=value=>typeof value==="string"&&value.length>0&&value.length<=255&&/^[\x21-\x7e]+$/.test(value);
const validIssuer=value=>{if(typeof value!=="string"||!value.trim()||value.length>512||/[\u0000-\u0020\u007f]/.test(value))return false;try{const url=new URL(value);return url.protocol==="https:"&&Boolean(url.hostname)&&!url.username&&!url.password&&!url.search&&!url.hash&&(url.href===value||url.origin===value);}catch{return false;}};
const clockSeconds=now=>{const value=Number(now());if(!Number.isSafeInteger(value)||value<0)throw new Error("Session clock unavailable.");return value;};
const persistedSeconds=value=>{if(typeof value==="number")return Number.isSafeInteger(value)&&value>=0?value:null;if(typeof value!=="string"||!/^(0|[1-9]\d*)$/.test(value))return null;const parsed=Number(value);return Number.isSafeInteger(parsed)?parsed:null;};
export class PostgresSessionService {
 constructor({pool,userStore,audience,now=()=>Math.floor(Date.now()/1000),lifetimeSeconds=43200,makeId=randomUUID,makeToken=()=>randomBytes(32).toString("base64url")}) { if(!pool||typeof pool.query!=="function"||!userStore||typeof userStore.resolveVerifiedIdentity!=="function")throw new TypeError("PostgreSQL pool and trusted user store required."); this.pool=pool;this.userStore=userStore;if(!validAudience(audience))throw new TypeError("audience is invalid.");this.audience=audience;this.now=now;this.lifetimeSeconds=lifetimeSeconds;this.makeId=makeId;this.makeToken=makeToken; if(!Number.isInteger(lifetimeSeconds)||lifetimeSeconds<300||lifetimeSeconds>86400)throw new RangeError("Session lifetime is invalid."); }
 async issue({issuer,subject}) { const trustedIssuer=required(issuer,"issuer");if(!validIssuer(trustedIssuer))throw new TypeError("issuer is invalid.");const trustedSubject=required(subject,"subject",255);if(!validSubject(trustedSubject))throw new TypeError("subject is invalid."); const issuedAt=clockSeconds(this.now),expiresAt=issuedAt+this.lifetimeSeconds; if(!Number.isSafeInteger(expiresAt)||expiresAt<=issuedAt)throw new Error("Session expiry unavailable."); const userId=await this.userStore.resolveVerifiedIdentity({issuer:trustedIssuer,subject:trustedSubject}); if(!validUserId(userId))throw new Error("Authenticated user identity is invalid."); const sessionId=this.makeId(); if(!validUserId(sessionId))throw new Error("Session identifier generation failed."); const token=this.makeToken(); if(typeof token!=="string"||token.length<32||token.length>256||/[\r\n]/.test(token))throw new Error("Session token generation failed."); await this.pool.query("INSERT INTO app_sessions (id,user_id,token_hash,issuer,subject,audience,issued_at,expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",[sessionId,userId,hash(token),trustedIssuer,trustedSubject,this.audience,issuedAt,expiresAt]); return token; }
 async verify(token) { if(typeof token!=="string"||token.length<32||token.length>256||/[\r\n]/.test(token))return null; const current=clockSeconds(this.now); const result=await this.pool.query("SELECT issuer,subject,audience,issued_at,expires_at FROM app_sessions WHERE token_hash=$1 AND revoked_at IS NULL AND expires_at>$2 LIMIT 1",[hash(token),current]); const row=result.rows?.[0]; if(!row)return null; const issuedAt=persistedSeconds(row.issued_at),expiresAt=persistedSeconds(row.expires_at); if(!validIssuer(row.issuer)||!validSubject(row.subject)||typeof row.audience!=="string"||row.audience!==this.audience||issuedAt===null||issuedAt>current||expiresAt===null||expiresAt<=current||expiresAt<=issuedAt||expiresAt-issuedAt>this.lifetimeSeconds)return null; return Object.freeze({iss:row.issuer,sub:row.subject,aud:row.audience,iat:issuedAt,exp:expiresAt}); }
 async issueCsrfToken(sessionToken) {
  if(typeof sessionToken!=="string"||sessionToken.length<32||sessionToken.length>256||/[\r\n]/.test(sessionToken))return null;
  const current=clockSeconds(this.now),csrfToken=this.makeToken();
  if(typeof csrfToken!=="string"||csrfToken.length<32||csrfToken.length>256||/[\r\n]/.test(csrfToken))throw new Error("CSRF token generation failed.");
  const result=await this.pool.query("UPDATE app_sessions SET csrf_token_hash=$2 WHERE token_hash=$1 AND revoked_at IS NULL AND expires_at>$3 RETURNING id",[hash(sessionToken),hash(csrfToken),current]);
  return result.rows?.length?csrfToken:null;
 }
 async consumeCsrfToken(sessionToken,csrfToken) {
  if(typeof sessionToken!=="string"||sessionToken.length<32||sessionToken.length>256||/[\r\n]/.test(sessionToken)||typeof csrfToken!=="string"||csrfToken.length<32||csrfToken.length>256||/[\r\n]/.test(csrfToken))return false;
  const current=clockSeconds(this.now),sessionHash=hash(sessionToken),candidateHash=Buffer.from(hash(csrfToken),"hex");
  const selected=await this.pool.query("SELECT csrf_token_hash FROM app_sessions WHERE token_hash=$1 AND revoked_at IS NULL AND expires_at>$2 LIMIT 1",[sessionHash,current]);
  const stored=selected.rows?.[0]?.csrf_token_hash;
  if(typeof stored!=="string"||!/^[a-f0-9]{64}$/i.test(stored))return false;
  const storedHash=Buffer.from(stored,"hex");
  if(storedHash.length!==candidateHash.length||!timingSafeEqual(storedHash,candidateHash))return false;
  const consumed=await this.pool.query("UPDATE app_sessions SET csrf_token_hash=NULL WHERE token_hash=$1 AND csrf_token_hash=$2 AND revoked_at IS NULL AND expires_at>$3 RETURNING id",[sessionHash,stored,clockSeconds(this.now)]);
  return Boolean(consumed.rows?.length);
 }
 async revoke(token) { if(typeof token!=="string"||token.length<32||token.length>256||/[\r\n]/.test(token))return false; const result=await this.pool.query("UPDATE app_sessions SET revoked_at=$2,csrf_token_hash=NULL WHERE token_hash=$1 AND revoked_at IS NULL RETURNING id",[hash(token),clockSeconds(this.now)]); return Boolean(result.rows?.length); }
 async cleanupExpired({limit=100}={}) {
  if(!Number.isSafeInteger(limit)||limit<1||limit>1000)throw new RangeError("Session cleanup batch size is invalid.");
  const current=clockSeconds(this.now);
  const result=await this.pool.query(
   "WITH expired AS (SELECT id FROM app_sessions WHERE expires_at <= $1 ORDER BY expires_at,id LIMIT $2 FOR UPDATE SKIP LOCKED), deleted AS (DELETE FROM app_sessions AS sessions USING expired WHERE sessions.id=expired.id RETURNING 1) SELECT count(*)::int AS deleted_count FROM deleted",
   [current,limit]
  );
  const count=Number(result.rows?.[0]?.deleted_count??0);
  if(!Number.isSafeInteger(count)||count<0||count>limit)throw new Error("Session cleanup result is invalid.");
  return count;
 }
}
