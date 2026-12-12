import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {authMode,hashPassword,verifyPassword,createSession,verifySession,revokeSession,allowedOrigin,consumeLoginAttempt,SESSION_SECONDS} from '../lib/portal-auth.mjs';
const env={PORTAL_ADMIN_EMAIL:'owner@example.test',PORTAL_PASSWORD_HASH:await hashPassword('synthetic-owner-only-123'),PORTAL_SESSION_SECRET:'s'.repeat(48)};
test('password hashing verifies correct credentials and rejects malformed hashes',async()=>{
 assert.equal(await verifyPassword('synthetic-owner-only-123',env.PORTAL_PASSWORD_HASH),true);
 assert.equal(await verifyPassword('incorrect-password',env.PORTAL_PASSWORD_HASH),false);
 assert.equal(await verifyPassword('x','plaintext'),false);
 await assert.rejects(()=>hashPassword('short'));
 assert.notEqual(await hashPassword('synthetic-owner-only-123'),env.PORTAL_PASSWORD_HASH);
});
test('partial owner configuration fails closed and local preview is explicit',()=>{
 assert.equal(authMode({}),'preview');assert.equal(authMode({WORKSPACE_ACCESS_MODE:'gateway'}),'gateway');
 assert.equal(authMode({PORTAL_ADMIN_EMAIL:'owner@example.test'}),'invalid');
 assert.equal(authMode({...env,PORTAL_PASSWORD_HASH:'bad'}),'invalid');assert.equal(authMode(env),'password');
});
test('signed sessions reject tampering, expiry, future issue time, changed owner and rotated keys',()=>{
 const now=100000000;const token=createSession(env,now);
 assert.equal(verifySession(token,env,now+1000),true);
 assert.equal(verifySession(token+'x',env,now),false);
 assert.equal(verifySession(token,env,now+SESSION_SECONDS*1000),false);
 assert.equal(verifySession(token,env,now-1000),false);
 assert.equal(verifySession(token,{...env,PORTAL_SESSION_SECRET:'t'.repeat(48)},now),false);
 assert.equal(verifySession(token,{...env,PORTAL_ADMIN_EMAIL:'other@example.test'},now),false);
 assert.equal(verifySession('bad',env,now),false);
});
test('origin checks reject missing, foreign and opaque origins and respect explicit HTTPS origin',()=>{
 assert.equal(allowedOrigin(null,'http://127.0.0.1:3000',{}),false);
 assert.equal(allowedOrigin('https://evil.example','http://127.0.0.1:3000',{}),false);
 assert.equal(allowedOrigin('http://127.0.0.1:3000','http://127.0.0.1:3000/api/auth/login',{}),true);
 assert.equal(allowedOrigin('null','http://127.0.0.1:3000',{}),false);
 assert.equal(allowedOrigin('https://workspace.example','http://private:3000',{PORTAL_PUBLIC_ORIGIN:'https://workspace.example'}),true);
});
test('login limiter blocks repeated attempts and recovers after its window',()=>{
 const key='fixture';for(let i=0;i<8;i++)assert.equal(consumeLoginAttempt(key,1000),true);
 assert.equal(consumeLoginAttempt(key,1000),false);assert.equal(consumeLoginAttempt(key,1000+15*60*1000),true);
});
test('opt-in local sessions reject replay after revocation and do not affect other sessions',t=>{
 const dir=mkdtempSync(join(tmpdir(),'zenith-auth-test-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const local={...env,PORTAL_SESSION_STORE:'local',PORTAL_SESSION_DIRECTORY:dir},now=1800000000000;
 const first=createSession(local,now),second=createSession(local,now);
 assert.equal(verifySession(first,local,now),true);assert.equal(verifySession(second,local,now),true);
 assert.equal(revokeSession(first,local,now),true);assert.equal(verifySession(first,local,now),false);assert.equal(verifySession(second,local,now),true);
 assert.equal(revokeSession('invalid-cookie',local,now),true);
 assert.equal(verifySession(createSession(env,now),local,now),false);
 assert.equal(authMode({...local,WORKSPACE_ACCESS_MODE:'gateway'}),'invalid');assert.equal(authMode({...env,PORTAL_SESSION_STORE:'unknown'}),'invalid');
 assert.equal(authMode({...local,PORTAL_SESSION_DIRECTORY:'\\\\server\\share'}),'invalid');
 rmSync(dir,{recursive:true,force:true});assert.equal(verifySession(second,local,now),false);assert.equal(revokeSession(second,local,now),false);
});
test('switching back to stateless sessions can revive old cookies unless the signing key changes',t=>{
 const dir=mkdtempSync(join(tmpdir(),'zenith-auth-test-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const now=1800000000000,local={...env,PORTAL_SESSION_STORE:'local',PORTAL_SESSION_DIRECTORY:dir};
 const oldCookie=createSession(env,now);
 assert.equal(verifySession(oldCookie,local,now+1000),false);
 assert.equal(verifySession(oldCookie,env,now+1000),true);
 assert.equal(verifySession(oldCookie,{...env,PORTAL_SESSION_SECRET:'r'.repeat(48)},now+1000),false);
});
