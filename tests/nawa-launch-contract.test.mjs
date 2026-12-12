import test from 'node:test';
import assert from 'node:assert/strict';
import {createNawaLaunchContract} from '../lib/nawa-launch-contract.mjs';
const now=1800000000000,issuer='https://identity.example.test';
const user={kind:'verified_user',issuer,subject:'synthetic-user',expiresAt:now+10000};
const member={active:true,issuer,subject:user.subject,organization:'org',applications:['nawa'],nativeSubject:'native-user',nativeOrganization:'native-org'};
const input={session:'opaque',organization:'org'};
const fixture=changes=>createNawaLaunchContract({launchUrl:'http://127.0.0.1:5173/',clock:()=>now,verifySession:async()=>user,readMembership:async()=>member,...changes});
test('launch reports unavailable when its identity provider does not respond',async()=>{
 let cancelled=false;const launch=fixture({timeoutMs:50,verifySession:(session,{signal})=>new Promise(resolve=>signal.addEventListener('abort',()=>{cancelled=true;resolve(null)},{once:true}))});
 assert.deepEqual(await launch(input),{state:'unavailable'});assert.equal(cancelled,true);assert.throws(()=>fixture({timeoutMs:0}));
});
test('launch returns only the configured local URL after identity and entitlement checks',async()=>{
 let checks=0;const launch=fixture({readMembership:async(subject,org,iss)=>{assert.equal(subject,user.subject);assert.equal(org,'org');assert.equal(iss,issuer);checks++;return member}});
 assert.deepEqual(await launch({...input,url:'http://attacker.invalid/'}),{state:'permitted',url:'http://127.0.0.1:5173/'});assert.equal(checks,2);
});
test('launch denies invalid sessions, mismatched memberships and unsafe destinations',async()=>{
 for(const bad of [null,{...user,kind:'owner'},{...user,expiresAt:now},{...user,issuer:''}])assert.deepEqual(await fixture({verifySession:async()=>bad})(input),{state:'denied'});
 for(const bad of [{...member,active:false},{...member,issuer:'https://other.example.test'},{...member,organization:'other'},{...member,applications:[]},{...member,nativeSubject:''}])assert.deepEqual(await fixture({readMembership:async()=>bad})(input),{state:'denied'});
 assert.deepEqual(await fixture()({...input,organization:'../other'}),{state:'denied'});
 for(const url of ['https://example.test/','http://localhost:5173/','http://user:pw@127.0.0.1/','http://127.0.0.1/path','http://127.0.0.1/?next=x','javascript:alert(1)'])assert.throws(()=>fixture({launchUrl:url}));
});
test('launch denies revocation, changed native mapping and expiry during lookup',async()=>{
 let calls=0;const revoked=fixture({verifySession:async()=>++calls===1?user:null});assert.deepEqual(await revoked(input),{state:'denied'});
 calls=0;const changed=fixture({readMembership:async()=>++calls===1?member:{...member,nativeSubject:'other'}});assert.deepEqual(await changed(input),{state:'denied'});
 for(const change of [{active:false},{applications:[]}]){calls=0;const revokedMember=fixture({readMembership:async()=>++calls===1?member:{...member,...change}});assert.deepEqual(await revokedMember(input),{state:'denied'})}
 let time=now;const expired=fixture({clock:()=>time,readMembership:async()=>{time=now+10000;return member}});assert.deepEqual(await expired(input),{state:'denied'});
 assert.deepEqual(await fixture({readMembership:async()=>{throw Error('private provider error')}})(input),{state:'unavailable'});
});
