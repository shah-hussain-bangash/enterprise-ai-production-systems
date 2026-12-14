// Isolated protocol-level check of the built Zenith OIDC callback against a
// disposable Keycloak. It does not use a browser or existing application state.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {execFile,spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {createRequire} from 'node:module';
import {existsSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {promisify} from 'node:util';
import {hashPassword} from '../lib/portal-auth.mjs';

if(['.env','.env.local','.env.production','.env.production.local'].some(existsSync))throw Error('Use a clean checkout with no environment files for this isolated test.');
const run=promisify(execFile),require=createRequire(import.meta.url),random=()=>randomBytes(32).toString('base64url');
const container='zenith-oidc-test-'+randomBytes(8).toString('hex'),adminPassword=random(),clientSecret=random(),userPassword=random();
const image='quay.io/keycloak/keycloak:26.8.2',realm='zenith-synthetic',clientId='zenith-portal';
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let started=false,portal,sessionDirectory;
async function expectJson(response,label){if(!response.ok)throw Error(label+' returned HTTP '+response.status);return response.json()}
async function reservePort(){const server=createServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const port=server.address().port;await new Promise(resolve=>server.close(resolve));return port}
function cookie(response,name){for(const line of response.headers.getSetCookie()){const part=line.split(';',1)[0];if(part.startsWith(name+'='))return part}return ''}
try{
 await run('docker',['run','-d','--rm','--pull=never','--name',container,'--label','com.zenith.test=disposable','-p','127.0.0.1::8080','-e','KC_BOOTSTRAP_ADMIN_USERNAME=synthetic-admin','-e','KC_BOOTSTRAP_ADMIN_PASSWORD',image,'start-dev','--hostname-strict=false'],{env:{...process.env,KC_BOOTSTRAP_ADMIN_PASSWORD:adminPassword},timeout:30000});started=true;
 const bound=(await run('docker',['port',container,'8080/tcp'])).stdout.match(/^127\.0\.0\.1:(\d+)\s*$/);if(!bound)throw Error('Identity provider was not bound to loopback');
 const base='http://127.0.0.1:'+bound[1];let ready=false;
 for(let i=0;i<90;i++){try{if((await fetch(base+'/realms/master/.well-known/openid-configuration',{signal:AbortSignal.timeout(1000)})).ok){ready=true;break}}catch{}await sleep(1000)}
 if(!ready)throw Error('Disposable identity provider did not start');
 const form=object=>new URLSearchParams(object);
 const admin=await expectJson(await fetch(base+'/realms/master/protocol/openid-connect/token',{method:'POST',body:form({grant_type:'password',client_id:'admin-cli',username:'synthetic-admin',password:adminPassword})}),'Synthetic administration');
 const headers={Authorization:'Bearer '+admin.access_token,'Content-Type':'application/json'};
 async function create(path,body,label){const response=await fetch(base+path,{method:'POST',headers,body:JSON.stringify(body)});if(response.status!==201)throw Error(label+' returned HTTP '+response.status);return response}
 await create('/admin/realms',{realm,enabled:true,sslRequired:'none'},'Realm creation');
 const portalPort=await reservePort(),portalOrigin='http://127.0.0.1:'+portalPort,callback=portalOrigin+'/api/auth/oidc/callback';
 await create('/admin/realms/'+realm+'/clients',{clientId,enabled:true,publicClient:false,clientAuthenticatorType:'client-secret',secret:clientSecret,standardFlowEnabled:true,redirectUris:[callback],attributes:{'pkce.code.challenge.method':'S256'}},'Client creation');
 const created=await create('/admin/realms/'+realm+'/users',{username:'synthetic-user',email:'synthetic@example.invalid',firstName:'Synthetic',lastName:'User',enabled:true,emailVerified:true,credentials:[{type:'password',value:userPassword,temporary:false}]},'User creation');
 const userId=(created.headers.get('location')||'').split('/').pop();if(!/^[A-Za-z0-9-]+$/.test(userId||''))throw Error('Synthetic subject missing');
 const env={PATH:process.env.PATH,SYSTEMROOT:process.env.SYSTEMROOT,WINDIR:process.env.WINDIR,TEMP:process.env.TEMP,TMP:process.env.TMP,NODE_ENV:'production',NEXT_TELEMETRY_DISABLED:'1',WORKSPACE_ACCESS_MODE:'local',PORTAL_ADMIN_EMAIL:'owner@example.invalid',PORTAL_PASSWORD_HASH:await hashPassword(random()),PORTAL_SESSION_SECRET:random(),PORTAL_PUBLIC_ORIGIN:portalOrigin,PORTAL_OIDC_ENABLED:'true',PORTAL_OIDC_ISSUER:base+'/realms/'+realm,PORTAL_OIDC_CLIENT_ID:clientId,PORTAL_OIDC_CLIENT_SECRET:clientSecret,PORTAL_OIDC_SUBJECT:userId,NAWA_ENABLED:'false',FINAGENT_ENABLED:'false',SUPPLYPILOT_ENABLED:'false',INDUSTRIAL_ENABLED:'false'};
 if(process.env.ZENITH_TEST_LOCAL_SESSIONS==='1'){sessionDirectory=mkdtempSync(join(tmpdir(),'zenith-oidc-session-'));env.PORTAL_SESSION_STORE='local';env.PORTAL_SESSION_DIRECTORY=sessionDirectory}
 portal=spawn(process.execPath,[require.resolve('next/dist/bin/next'),'start','--hostname','127.0.0.1','--port',String(portalPort)],{env,stdio:['ignore','ignore','pipe']});portal.stderr.resume();
 let portalReady=false;for(let i=0;i<100;i++){try{if((await fetch(portalOrigin+'/health')).ok){portalReady=true;break}}catch{}if(portal.exitCode!==null)break;await sleep(100)}if(!portalReady)throw Error('Disposable Zenith server did not start');
 assert.equal((await fetch(portalOrigin+'/workspace',{redirect:'manual'})).status,307);
 const start=await fetch(portalOrigin+'/api/auth/oidc/start',{redirect:'manual'}),transaction=cookie(start,'zenith_oidc_tx');
 assert.equal(start.status,307);assert.ok(transaction);
 const authorizationUrl=new URL(start.headers.get('location'));assert.equal(authorizationUrl.origin,base);assert.equal(authorizationUrl.searchParams.get('redirect_uri'),callback);assert.equal(authorizationUrl.searchParams.get('code_challenge_method'),'S256');
 const authorization=await fetch(authorizationUrl,{redirect:'manual'});assert.equal(authorization.status,200);
 const html=await authorization.text(),tag=html.match(/<form\b[^>]*id="kc-form-login"[^>]*>/i)?.[0],action=tag?.match(/\baction="([^"]+)"/i)?.[1]?.replaceAll('&amp;','&');if(!action)throw Error('Synthetic login form was not recognized');
 const actionUrl=new URL(action);assert.equal(actionUrl.origin,base);
 const keycloakCookies=authorization.headers.getSetCookie().map(line=>line.split(';',1)[0]).join('; ');
 const login=await fetch(actionUrl,{method:'POST',headers:{Cookie:keycloakCookies,'Content-Type':'application/x-www-form-urlencoded'},body:form({username:'synthetic-user',password:userPassword,credentialId:''}),redirect:'manual'});
 const location=login.headers.get('location');assert.equal(login.status,302);const returned=new URL(location);assert.equal(returned.origin+returned.pathname,callback);
 const invalid=new URL(returned);invalid.searchParams.set('state',random());
 assert.equal((await fetch(invalid,{headers:{Cookie:transaction},redirect:'manual'})).status,401);
 const accepted=await fetch(returned,{headers:{Cookie:transaction},redirect:'manual'});assert.equal(accepted.status,307);
 const session=cookie(accepted,'zenith_portal_session');assert.ok(session);assert.equal((await fetch(portalOrigin+'/workspace',{headers:{Cookie:session},redirect:'manual'})).status,200);
 const logout=await fetch(portalOrigin+'/api/auth/logout',{method:'POST',headers:{Origin:portalOrigin,Cookie:session},redirect:'manual'});assert.equal(logout.status,303);assert.match(logout.headers.get('set-cookie')||'',/Max-Age=0/i);
 const replay=await fetch(portalOrigin+'/workspace',{headers:{Cookie:session},redirect:'manual'});
 if(sessionDirectory){assert.equal(replay.status,307);console.log('PASS: opt-in local session rejects OIDC cookie replay after portal logout.')}else console.log('OBSERVED: default portal cookie replay after logout returned HTTP '+replay.status+'; default-mode revocation remains an acceptance requirement.');
 console.log('PASS: disposable Keycloak and actual built Zenith OIDC start/callback, PKCE redirect, invalid state denial, workspace session and portal-cookie logout. Protocol only; owner session and shared logout remain separate.');
}finally{
 if(portal&&portal.exitCode===null){const exited=once(portal,'exit');portal.kill();await exited}
 if(started){try{await run('docker',['stop','--time','10',container],{timeout:20000})}catch{console.error('Disposable container cleanup failed:',container);process.exitCode=1}}
 if(sessionDirectory)rmSync(sessionDirectory,{recursive:true,force:true});
}
