// Explicit opt-in synthetic native HTTP rehearsal; no running service is contacted.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import {createAssignedNawaReader} from '../lib/nawa-assigned-reader.mjs';
import {createNawaStatusAdapter} from '../lib/nawa-status-adapter.mjs';

if(!process.env.NAWA_TEST_PYTHON||!process.env.NAWA_PROTOTYPE_SOURCE||!process.env.NAWA_PROTOTYPE_SERVER)throw Error('Set the disposable prototype source, server and Python paths.');
const child=spawn(process.env.NAWA_TEST_PYTHON,['-B',process.env.NAWA_PROTOTYPE_SERVER],{env:{...process.env,PYTHONPATH:process.env.NAWA_PROTOTYPE_SOURCE,PYTHONDONTWRITEBYTECODE:'1'},stdio:['pipe','pipe','pipe']});
const lines=createInterface({input:child.stdout});let errors='';child.stderr.on('data',d=>{errors+=String(d).slice(0,2000)});
try{
 const port=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Disposable server startup timed out')),30000);lines.on('line',line=>{const m=/^READY (\d+)$/.exec(line);if(m){clearTimeout(timer);resolve(Number(m[1]))}});child.once('error',e=>{clearTimeout(timer);reject(e)});child.once('exit',code=>{clearTimeout(timer);reject(Error('Disposable server exited: '+code))})});
 const base='http://127.0.0.1:'+port;
 async function login(role,tenant='operations'){const r=await fetch(base+'/auth/demo',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({role,tenant})});assert.equal(r.status,200);const body=await r.json(),cookie=/^nawa_session=([^;]+)/.exec(r.headers.get('set-cookie')||'');assert.ok(cookie);return {credential:cookie[1],user:body.user,csrf:body.csrf}}
 const analyst=await login('analyst'),reviewer=await login('reviewer'),admin=await login('admin'),foreign=await login('analyst','research');
 const reader=createAssignedNawaReader(base),request={caseId:'operations-case-1',nativeSubject:analyst.user.id,nativeOrganization:analyst.user.tenant_id,credential:analyst.credential};
 const result=await reader(request);assert.equal(result.authorization,'allowed');assert.equal(result.status,'awaiting_review');assert.deepEqual(Object.keys(result).sort(),['authorization','caseId','nativeOrganization','observedAt','status'].sort());
 assert.deepEqual(await reader({...request,nativeSubject:reviewer.user.id,credential:reviewer.credential}),{authorization:'denied'});
 assert.deepEqual(await reader({...request,nativeSubject:foreign.user.id,nativeOrganization:foreign.user.tenant_id,credential:foreign.credential}),{authorization:'denied'});
 const now=Date.now(),issuer='https://identity.example.test';let active=true;
 const adapter=createNawaStatusAdapter({verifySession:async()=>({kind:'verified_user',issuer,subject:'fixture-user',expiresAt:now+60000}),readMembership:async()=>({active,issuer,subject:'fixture-user',organization:'fixture-org',applications:['nawa'],nativeSubject:analyst.user.id,nativeOrganization:analyst.user.tenant_id}),authorizeCase:async()=>true,readNativeAccess:async()=>({...request,expiresAt:now+60000}),readCase:reader});
 const statusRequest={session:'synthetic',organization:'fixture-org',caseId:request.caseId};
 assert.equal((await adapter(statusRequest)).state,'current');
 for(const [caseId,status] of [['operations-case-4','needs_information'],['operations-case-5','failed']]){
  const summary=await adapter({...statusRequest,caseId});
  assert.equal(summary.state,'current');assert.equal(summary.status,status);
  assert.deepEqual(Object.keys(summary).sort(),['state','source','observedAt','status'].sort());
 }
 // The injected clock tests age handling of NAWA's response timestamp only;
 // it does not establish authoritative freshness of the underlying record.
 const staleAdapter=createNawaStatusAdapter({clock:()=>now+120000,verifySession:async()=>({kind:'verified_user',issuer,subject:'fixture-user',expiresAt:now+300000}),readMembership:async()=>({active,issuer,subject:'fixture-user',organization:'fixture-org',applications:['nawa'],nativeSubject:analyst.user.id,nativeOrganization:analyst.user.tenant_id}),authorizeCase:async()=>true,readNativeAccess:async()=>({...request,expiresAt:now+300000}),readCase:reader});
 const stale=await staleAdapter(statusRequest);assert.equal(stale.state,'stale');assert.deepEqual(Object.keys(stale).sort(),['state','source','observedAt'].sort());
 const revoked=await fetch(base+'/api/v1/cases/operations-case-1/assignments/'+analyst.user.id,{method:'DELETE',headers:{Cookie:'nawa_session='+admin.credential,'X-CSRF-Token':admin.csrf}});assert.equal(revoked.status,204);
 assert.deepEqual(await reader(request),{authorization:'denied'});assert.deepEqual(await adapter(statusRequest),{state:'denied'});
 const stopped=once(child,'exit');child.stdin.end('stop\n');let stopTimer;
 try{await Promise.race([stopped,new Promise((_,reject)=>{stopTimer=setTimeout(()=>reject(Error('Disposable server shutdown timed out')),5000)})])}finally{clearTimeout(stopTimer)}
 assert.equal(child.exitCode,0);
 assert.deepEqual(await adapter(statusRequest),{state:'unavailable',source:'NAWA'});
 console.log('PASS: disposable NAWA status, assignment denials and revocation, injected-clock stale response, and stopped-server unavailable response; Zenith identity and policy are fixtures.');
}finally{
 lines.close();if(!child.stdin.writableEnded)child.stdin.end('stop\n');if(child.exitCode===null){const exited=once(child,'exit');const timer=setTimeout(()=>child.kill(),5000);await exited;clearTimeout(timer)}
 if(child.exitCode!==0){console.error('Disposable server failed:',child.exitCode,errors.replace(/nawa_session=[^\s;]+/g,'[redacted]').slice(0,500));process.exitCode=1}
}
