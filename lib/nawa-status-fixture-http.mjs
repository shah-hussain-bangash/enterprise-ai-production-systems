// Synthetic local contract harness only. This is not a NAWA production client.
import {readBoundedJson} from './integration-service.mjs';
const ID=/^[A-Za-z0-9_-]{1,80}$/;
export function createFixtureCaseReader(base,{timeoutMs=1000,clock=Date.now}={}){
 const url=new URL(base);
 if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||url.username||url.password||url.pathname!=='/'||url.search||url.hash||!Number.isInteger(timeoutMs)||timeoutMs<50||timeoutMs>5000)throw new Error('Invalid synthetic fixture configuration');
 return async ({caseId,nativeSubject,nativeOrganization,credential})=>{
  if(!ID.test(caseId||'')||!ID.test(nativeSubject||'')||!ID.test(nativeOrganization||'')||typeof credential!=='string'||!/^fixture-[A-Za-z0-9_-]{1,80}$/.test(credential))throw new Error('Invalid synthetic fixture request');
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
  try{
   const response=await fetch(url.origin+'/fixture/cases/'+caseId,{method:'GET',headers:{Accept:'application/json',Authorization:'Bearer '+credential},cache:'no-store',redirect:'manual',signal:controller.signal});
   if([401,403,404].includes(response.status))return {authorization:'denied'};
   if(!response.ok||response.status>=300&&response.status<400)throw new Error('Fixture unavailable');
   const body=await readBoundedJson(response,8192);
   if(!body||body.id!==caseId||body.organization!==nativeOrganization||body.subject!==nativeSubject||typeof body.status!=='string')throw new Error('Invalid fixture response');
   return {authorization:'allowed',caseId:body.id,nativeOrganization:body.organization,status:body.status,observedAt:clock()};
  }finally{clearTimeout(timer);controller.abort()}
 };
}
