// Explicit synthetic local-mode check. Requires a production build.
import assert from 'node:assert/strict';
import {createServer} from 'node:net';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {once} from 'node:events';
import {mkdtempSync,rmSync,existsSync,writeFileSync,unlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {hashPassword} from '../lib/portal-auth.mjs';

if(['.env','.env.local','.env.production','.env.production.local'].some(existsSync))throw Error('Use a clean checkout with no environment files.');
const require=createRequire(import.meta.url),directory=mkdtempSync(join(tmpdir(),'zenith-session-http-'));
const reservation=createServer();await new Promise(resolve=>reservation.listen(0,'127.0.0.1',resolve));const port=reservation.address().port;await new Promise(resolve=>reservation.close(resolve));
const base='http://127.0.0.1:'+port,password='synthetic-password-for-test-only',env={PATH:process.env.PATH,SYSTEMROOT:process.env.SYSTEMROOT,WINDIR:process.env.WINDIR,TEMP:process.env.TEMP,TMP:process.env.TMP,NODE_ENV:'production',NEXT_TELEMETRY_DISABLED:'1',WORKSPACE_ACCESS_MODE:'local',PORTAL_ADMIN_EMAIL:'owner@example.invalid',PORTAL_PASSWORD_HASH:await hashPassword(password),PORTAL_SESSION_SECRET:'synthetic-session-key-for-tests-only-1234567890',PORTAL_PUBLIC_ORIGIN:base,PORTAL_SESSION_STORE:'local',PORTAL_SESSION_DIRECTORY:directory,NAWA_ENABLED:'false',FINAGENT_ENABLED:'false',SUPPLYPILOT_ENABLED:'false',INDUSTRIAL_ENABLED:'false'};
let child;
async function start(){child=spawn(process.execPath,[require.resolve('next/dist/bin/next'),'start','--hostname','127.0.0.1','--port',String(port)],{env,stdio:['ignore','ignore','pipe']});child.stderr.resume();for(let i=0;i<100;i++){try{if((await fetch(base+'/health')).ok)return}catch{}if(child.exitCode!==null)break;await new Promise(resolve=>setTimeout(resolve,100))}throw Error('Test portal did not start')}
async function stop(){if(child&&child.exitCode===null){const exited=once(child,'exit');child.kill();await exited}}
async function login(){const r=await fetch(base+'/api/auth/login',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({email:env.PORTAL_ADMIN_EMAIL,password})});assert.equal(r.status,200);return r.headers.get('set-cookie').split(';')[0]}
async function status(session){return (await fetch(base+'/api/connections',{headers:{Cookie:session}})).status}
try{
 await start();const first=await login(),second=await login();assert.equal(await status(first),200);assert.equal(await status(second),200);
 const logout=await fetch(base+'/api/auth/logout',{method:'POST',headers:{Origin:base,Cookie:first},redirect:'manual'});assert.equal(logout.status,303);
 assert.equal(await status(first),401);assert.equal(await status(second),200);
 await stop();await start();assert.equal(await status(first),401);assert.equal(await status(second),200);
 const lock=join(directory,'.issue.lock');writeFileSync(lock,'');
 const blocked=await fetch(base+'/api/auth/login',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({email:env.PORTAL_ADMIN_EMAIL,password})});assert.equal(blocked.status,503);unlinkSync(lock);assert.equal(await status(second),200);
 rmSync(directory,{recursive:true,force:true});assert.equal(await status(second),401);
 const unavailable=await fetch(base+'/api/auth/logout',{method:'POST',headers:{Origin:base,Cookie:second},redirect:'manual'});assert.equal(unavailable.status,503);
 console.log('PASS: local opt-in logout denies replay across restart, preserves another session and fails closed on unavailable state. Synthetic local state only.');
}finally{await stop();rmSync(directory,{recursive:true,force:true})}
