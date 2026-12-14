// Exactly one OIDC identity may pass the admin gate. No browser-controlled role flags.
export function createSingleAdminAuthorizer({pool,issuer,subject}){
 if(!pool||typeof pool.query!=="function")throw new TypeError("A database pool is required.");
 if(typeof issuer!=="string"||!issuer.trim()||issuer.length>512)throw new TypeError("A trusted OIDC issuer is required.");\n let parsedIssuer;\n try{parsedIssuer=new URL(issuer);}catch{throw new TypeError("A trusted HTTPS OIDC issuer is required.");}\n if(parsedIssuer.protocol!=="https:"||parsedIssuer.username||parsedIssuer.password)throw new TypeError("A trusted HTTPS OIDC issuer is required.");
 if(typeof subject!=="string"||!subject.trim()||subject.length>255)throw new TypeError("A single admin OIDC subject is required.");
 const authSubject=issuer+"|"+subject;
 return async function authorizeSingleAdmin(actor){
  if(!actor||typeof actor.userId!=="string"||!actor.userId.trim())return false;
  const result=await pool.query("SELECT id FROM app_users WHERE auth_subject = $1 LIMIT 1",[authSubject]);
  return result.rows?.[0]?.id===actor.userId;
 };
}
