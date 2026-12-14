import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createLocalMembershipReader} from '../lib/local-membership-reader.mjs';
import {createNawaLaunchContract} from '../lib/nawa-launch-contract.mjs';
import {createNawaStatusAdapter} from '../lib/nawa-status-adapter.mjs';

const issuer='https://identity.example.test/realms/fixture',subject='synthetic-person',organization='synthetic-org';
function fixture(){
 const db=new DatabaseSync(':memory:');
 db.exec(`CREATE TABLE zenith_memberships(issuer TEXT,subject TEXT,organization TEXT,active INTEGER);
 CREATE TABLE application_entitlements(issuer TEXT,subject TEXT,organization TEXT,application TEXT,active INTEGER);
 CREATE TABLE nawa_identity_links(issuer TEXT,subject TEXT,organization TEXT,native_subject TEXT,native_organization TEXT,active INTEGER);`);
 db.prepare('INSERT INTO zenith_memberships VALUES(?,?,?,1)').run(issuer,subject,organization);
 db.prepare("INSERT INTO application_entitlements VALUES(?,?,?,'nawa',1)").run(issuer,subject,organization);
 db.prepare('INSERT INTO nawa_identity_links VALUES(?,?,?,?,?,1)').run(issuer,subject,organization,'native-person','native-org');
 return {db,read:createLocalMembershipReader({database:db})};
}
test('returns only the mapped entitlement for the exact issuer, subject and organization',async()=>{
 const {db,read}=fixture();try{
  assert.deepEqual(await read(subject,organization,issuer),{active:true,issuer,subject,organization,applications:['nawa'],nativeSubject:'native-person',nativeOrganization:'native-org'});
  for(const args of [[subject,organization,'https://other.example.test'],['other',organization,issuer],[subject,'other',issuer],["' OR 1=1 --",organization,issuer],[subject,'../other',issuer],[subject,organization,'http://identity.example.test']])assert.equal(await read(...args),null);
 }finally{db.close()}
});
test('immediately denies disabled membership, entitlement or native mapping',async()=>{
 const {db,read}=fixture();try{
  for(const table of ['zenith_memberships','application_entitlements','nawa_identity_links']){
   db.exec(`UPDATE ${table} SET active=0`);assert.equal(await read(subject,organization,issuer),null);db.exec(`UPDATE ${table} SET active=1`);
  }
 }finally{db.close()}
});
test('denies malformed or ambiguous mappings instead of choosing one',async()=>{
 const {db,read}=fixture();try{
  db.exec("UPDATE nawa_identity_links SET native_subject='../unsafe'");assert.equal(await read(subject,organization,issuer),null);
  db.exec("UPDATE nawa_identity_links SET native_subject='native-person'");
  db.prepare('INSERT INTO nawa_identity_links VALUES(?,?,?,?,?,1)').run(issuer,subject,organization,'another-person','native-org');
  assert.equal(await read(subject,organization,issuer),null);
 }finally{db.close()}
});
test('composes with launch and status contracts and denies a revoked membership during a read',async()=>{
 const {db,read}=fixture();try{
  const now=Date.now(),verifySession=async()=>({kind:'verified_user',issuer,subject,expiresAt:now+60000});
  const launch=createNawaLaunchContract({verifySession,readMembership:read,launchUrl:'http://127.0.0.1:5173'});
  assert.equal((await launch({session:'synthetic',organization})).state,'permitted');
  const status=createNawaStatusAdapter({verifySession,readMembership:read,authorizeCase:async()=>true,readNativeAccess:async()=>({nativeSubject:'native-person',nativeOrganization:'native-org',credential:'synthetic-only',expiresAt:now+60000}),readCase:async()=>{db.exec('UPDATE zenith_memberships SET active=0');return {authorization:'allowed',caseId:'case-1',nativeOrganization:'native-org',status:'draft',observedAt:now,document:'private'}}});
  assert.deepEqual(await status({session:'synthetic',organization,caseId:'case-1'}),{state:'denied'});
  assert.deepEqual(await launch({session:'synthetic',organization}),{state:'denied'});
 }finally{db.close()}
});
test('database failures are unavailable and cancelled lookups do not return membership',async()=>{
 const {db,read}=fixture();const controller=new AbortController();controller.abort();
 await assert.rejects(()=>read(subject,organization,issuer,{signal:controller.signal}));
 db.close();
 const launch=createNawaLaunchContract({verifySession:async()=>({kind:'verified_user',issuer,subject,expiresAt:Date.now()+60000}),readMembership:read,launchUrl:'http://127.0.0.1:5173'});
 assert.deepEqual(await launch({session:'synthetic',organization}),{state:'unavailable'});
});
