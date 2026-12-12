// Explicit opt-in actual-component check; starts disposable synthetic NAWA state.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {generateKeyPair,SignJWT} from 'jose';
import {createNawaLoopbackReader} from '../lib/nawa-loopback-reader.mjs';
import {createNawaStatusAdapter} from '../lib/nawa-status-adapter.mjs';
import {createNawaLaunchContract} from '../lib/nawa-launch-contract.mjs';
import {createVerifiedSessionVerifier} from '../lib/verified-session-contract.mjs';

if(!process.env.NAWA_TEST_PYTHON||!process.env.NAWA_TEST_SOURCE)throw Error('Set NAWA_TEST_PYTHON and NAWA_TEST_SOURCE to the local Python executable and NAWA backend/src directory.');
const child=spawn(process.env.NAWA_TEST_PYTHON,['-B','checks/nawa_disposable_server.py'],{env:{...process.env,PYTHONPATH:process.env.NAWA_TEST_SOURCE,PYTHONDONTWRITEBYTECODE:'1'},stdio:['pipe','pipe','pipe']});
const lines=createInterface({input:child.stdout});let errors='';child.stderr.on('data',data=>{errors+=String(data).slice(0,2000)});
let port;
try{
 port=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Disposable NAWA startup timed out')),30000);lines.on('line',line=>{const match=/^READY (\d+)$/.exec(line);if(match){clearTimeout(timer);resolve(Number(match[1]))}});child.once('error',error=>{clearTimeout(timer);reject(error)});child.once('exit',code=>{clearTimeout(timer);reject(Error('Disposable NAWA exited before ready: '+code))})});
 const base='http://127.0.0.1:'+port;
 async function login(tenant){const r=await fetch(base+'/auth/demo',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({role:'analyst',tenant})});assert.equal(r.status,200);const body=await r.json();const match=/^nawa_session=([^;]+)/.exec(r.headers.get('set-cookie')||'');assert.ok(match);return {cookie:match[1],user:body.user,csrf:body.csrf}}
 const operations=await login('operations'),research=await login('research');
 const reader=createNawaLoopbackReader(base);
 const request={caseId:'operations-case-1',nativeSubject:operations.user.id,nativeOrganization:operations.user.tenant_id,credential:operations.cookie};
 const allowed=await reader(request);assert.equal(allowed.authorization,'allowed');assert.equal(allowed.caseId,request.caseId);assert.equal(typeof allowed.status,'string');assert.deepEqual(Object.keys(allowed).sort(),['authorization','caseId','nativeOrganization','observedAt','status'].sort());
 assert.deepEqual(await reader({...request,nativeSubject:research.user.id,nativeOrganization:research.user.tenant_id,credential:research.cookie}),{authorization:'denied'});
 assert.deepEqual(await reader({...request,nativeSubject:'other-user'}),{authorization:'denied'});
 // The signing key and identity stores are synthetic; no real IdP is contacted.
 const issuer='https://identity.example.test/realm',audience='zenith-test',handle=randomBytes(32).toString('base64url');
 const {privateKey,publicKey}=await generateKeyPair('RS256');
 const issuedAt=Math.floor(Date.now()/1000),token=await new SignJWT({sid:'synthetic-idp-session'}).setProtectedHeader({alg:'RS256'}).setIssuer(issuer).setAudience(audience).setSubject('synthetic-user').setIssuedAt(issuedAt).setExpirationTime(issuedAt+60).sign(privateKey);
 let active=true,permitted=true,enabled=true,sessionActive=true,expiresAt=(issuedAt+60)*1000;
 const verifySession=createVerifiedSessionVerifier({issuer,audience,keyResolver:publicKey,loadSession:async value=>value===handle?{active:sessionActive,loginVerified:true,idToken:token,subject:'synthetic-user',providerSessionId:'synthetic-idp-session',expiresAt}:null,isUserActive:async()=>enabled});
 const readMembership=async()=>({active,issuer,subject:'synthetic-user',organization:'synthetic-org',applications:['nawa'],nativeSubject:operations.user.id,nativeOrganization:operations.user.tenant_id});
 const launch=createNawaLaunchContract({verifySession,readMembership,launchUrl:base+'/'});
 const launchRequest={session:handle,organization:'synthetic-org'};
 assert.deepEqual(await launch(launchRequest),{state:'permitted',url:base+'/'});
 assert.deepEqual(await launch({...launchRequest,organization:'other-org'}),{state:'denied'});
 active=false;assert.deepEqual(await launch(launchRequest),{state:'denied'});active=true;
 const status=createNawaStatusAdapter({
  verifySession,
  readMembership,
  authorizeCase:async({caseId})=>permitted&&caseId==='operations-case-1',
  readNativeAccess:async()=>({nativeSubject:operations.user.id,nativeOrganization:operations.user.tenant_id,credential:operations.cookie,expiresAt}),
  readCase:reader,
 });
 const statusRequest={session:handle,organization:'synthetic-org',caseId:'operations-case-1'};
 const summary=await status(statusRequest);assert.equal(summary.state,'current');assert.equal(summary.source,'NAWA');assert.equal(summary.status,'awaiting_review');assert.deepEqual(Object.keys(summary).sort(),['state','source','observedAt','status'].sort());
 assert.deepEqual(await status({...statusRequest,organization:'other-org'}),{state:'denied'});
 active=false;assert.deepEqual(await status(statusRequest),{state:'denied'});active=true;
 permitted=false;assert.deepEqual(await status(statusRequest),{state:'denied'});permitted=true;
 enabled=false;assert.deepEqual(await status(statusRequest),{state:'denied'});enabled=true;
 sessionActive=false;assert.deepEqual(await status(statusRequest),{state:'denied'});sessionActive=true;
 const originalExpiry=expiresAt;expiresAt=Date.now()-1;assert.deepEqual(await status(statusRequest),{state:'denied'});expiresAt=originalExpiry;
 const logout=await fetch(base+'/auth/logout',{method:'POST',headers:{Cookie:'nawa_session='+operations.cookie,'X-CSRF-Token':operations.csrf}});assert.equal(logout.status,204);
 assert.deepEqual(await reader(request),{authorization:'denied'});
 assert.deepEqual(await status(statusRequest),{state:'denied'});
 console.log('PASS: synthetic permitted launch decision and signed identity with disposable NAWA HTTP status, minimal projection, denial and native logout revocation.');
}finally{
 lines.close();child.stdin.end('stop\n');
 if(child.exitCode===null){const exited=once(child,'exit');const timer=setTimeout(()=>child.kill(),5000);await exited;clearTimeout(timer)}
 if(child.exitCode!==0){console.error('Disposable server exit:',child.exitCode,errors.replace(/nawa_session=[^\s;]+/g,'[redacted]').slice(0,500));process.exitCode=1}
}
