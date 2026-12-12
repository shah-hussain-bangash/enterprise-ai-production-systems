import {createContractDeadline} from './contract-deadline.mjs';
// Unwired local launch contract. Identity and membership must come from trusted providers.
const ORG=/^[A-Za-z0-9_-]{1,80}$/;
const denied=()=>({state:'denied'});
export function createNawaLaunchContract({verifySession,readMembership,launchUrl,clock=Date.now,timeoutMs=3000}){
 if(!Number.isInteger(timeoutMs)||timeoutMs<50||timeoutMs>10000)throw new TypeError('Invalid contract timeout');
 if(![verifySession,readMembership,clock].every(x=>typeof x==='function'))throw new TypeError('Invalid launch configuration');
 let url;try{url=new URL(launchUrl)}catch{throw new TypeError('Invalid launch configuration')}
 if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw new TypeError('Invalid launch configuration');
 const target=url.origin+'/';
 return async function launch({session,organization}={}){
  if(typeof organization!=='string'||!ORG.test(organization))return denied();
  const run=createContractDeadline(timeoutMs);
  try{
   const start=clock(),user=await run(signal=>verifySession(session,{signal}));
   if(!Number.isFinite(start)||!user||user.kind!=='verified_user'||typeof user.issuer!=='string'||!user.issuer||typeof user.subject!=='string'||!user.subject||!Number.isFinite(user.expiresAt)||user.expiresAt<=start)return denied();
   const permitted=m=>m&&m.active===true&&m.issuer===user.issuer&&m.subject===user.subject&&m.organization===organization&&Array.isArray(m.applications)&&m.applications.includes('nawa')&&typeof m.nativeSubject==='string'&&!!m.nativeSubject&&typeof m.nativeOrganization==='string'&&!!m.nativeOrganization;
   const first=await run(signal=>readMembership(user.subject,organization,user.issuer,{signal}));if(!permitted(first))return denied();
   const current=await run(signal=>verifySession(session,{signal})),last=await run(signal=>readMembership(user.subject,organization,user.issuer,{signal})),end=clock();
   if(!Number.isFinite(end)||end<start||!current||current.kind!=='verified_user'||current.issuer!==user.issuer||current.subject!==user.subject||!Number.isFinite(current.expiresAt)||current.expiresAt<=end||user.expiresAt<=end||!permitted(last)||last.nativeSubject!==first.nativeSubject||last.nativeOrganization!==first.nativeOrganization)return denied();
   // This grants only a link; NAWA authenticates and authorizes independently.
   return {state:'permitted',url:target};
  }catch{return {state:'unavailable'}}
 };
}
