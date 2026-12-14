import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
const required=(v,n,max=512)=>{if(typeof v!=="string"||!v.trim()||v.length>max)throw new TypeError(n+" is invalid.");return v;};
const hash=v=>createHash("sha256").update(v,"utf8").digest("hex");
export class PostgresSessionService {
 constructor({pool,userStore,audience,now=()=>Math.floor(Date.now()/1000),lifetimeSeconds=43200,makeId=randomUUID,makeToken=()=>randomBytes(32).toString("base64url")}) { if(!pool||typeof pool.query!=="function"||!userStore||typeof userStore.resolveVerifiedIdentity!=="function")throw new TypeError("PostgreSQL pool and trusted user store required."); this.pool=pool;this.userStore=userStore;this.audience=required(audience,"audience");this.now=now;this.lifetimeSeconds=lifetimeSeconds;this.makeId=makeId;this.makeToken=makeToken; if(!Number.isInteger(lifetimeSeconds)||lifetimeSeconds<300||lifetimeSeconds>86400)throw new RangeError("Session lifetime is invalid."); }
 async issue({issuer,subject}) { const trustedIssuer=required(issuer,"issuer"),trustedSubject=required(subject,"subject",255); const userId=await this.userStore.resolveVerifiedIdentity({issuer:trustedIssuer,subject:trustedSubject}); const token=this.makeToken(); if(typeof token!=="string"||token.length<32||token.length>256||/[\r\n]/.test(token))throw new Error("Session token generation failed."); const issuedAt=this.now(),expiresAt=issuedAt+this.lifetimeSeconds; if(!Number.isSafeInteger(issuedAt))throw new Error("Session clock unavailable."); await this.pool.query("INSERT INTO app_sessions (id,user_id,token_hash,issuer,subject,audience,issued_at,expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",[this.makeId(),userId,hash(token),trustedIssuer,trustedSubject,this.audience,issuedAt,expiresAt]); return token; }
 async verify(token) { if(typeof token!=="string"||token.length<32||token.length>256||/[\r\n]/.test(token))return null; const result=await this.pool.query("SELECT issuer,subject,audience,issued_at,expires_at FROM app_sessions WHERE token_hash=$1 AND revoked_at IS NULL AND expires_at>$2 LIMIT 1",[hash(token),this.now()]); const row=result.rows?.[0]; if(!row)return null; return Object.freeze({iss:row.issuer,sub:row.subject,aud:row.audience,iat:Number(row.issued_at),exp:Number(row.expires_at)}); }
 async issueCsrfToken(sessionToken) {
  if(typeof sessionToken!=="string"||sessionToken.length<32||sessionToken.length>256||/[\r\n]/.test(sessionToken))return null;
  const csrfToken=this.makeToken();
  if(typeof csrfToken!=="string"||csrfToken.length<32||csrfToken.length>256||/[\r\n]/.test(csrfToken))throw new Error("CSRF token generation failed.");
  const result=await this.pool.query("UPDATE app_sessions SET csrf_token_hash=$2 WHERE token_hash=$1 AND revoked_at IS NULL AND expires_at>$3 RETURNING id",[hash(sessionToken),hash(csrfToken),this.now()]);
  return result.rows?.length?csrfToken:null;
 }
 async consumeCsrfToken(sessionToken,csrfToken) {
  if(typeof sessionToken!=="string"||sessionToken.length<32||sessionToken.length>256||/[\r\n]/.test(sessionToken)||typeof csrfToken!=="string"||csrfToken.length<32||csrfToken.length>256||/[\r\n]/.test(csrfToken))return false;
  const sessionHash=hash(sessionToken),candidateHash=Buffer.from(hash(csrfToken),"hex");
  const selected=await this.pool.query("SELECT csrf_token_hash FROM app_sessions WHERE token_hash=$1 AND revoked_at IS NULL AND expires_at>$2 LIMIT 1",[sessionHash,this.now()]);
  const stored=selected.rows?.[0]?.csrf_token_hash;
  if(typeof stored!=="string"||!/^[a-f0-9]{64}$/i.test(stored))return false;
  const storedHash=Buffer.from(stored,"hex");
  if(storedHash.length!==candidateHash.length||!timingSafeEqual(storedHash,candidateHash))return false;
  const consumed=await this.pool.query("UPDATE app_sessions SET csrf_token_hash=NULL WHERE token_hash=$1 AND csrf_token_hash=$2 AND revoked_at IS NULL AND expires_at>$3 RETURNING id",[sessionHash,stored,this.now()]);
  return Boolean(consumed.rows?.length);
 }
 async revoke(token) { if(typeof token!=="string"||token.length<32||token.length>256||/[\r\n]/.test(token))return false; const result=await this.pool.query("UPDATE app_sessions SET revoked_at=$2,csrf_token_hash=NULL WHERE token_hash=$1 AND revoked_at IS NULL RETURNING id",[hash(token),this.now()]); return Boolean(result.rows?.length); }
}
