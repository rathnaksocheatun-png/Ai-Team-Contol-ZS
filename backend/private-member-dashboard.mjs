const forbidden=()=>{const error=new Error("Admin authorization required.");error.code="forbidden";return error;};
const invalid=()=>{const error=new Error("Invalid pagination cursor.");error.statusCode=400;return error;};
const DEFAULT_LIMIT=50,MAX_LIMIT=100;
function parseCursor(cursor){
 if(cursor===undefined||cursor===null||cursor==="")return null;
 if(typeof cursor!=="string"||cursor.length>512)throw invalid();
 let value;try{value=JSON.parse(Buffer.from(cursor,"base64url").toString("utf8"));}catch{throw invalid();}
 if(!value||typeof value!=="object"||typeof value.createdAt!=="string"||typeof value.id!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value.id)||!Number.isFinite(Date.parse(value.createdAt)))throw invalid();
 return {createdAt:new Date(value.createdAt).toISOString(),id:value.id};
}
export class PrivateMemberDashboard{
 constructor({pool,adminSubject,issuer,authorizeAdmin}){if(!pool||typeof pool.query!=="function"||typeof adminSubject!=="string"||!adminSubject.trim()||typeof issuer!=="string"||!issuer.trim()||typeof authorizeAdmin!=="function")throw new TypeError("Private member dashboard configuration is invalid.");Object.assign(this,{pool,adminSubject,issuer,authorizeAdmin});}
 async listMembers({actor,limit=DEFAULT_LIMIT,cursor}={}){
  if(!actor||typeof actor.userId!=="string"||!actor.userId.trim()||await this.authorizeAdmin(actor)!==true)throw forbidden();
  if(!Number.isInteger(limit)||limit<1||limit>MAX_LIMIT)throw invalid();
  const parsed=parseCursor(cursor);
  const values=[this.issuer+"|"+this.adminSubject,limit+1];
  let cursorClause="";
  if(parsed){values.push(parsed.createdAt,parsed.id);cursorClause="WHERE (u.created_at,u.id)<($3::timestamptz,$4::uuid)";}
  const sql=`SELECT u.id,u.created_at,(u.auth_subject=$1) AS is_admin,
    COALESCE(s.active_sessions,0)::int AS active_sessions,s.last_seen_at
    FROM app_users u
    LEFT JOIN LATERAL (
      SELECT COUNT(*) FILTER (WHERE revoked_at IS NULL AND expires_at>floor(extract(epoch FROM now()))) AS active_sessions,
      to_timestamp(MAX(issued_at)) AS last_seen_at
      FROM app_sessions WHERE user_id=u.id
    ) s ON TRUE
    ${cursorClause}
    ORDER BY u.created_at DESC,u.id DESC LIMIT $2`;
  const result=await this.pool.query(sql,values);
  const rows=result.rows??[],hasMore=rows.length>limit,page=rows.slice(0,limit);
  const members=page.map(row=>Object.freeze({id:row.id,role:row.is_admin===true||row.is_admin==="t"?"admin":"member",registeredAt:row.created_at??null,lastSeenAt:row.last_seen_at??null,activeSessions:Number(row.active_sessions??0)}));
  const last=page.at(-1);
  const nextCursor=hasMore&&last?Buffer.from(JSON.stringify({createdAt:new Date(last.created_at).toISOString(),id:last.id})).toString("base64url"):null;
  return Object.freeze({members:Object.freeze(members),nextCursor,hasMore});
 }
}
