// Unwired reader for the isolated NAWA assigned-status prototype only.
import {readBoundedJson} from './integration-service.mjs';
const ID=/^[A-Za-z0-9_-]{1,80}$/;
const COOKIE=/^[A-Za-z0-9_-]{24,128}$/;
export function createAssignedNawaReader(base,{timeoutMs=3000}={}){
 const url=new URL(base);
 if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||url.username||url.password||url.pathname!=='/'||url.search||url.hash||!Number.isInteger(timeoutMs)||timeoutMs<50||timeoutMs>10000)throw new Error('Invalid local NAWA configuration');
 return async ({caseId,nativeSubject,nativeOrganization,credential,signal})=>{
  if(typeof caseId!=='string'||!ID.test(caseId)||typeof nativeSubject!=='string'||!ID.test(nativeSubject)||typeof nativeOrganization!=='string'||!ID.test(nativeOrganization)||typeof credential!=='string'||!COOKIE.test(credential)||signal!==undefined&&!(signal instanceof AbortSignal))throw new Error('Invalid native request');
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
  const requestSignal=signal?AbortSignal.any([controller.signal,signal]):controller.signal;
  const get=async(path)=>{
   const response=await fetch(url.origin+path,{method:'GET',headers:{Accept:'application/json',Cookie:'nawa_session='+credential},cache:'no-store',redirect:'manual',signal:requestSignal});
   if([401,403,404].includes(response.status))return null;
   if(!response.ok)throw new Error('NAWA unavailable');
   return readBoundedJson(response,8192);
  };
  const matches=body=>body?.user?.id===nativeSubject&&body?.user?.tenant_id===nativeOrganization;
  try{
   if(!matches(await get('/auth/me')))return {authorization:'denied'};
   const result=await get('/api/v1/cases/'+caseId+'/status-summary');
   if(!result)return {authorization:'denied'};
   if(result.source!=='NAWA'||typeof result.status!=='string'||typeof result.observedAt!=='string'||!Number.isFinite(Date.parse(result.observedAt))||Object.keys(result).sort().join(',')!=='observedAt,source,status')throw new Error('Invalid NAWA status');
   if(!matches(await get('/auth/me')))return {authorization:'denied'};
   return {authorization:'allowed',caseId,nativeOrganization,status:result.status,observedAt:Date.parse(result.observedAt)};
  }finally{clearTimeout(timer);controller.abort()}
 };
}
