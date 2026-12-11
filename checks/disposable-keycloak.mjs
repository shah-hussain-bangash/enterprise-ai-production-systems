// Local, synthetic Keycloak contract rehearsal. No existing container or volume is used.
// Exercises protocol-level synthetic login; it is not a rendered-browser acceptance test.
import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createLocalJWKSet,jwtVerify} from 'jose';
import {createVerifiedSessionVerifier} from '../lib/verified-session-contract.mjs';

const run=promisify(execFile),secret=()=>randomBytes(32).toString('base64url');
const container='zenith-idp-test-'+randomBytes(8).toString('hex');
const adminPassword=secret(),userPassword=secret(),clientSecret=secret(),handle=secret();
const image='quay.io/keycloak/keycloak:26.8.2';
const realm='zenith-synthetic',issuer='https://identity.example.test/realms/'+realm,clientId='zenith-synthetic-client';
let started=false;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function json(response,label){if(!response.ok){let code='';try{const body=await response.json();if(typeof body.error==='string'&&/^[a-z_]{1,40}$/.test(body.error))code=' ('+body.error+')'}catch{}throw Error(label+' returned HTTP '+response.status+code)}return response.json()}
try{
 await run('docker',['run','-d','--rm','--pull=never','--name',container,'--label','com.zenith.test=disposable','-p','127.0.0.1::8080','-e','KC_BOOTSTRAP_ADMIN_USERNAME=synthetic-admin','-e','KC_BOOTSTRAP_ADMIN_PASSWORD',image,'start-dev','--hostname=https://identity.example.test'],{env:{...process.env,KC_BOOTSTRAP_ADMIN_PASSWORD:adminPassword},timeout:30000});started=true;
 const portResult=await run('docker',['port',container,'8080/tcp']);const match=/^127\.0\.0\.1:(\d+)\s*$/.exec(portResult.stdout);if(!match)throw Error('Disposable identity port was not loopback');
 const base='http://127.0.0.1:'+match[1];
 let ready=false;for(let i=0;i<90;i++){try{const r=await fetch(base+'/realms/master/.well-known/openid-configuration',{signal:AbortSignal.timeout(1000)});if(r.ok){ready=true;break}}catch{}await sleep(1000)}
 if(!ready)throw Error('Disposable identity provider did not become ready');
 const form=values=>new URLSearchParams(values);
 const admin=await json(await fetch(base+'/realms/master/protocol/openid-connect/token',{method:'POST',body:form({grant_type:'password',client_id:'admin-cli',username:'synthetic-admin',password:adminPassword})}),'Admin authentication');
 const headers={Authorization:'Bearer '+admin.access_token,'Content-Type':'application/json'};
 async function create(path,body,label){const r=await fetch(base+path,{method:'POST',headers,body:JSON.stringify(body)});if(r.status!==201)throw Error(label+' returned HTTP '+r.status);return r}
 await create('/admin/realms',{realm,enabled:true,sslRequired:'none'},'Realm creation');
 const redirectUri='http://127.0.0.1/callback';
 await create('/admin/realms/'+realm+'/clients',{clientId,enabled:true,publicClient:false,clientAuthenticatorType:'client-secret',secret:clientSecret,directAccessGrantsEnabled:true,standardFlowEnabled:true,redirectUris:[redirectUri],attributes:{'pkce.code.challenge.method':'S256'}},'Client creation');
 const created=await create('/admin/realms/'+realm+'/users',{username:'synthetic-user',email:'synthetic@example.invalid',firstName:'Synthetic',lastName:'User',enabled:true,emailVerified:true,credentials:[{type:'password',value:userPassword,temporary:false}]},'User creation');
 const location=created.headers.get('location')||'',userId=location.split('/').pop();if(!/^[A-Za-z0-9-]+$/.test(userId||''))throw Error('User identifier unavailable');
 const issued=await json(await fetch(base+'/realms/'+realm+'/protocol/openid-connect/token',{method:'POST',body:form({grant_type:'password',client_id:clientId,client_secret:clientSecret,username:'synthetic-user',password:userPassword,scope:'openid'})}),'Synthetic token request');
 if(typeof issued.id_token!=='string')throw Error('Identity provider did not issue an ID token');
 const jwks=await json(await fetch(base+'/realms/'+realm+'/protocol/openid-connect/certs'),'Signing keys');
 // Exercise the authorization-code exchange through the isolated IdP over HTTP.
 // The form and redirect are handled as protocol messages, not in a browser.
 async function authorize(){
 const state=secret(),nonce=secret(),verifier=secret(),challenge=createHash('sha256').update(verifier).digest('base64url');
 const params=form({client_id:clientId,redirect_uri:redirectUri,response_type:'code',scope:'openid',state,nonce,code_challenge:challenge,code_challenge_method:'S256'});
 const authorization=await fetch(base+'/realms/'+realm+'/protocol/openid-connect/auth?'+params,{redirect:'manual'});
 if(authorization.status!==200)throw Error('Authorization form returned HTTP '+authorization.status);
 const html=await authorization.text(),formTag=html.match(/<form\b[^>]*id="kc-form-login"[^>]*>/i)?.[0];
 const action=formTag?.match(/\baction="([^"]+)"/i)?.[1]?.replaceAll('&amp;','&');
 if(!action)throw Error('Synthetic login form was not recognized');
 const actionUrl=new URL(action);if(actionUrl.hostname!=='identity.example.test')throw Error('Unexpected identity form destination');
 const cookies=authorization.headers.getSetCookie().map(v=>v.split(';',1)[0]).join('; ');
 const login=await fetch(base+actionUrl.pathname+actionUrl.search,{method:'POST',headers:{Cookie:cookies,'Content-Type':'application/x-www-form-urlencoded'},body:form({username:'synthetic-user',password:userPassword,credentialId:''}),redirect:'manual'});
 const destination=login.headers.get('location');if(login.status!==302||!destination)throw Error('Synthetic authorization did not redirect');
 const callback=new URL(destination);if(callback.origin+callback.pathname!==redirectUri||callback.searchParams.get('state')!==state||!callback.searchParams.get('code'))throw Error('OIDC state or redirect did not match');
 return {code:callback.searchParams.get('code'),verifier,nonce};
 }
 const first=await authorize();
 const codeResult=await json(await fetch(base+'/realms/'+realm+'/protocol/openid-connect/token',{method:'POST',body:form({grant_type:'authorization_code',client_id:clientId,client_secret:clientSecret,code:first.code,redirect_uri:redirectUri,code_verifier:first.verifier})}),'Authorization-code exchange');
 const signed=await jwtVerify(codeResult.id_token,createLocalJWKSet(jwks),{issuer,audience:clientId,algorithms:['RS256']});
 if(signed.payload.nonce!==first.nonce||signed.payload.sub!==userId)throw Error('OIDC nonce or subject did not match');
 const second=await authorize();
 const invalidVerifier=await fetch(base+'/realms/'+realm+'/protocol/openid-connect/token',{method:'POST',body:form({grant_type:'authorization_code',client_id:clientId,client_secret:clientSecret,code:second.code,redirect_uri:redirectUri,code_verifier:secret()})});
 assert.equal(invalidVerifier.status,400,'Incorrect PKCE verifier must be rejected');
 // The configured issuer is a synthetic HTTPS identifier; transport is isolated loopback HTTP.
 const tokenPayload=JSON.parse(Buffer.from(issued.id_token.split('.')[1],'base64url').toString('utf8'));
 const record={active:true,loginVerified:true,idToken:issued.id_token,subject:userId,providerSessionId:tokenPayload.sid,expiresAt:Date.now()+30000};
 let revoked=false;
 const verify=createVerifiedSessionVerifier({issuer,audience:clientId,keyResolver:createLocalJWKSet(jwks),loadSession:async h=>h===handle?{...record,active:!revoked}:null,isUserActive:async(iss,sub)=>{if(iss!==issuer||sub!==userId)return false;const r=await fetch(base+'/admin/realms/'+realm+'/users/'+userId,{headers});return r.ok&&(await r.json()).enabled===true}});
 const valid=await verify(handle);assert.equal(valid?.kind,'verified_user');assert.equal(valid?.subject,userId);
 const wrong=createVerifiedSessionVerifier({issuer,audience:'wrong-audience',keyResolver:createLocalJWKSet(jwks),loadSession:async()=>record,isUserActive:async()=>true});assert.equal(await wrong(handle),null);
 revoked=true;assert.equal(await verify(handle),null);revoked=false;
 const update=await fetch(base+'/admin/realms/'+realm+'/users/'+userId,{method:'PUT',headers,body:JSON.stringify({enabled:false})});if(!update.ok)throw Error('Synthetic account disable failed: HTTP '+update.status);
 assert.equal(await verify(handle),null);
 console.log('PASS: disposable Keycloak authorization-code PKCE/state/nonce exchange, signed token, wrong audience, local session revocation and disabled account checks. Protocol-level synthetic login; no browser or production identity acceptance.');
}finally{
 if(started){try{await run('docker',['stop','--time','10',container],{timeout:20000})}catch{console.error('Disposable container cleanup failed:',container);process.exitCode=1}}
}
