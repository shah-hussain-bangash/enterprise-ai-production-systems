import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPair,SignJWT} from 'jose';
import {createVerifiedSessionVerifier} from '../lib/verified-session-contract.mjs';

const now=1800000000000,issuer='https://identity.example.test/realm',audience='zenith-test',handle='a'.repeat(40);
const {publicKey,privateKey}=await generateKeyPair('RS256');
const other=await generateKeyPair('RS256');
async function token({iss=issuer,aud=audience,sub='user-1',sid='idp-session-1',exp=now/1000+60,iat=now/1000,signer=privateKey,extra={}}={}){
 return new SignJWT({sid,...extra}).setProtectedHeader({alg:'RS256'}).setIssuer(iss).setAudience(aud).setSubject(sub).setIssuedAt(iat).setExpirationTime(exp).sign(signer);
}
async function setup(changes={}){
 const record={active:true,loginVerified:true,idToken:await token(),subject:'user-1',providerSessionId:'idp-session-1',expiresAt:now+60000,...changes};
 let enabled=true;const verifier=createVerifiedSessionVerifier({issuer,audience,keyResolver:publicKey,loadSession:async()=>record,isUserActive:async()=>enabled,clock:()=>now});
 return {record,verifier,disable:()=>{enabled=false}};
}
test('validates a signed token and returns only verified identity metadata',async()=>{const {verifier}=await setup();assert.deepEqual(await verifier(handle),{kind:'verified_user',subject:'user-1',issuer,expiresAt:now+60000})});
test('rejects wrong issuer, audience, signature, expired and future tokens',async()=>{for(const changes of [{iss:'https://wrong.example.test'},{aud:'other'},{signer:other.privateKey},{exp:now/1000},{iat:now/1000+1}]){const {verifier}=await setup({idToken:await token(changes)});assert.equal(await verifier(handle),null)}});
test('rejects mapping mismatch, unverified login, disabled account and expired or revoked session',async()=>{for(const changes of [{subject:'other'},{providerSessionId:'other'},{loginVerified:false},{active:false},{expiresAt:now}])assert.equal(await (await setup(changes)).verifier(handle),null);const x=await setup();x.disable();assert.equal(await x.verifier(handle),null);assert.equal(await x.verifier('owner-cookie'),null)});
test('rejects revoked sessions observed during lookup and invalid multi-audience tokens',async()=>{const record=(await setup()).record;let reads=0;const verifier=createVerifiedSessionVerifier({issuer,audience,keyResolver:publicKey,clock:()=>now,loadSession:async()=>++reads===1?record:{...record,active:false},isUserActive:async()=>true});assert.equal(await verifier(handle),null);const invalid=await setup({idToken:await token({aud:[audience,'other'],extra:{azp:'other'}})});assert.equal(await invalid.verifier(handle),null)});
