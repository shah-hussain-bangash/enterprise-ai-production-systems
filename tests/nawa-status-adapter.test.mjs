import test from 'node:test';
import assert from 'node:assert/strict';
import {createNawaStatusAdapter} from '../lib/nawa-status-adapter.mjs';
const now=1_800_000_000_000;
function fixture(overrides={}){
 let calls=0;
 const deps={clock:()=>now,verifySession:async()=>({kind:'verified_user',issuer:'https://id.example.test',subject:'person',expiresAt:now+10000}),readMembership:async()=>({active:true,issuer:'https://id.example.test',subject:'person',organization:'org',applications:['nawa'],nativeSubject:'native-person',nativeOrganization:'native-org'}),authorizeCase:async()=>true,readNativeAccess:async()=>({nativeSubject:'native-person',nativeOrganization:'native-org',expiresAt:now+10000,credential:'private-test-credential'}),readCase:async()=>{calls++;return {authorization:'allowed',caseId:'case-1',nativeOrganization:'native-org',status:'awaiting_review',observedAt:now-1000,document:'must-not-appear',amount:123}},...overrides};
 return {run:createNawaStatusAdapter(deps),calls:()=>calls};
}
const input={session:'opaque',organization:'org',caseId:'case-1'};
test('returns unavailable on a stalled provider and never starts a later case read',async()=>{
 let resolveMembership;const delayed=new Promise(resolve=>{resolveMembership=resolve});
 const f=fixture({timeoutMs:50,readMembership:()=>delayed});
 assert.deepEqual(await f.run(input),{state:'unavailable',source:'NAWA'});
 resolveMembership({active:true,issuer:'https://id.example.test',subject:'person',organization:'org',applications:['nawa'],nativeSubject:'native-person',nativeOrganization:'native-org'});
 await new Promise(resolve=>setTimeout(resolve,10));assert.equal(f.calls(),0);
 assert.throws(()=>fixture({timeoutMs:0}));
});
test('binds membership, case authorization and delegated access to the verified issuer',async()=>{
 const issuer='https://id.example.test';let membershipReads=0,decisions=0,delegations=0;
 const f=fixture({readMembership:async(subject,org,iss)=>{assert.equal(iss,issuer);membershipReads++;return {active:true,issuer:iss,subject,organization:org,applications:['nawa'],nativeSubject:'native-person',nativeOrganization:'native-org'}},authorizeCase:async decision=>{assert.equal(decision.issuer,issuer);decisions++;return true},readNativeAccess:async(subject,native,org,iss)=>{assert.equal(iss,issuer);delegations++;return {nativeSubject:native,nativeOrganization:org,expiresAt:now+10000,credential:'fixture'}}});
 assert.equal((await f.run(input)).state,'current');assert.equal(membershipReads,3);assert.equal(decisions,3);assert.equal(delegations,1);
 const wrong=fixture({readMembership:async()=>({active:true,issuer:'https://other.example.test',subject:'person',organization:'org',applications:['nawa'],nativeSubject:'native-person',nativeOrganization:'native-org'})});assert.deepEqual(await wrong.run(input),{state:'denied'});assert.equal(wrong.calls(),0);
 let checks=0;const changed=fixture({verifySession:async()=>({kind:'verified_user',issuer:++checks===1?issuer:'https://other.example.test',subject:'person',expiresAt:now+10000})});assert.deepEqual(await changed.run(input),{state:'denied'});
});
test('returns only a minimal authorized fresh status',async()=>{const f=fixture(),r=await f.run(input);assert.deepEqual(r,{state:'current',source:'NAWA',observedAt:new Date(now-1000).toISOString(),status:'awaiting_review'});assert.equal(f.calls(),1)});
test('returns native needs-information and failed statuses without exposing case contents',async()=>{
 for(const status of ['needs_information','failed']){
  const f=fixture({readCase:async()=>({authorization:'allowed',caseId:'case-1',nativeOrganization:'native-org',status,observedAt:now,document:'private'})});
  assert.deepEqual(await f.run(input),{state:'current',source:'NAWA',observedAt:new Date(now).toISOString(),status});
 }
});
test('rejects owner sessions, expired sessions and unsafe identifiers',async()=>{for(const user of [{kind:'owner',subject:'person',expiresAt:now+1000},{kind:'verified_user',issuer:'https://id.example.test',subject:'person',expiresAt:now}]){const f=fixture({verifySession:async()=>user});assert.deepEqual(await f.run(input),{state:'denied'});assert.equal(f.calls(),0)}assert.deepEqual(await fixture().run({...input,caseId:'../secret'}),{state:'denied'})});
test('denies wrong organizations, absent entitlement and revoked membership before native access',async()=>{for(const changes of [{active:false},{organization:'wrong'},{applications:[]}]){const f=fixture({readMembership:async()=>({active:true,issuer:'https://id.example.test',subject:'person',organization:'org',applications:['nawa'],nativeSubject:'native-person',nativeOrganization:'native-org',...changes})});assert.deepEqual(await f.run(input),{state:'denied'});assert.equal(f.calls(),0)}});
test('denies expired or mismatched delegated native identities',async()=>{for(const access of [{nativeSubject:'native-person',nativeOrganization:'native-org',expiresAt:now},{nativeSubject:'other',nativeOrganization:'native-org',expiresAt:now+1000}]){const f=fixture({readNativeAccess:async()=>access});assert.deepEqual(await f.run(input),{state:'denied'});assert.equal(f.calls(),0)}});
test('does not initiate native access or a case read after credentials expire',async()=>{
 let time=now,accessCalls=0;
 const expiredBeforeAccess=fixture({clock:()=>time,authorizeCase:async()=>{time=now+10000;return true},readNativeAccess:async()=>{accessCalls++;return null}});
 assert.deepEqual(await expiredBeforeAccess.run(input),{state:'denied'});assert.equal(accessCalls,0);assert.equal(expiredBeforeAccess.calls(),0);
 time=now;const expiredDuringAccess=fixture({clock:()=>time,readNativeAccess:async()=>{time=now+10000;return {nativeSubject:'native-person',nativeOrganization:'native-org',expiresAt:now+20000,credential:'fixture'}}});
 assert.deepEqual(await expiredDuringAccess.run(input),{state:'denied'});assert.equal(expiredDuringAccess.calls(),0);
 time=now;const expiredNative=fixture({clock:()=>time,readNativeAccess:async()=>{time=now+2000;return {nativeSubject:'native-person',nativeOrganization:'native-org',expiresAt:now+1000,credential:'fixture'}}});
 assert.deepEqual(await expiredNative.run(input),{state:'denied'});assert.equal(expiredNative.calls(),0);
});
test('does not read a case when session, membership or case access is revoked during credential lookup',async()=>{
 const membership={active:true,issuer:'https://id.example.test',subject:'person',organization:'org',applications:['nawa'],nativeSubject:'native-person',nativeOrganization:'native-org'};
 let live=true;const access=async()=>{live=false;return {nativeSubject:'native-person',nativeOrganization:'native-org',expiresAt:now+10000,credential:'fixture'}};
 for(const overrides of [
  {verifySession:async()=>live?{kind:'verified_user',issuer:membership.issuer,subject:'person',expiresAt:now+10000}:null},
  {readMembership:async()=>({...membership,active:live})},
  {authorizeCase:async()=>live},
 ]){live=true;const f=fixture({...overrides,readNativeAccess:access});assert.deepEqual(await f.run(input),{state:'denied'});assert.equal(f.calls(),0)}
});
test('denies inaccessible or wrongly scoped cases',async()=>{for(const result of [{authorization:'denied'},{authorization:'allowed',caseId:'case-1',nativeOrganization:'other'}])assert.deepEqual(await fixture({readCase:async()=>result}).run(input),{state:'denied'})});
test('requires an explicit case decision and stops when it is revoked',async()=>{const blocked=fixture({authorizeCase:async()=>false});assert.deepEqual(await blocked.run(input),{state:'denied'});assert.equal(blocked.calls(),0);let calls=0;const revoked=fixture({authorizeCase:async()=>++calls===1});assert.deepEqual(await revoked.run(input),{state:'denied'})});
test('reports stale without returning its old status',async()=>{const f=fixture({readCase:async()=>({authorization:'allowed',caseId:'case-1',nativeOrganization:'native-org',status:'draft',observedAt:now-60001})});assert.deepEqual(await f.run(input),{state:'stale',source:'NAWA',observedAt:new Date(now-60001).toISOString()})});
test('sanitizes failures and rejects unknown and future observations',async()=>{for(const reader of [async()=>{throw Error('secret document')},async()=>({authorization:'allowed',caseId:'case-1',nativeOrganization:'native-org',status:'draft',observedAt:now+1}),async()=>({authorization:'allowed',caseId:'case-1',nativeOrganization:'native-org',status:'new-secret-status',observedAt:now})])assert.deepEqual(await fixture({readCase:reader}).run(input),{state:'unavailable',source:'NAWA'})});
test('denies if membership is revoked or session expires during the native read',async()=>{let reads=0;const f=fixture({readMembership:async()=>({active:++reads<=2,issuer:'https://id.example.test',subject:'person',organization:'org',applications:['nawa'],nativeSubject:'native-person',nativeOrganization:'native-org'})});assert.deepEqual(await f.run(input),{state:'denied'});assert.equal(f.calls(),1);let time=now;const expired=fixture({clock:()=>time,readCase:async()=>{time=now+10001;return {authorization:'allowed',caseId:'case-1',nativeOrganization:'native-org',status:'draft',observedAt:now}}});assert.deepEqual(await expired.run(input),{state:'denied'})});
test('does not extend an earlier verified session lifetime during a status read',async()=>{
 for(const shortCheck of [1,2]){
  let time=now,checks=0;
  const f=fixture({clock:()=>time,verifySession:async()=>({kind:'verified_user',issuer:'https://id.example.test',subject:'person',expiresAt:now+(++checks===shortCheck?1000:10000)}),readCase:async()=>{time=now+1001;return {authorization:'allowed',caseId:'case-1',nativeOrganization:'native-org',status:'draft',observedAt:now}}});
  assert.deepEqual(await f.run(input),{state:'denied'});
 }
});
