// Unwired local NAWA contract reader. The caller must supply a user-delegated
// session from trusted server-side storage; never use a shared admin session.
import {readBoundedJson} from './integration-service.mjs';
const ID=/^[A-Za-z0-9_-]{1,80}$/;
const COOKIE=/^[A-Za-z0-9_-]{24,128}$/;
export function createNawaLoopbackReader(base,{timeoutMs=3000,clock=Date.now}={}){
 const url=new URL(base);
 if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||url.username||url.password||url.pathname!=='/'||url.search||url.hash||!Number.isInteger(timeoutMs)||timeoutMs<50||timeoutMs>10000)throw new Error('Invalid local NAWA configuration');
 return async ({caseId,nativeSubject,nativeOrganization,credential,signal})=>{
  if(!ID.test(caseId||'')||!ID.test(nativeSubject||'')||!ID.test(nativeOrganization||'')||typeof credential!=='string'||!COOKIE.test(credential))throw new Error('Invalid native request');
  if(signal!==undefined&&!(signal instanceof AbortSignal))throw new Error('Invalid cancellation signal');
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
  const requestSignal=signal?AbortSignal.any([controller.signal,signal]):controller.signal;
  const get=async(path)=>{
   const response=await fetch(url.origin+path,{method:'GET',headers:{Accept:'application/json',Cookie:'nawa_session='+credential},cache:'no-store',redirect:'manual',signal:requestSignal});
   if([401,403,404].includes(response.status))return null;
   if(!response.ok||response.status>=300&&response.status<400)throw new Error('NAWA unavailable');
   return readBoundedJson(response,65536);
  };
  const matches=body=>body?.user?.id===nativeSubject&&body?.user?.tenant_id===nativeOrganization;
  try{
   if(!matches(await get('/auth/me')))return {authorization:'denied'};
   const record=await get('/api/v1/cases/'+caseId);
   if(!record)return {authorization:'denied'};
   if(record.id!==caseId||typeof record.status!=='string')throw new Error('Invalid NAWA response');
   if(!matches(await get('/auth/me')))return {authorization:'denied'};
   // Observation is local receipt time, not proof of upstream cache freshness.
   return {authorization:'allowed',caseId,nativeOrganization,status:record.status,observedAt:clock()};
  }finally{clearTimeout(timer);controller.abort()}
 };
}
