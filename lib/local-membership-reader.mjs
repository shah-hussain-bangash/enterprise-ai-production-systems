// Unwired, read-only prototype. The caller owns and secures the database and
// must provide verified identity; this reader neither authenticates users nor
// grants NAWA case access. It stores or returns no native credential.
const ORG=/^[A-Za-z0-9_-]{1,80}$/;
const NATIVE=/^[A-Za-z0-9_-]{1,80}$/;
const safeSubject=value=>typeof value==='string'&&value.length>0&&value.length<=256&&!/[\u0000-\u001f\u007f]/.test(value);
function safeIssuer(value){
 if(typeof value!=='string'||value.length>2048)return false;
 try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.search&&!u.hash}catch{return false}
}

export function createLocalMembershipReader({database}={}){
 if(!database||typeof database.prepare!=='function')throw new TypeError('Membership database required');
 // Exactly one server-maintained, active entitlement and mapping is required.
 // Parameters are always bound; caller-provided tenant names are not authority.
 const statement=database.prepare(`SELECT m.issuer,m.subject,m.organization,l.native_subject,l.native_organization
  FROM zenith_memberships m
  JOIN application_entitlements e ON e.issuer=m.issuer AND e.subject=m.subject AND e.organization=m.organization
  JOIN nawa_identity_links l ON l.issuer=m.issuer AND l.subject=m.subject AND l.organization=m.organization
  WHERE m.issuer=? AND m.subject=? AND m.organization=? AND m.active=1
    AND e.application='nawa' AND e.active=1 AND l.active=1 LIMIT 2`);
 return async function readMembership(subject,organization,issuer,{signal}={}){
  if(signal?.aborted)throw new Error('Membership lookup cancelled');
  if(!safeSubject(subject)||typeof organization!=='string'||!ORG.test(organization)||!safeIssuer(issuer))return null;
  const rows=statement.all(issuer,subject,organization);
  if(rows.length!==1)return null;
  const row=rows[0];
  if(row.issuer!==issuer||row.subject!==subject||row.organization!==organization||typeof row.native_subject!=='string'||!NATIVE.test(row.native_subject)||typeof row.native_organization!=='string'||!NATIVE.test(row.native_organization))return null;
  if(signal?.aborted)throw new Error('Membership lookup cancelled');
  return {active:true,issuer,subject,organization,applications:['nawa'],nativeSubject:row.native_subject,nativeOrganization:row.native_organization};
 };
}
