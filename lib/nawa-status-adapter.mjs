import {createContractDeadline} from './contract-deadline.mjs';
// Contract seam only. Not wired to a route or to the owner/OIDC session.
// Each dependency must be supplied by trusted server-side implementations.
const CASE_ID=/^[A-Za-z0-9_-]{1,80}$/;
const STATES=new Set(['draft','processing','awaiting_review','approved_simulation','rejected','cancelled','needs_information','failed']);
const unavailable=()=>({state:'unavailable',source:'NAWA'});
const denied=()=>({state:'denied'});

export function createNawaStatusAdapter({verifySession,readMembership,authorizeCase,readNativeAccess,readCase,clock=Date.now,maxAgeMs=60_000,timeoutMs=3000}){
 if(!Number.isInteger(timeoutMs)||timeoutMs<50||timeoutMs>10000)throw new TypeError('Invalid contract timeout');
 if(![verifySession,readMembership,authorizeCase,readNativeAccess,readCase,clock].every(x=>typeof x==='function')||!Number.isInteger(maxAgeMs)||maxAgeMs<1000||maxAgeMs>300_000)throw new TypeError('Invalid adapter configuration');
 return async function getStatus({session,organization,caseId}={}){
  if(typeof organization!=='string'||!CASE_ID.test(organization)||typeof caseId!=='string'||!CASE_ID.test(caseId))return denied();
  const run=createContractDeadline(timeoutMs);
  try{
   const now=clock(),user=await run(signal=>verifySession(session,{signal}));
   if(!Number.isFinite(now)||!user||user.kind!=='verified_user'||typeof user.subject!=='string'||!user.subject||typeof user.issuer!=='string'||!user.issuer||!Number.isFinite(user.expiresAt)||user.expiresAt<=now)return denied();
   const membership=await run(signal=>readMembership(user.subject,organization,user.issuer,{signal}));
   if(!membership||membership.active!==true||membership.issuer!==user.issuer||membership.subject!==user.subject||membership.organization!==organization||!Array.isArray(membership.applications)||!membership.applications.includes('nawa')||typeof membership.nativeSubject!=='string'||!membership.nativeSubject||typeof membership.nativeOrganization!=='string'||!membership.nativeOrganization)return denied();
   // Additional restriction only: NAWA must still independently authorize the read.
   if(await run(signal=>authorizeCase({issuer:user.issuer,subject:user.subject,organization,caseId,nativeSubject:membership.nativeSubject,nativeOrganization:membership.nativeOrganization,signal}))!==true)return denied();
   const beforeAccess=clock();
   if(!Number.isFinite(beforeAccess)||beforeAccess<now||user.expiresAt<=beforeAccess)return denied();
   // This provider must return user-delegated credentials; never an administrator credential.
   const access=await run(signal=>readNativeAccess(user.subject,membership.nativeSubject,membership.nativeOrganization,user.issuer,{signal}));
   const accessTime=clock();
   if(!Number.isFinite(accessTime)||accessTime<beforeAccess||user.expiresAt<=accessTime||!access||!access.credential||access.nativeSubject!==membership.nativeSubject||access.nativeOrganization!==membership.nativeOrganization||!Number.isFinite(access.expiresAt)||access.expiresAt<=accessTime)return denied();
   // Recheck trusted authorization after potentially slow credential acquisition.
   const readUser=await run(signal=>verifySession(session,{signal})),readMember=await run(signal=>readMembership(user.subject,organization,user.issuer,{signal}));
   if(!readUser||readUser.kind!=='verified_user'||readUser.issuer!==user.issuer||readUser.subject!==user.subject||!Number.isFinite(readUser.expiresAt)||!readMember||readMember.active!==true||readMember.issuer!==user.issuer||readMember.subject!==user.subject||readMember.organization!==organization||!Array.isArray(readMember.applications)||!readMember.applications.includes('nawa')||readMember.nativeSubject!==membership.nativeSubject||readMember.nativeOrganization!==membership.nativeOrganization)return denied();
   if(await run(signal=>authorizeCase({issuer:user.issuer,subject:user.subject,organization,caseId,nativeSubject:membership.nativeSubject,nativeOrganization:membership.nativeOrganization,signal}))!==true)return denied();
   const beforeRead=clock();
   if(!Number.isFinite(beforeRead)||beforeRead<accessTime||readUser.expiresAt<=beforeRead||user.expiresAt<=beforeRead||access.expiresAt<=beforeRead)return denied();
   // readCase must independently enforce native user and resource permissions.
   const result=await run(signal=>readCase({caseId,nativeSubject:membership.nativeSubject,nativeOrganization:membership.nativeOrganization,credential:access.credential,signal}));
   if(!result||result.authorization!=='allowed'||result.caseId!==caseId||result.nativeOrganization!==membership.nativeOrganization)return denied();
   const end=clock(),currentUser=await run(signal=>verifySession(session,{signal})),currentMembership=await run(signal=>readMembership(user.subject,organization,user.issuer,{signal}));
   if(!Number.isFinite(end)||end<beforeRead||!currentUser||currentUser.kind!=='verified_user'||currentUser.issuer!==user.issuer||currentUser.subject!==user.subject||!Number.isFinite(currentUser.expiresAt)||currentUser.expiresAt<=end||access.expiresAt<=end||!currentMembership||currentMembership.active!==true||currentMembership.issuer!==user.issuer||currentMembership.subject!==user.subject||currentMembership.organization!==organization||!Array.isArray(currentMembership.applications)||!currentMembership.applications.includes('nawa')||currentMembership.nativeSubject!==membership.nativeSubject||currentMembership.nativeOrganization!==membership.nativeOrganization)return denied();
   if(await run(signal=>authorizeCase({issuer:user.issuer,subject:user.subject,organization,caseId,nativeSubject:membership.nativeSubject,nativeOrganization:membership.nativeOrganization,signal}))!==true)return denied();
   const finished=clock();
   if(!Number.isFinite(finished)||finished<end||user.expiresAt<=finished||readUser.expiresAt<=finished||currentUser.expiresAt<=finished||access.expiresAt<=finished)return denied();
   if(!STATES.has(result.status)||!Number.isFinite(result.observedAt)||result.observedAt>finished)return unavailable();
   const observedAt=new Date(result.observedAt).toISOString();
   if(finished-result.observedAt>maxAgeMs)return {state:'stale',source:'NAWA',observedAt};
   return {state:'current',source:'NAWA',observedAt,status:result.status};
  }catch{return unavailable()}
 };
}
