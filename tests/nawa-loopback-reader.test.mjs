import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createNawaLoopbackReader} from '../lib/nawa-loopback-reader.mjs';

test('local NAWA-shaped reader validates native identity and projects only status',async t=>{
 const credential='synthetic_cookie_1234567890123456';let mode='ok',meCalls=0;
 const server=createServer((req,res)=>{
  assert.equal(req.headers.cookie,'nawa_session='+credential);
  if(mode==='timeout')return;
  if(mode==='redirect'){res.writeHead(302,{location:'http://example.invalid/'});return res.end()}
  if(req.url==='/auth/me'){
   meCalls++;if(mode==='revoked'&&meCalls>1){res.writeHead(401);return res.end()}
   res.writeHead(200,{'content-type':'application/json'});return res.end(JSON.stringify({user:{id:mode==='user-changed'&&meCalls>1?'other-user':'native-user',tenant_id:mode==='wrong-tenant'||mode==='tenant-changed'&&meCalls>1?'wrong':'native-org',email:'private@example.invalid'},csrf:'private'}));
  }
  assert.equal(req.url,'/api/v1/cases/case-1');
  if(mode==='denied'){res.writeHead(404);return res.end()}
  if(mode==='oversized'){res.writeHead(200,{'content-type':'application/json'});return res.end(JSON.stringify({extra:'x'.repeat(70000)}))}
  res.writeHead(200,{'content-type':'application/json'});return res.end(JSON.stringify({id:mode==='wrong-case'?'other-case':'case-1',status:'draft',quotes:[{secret:'never-return'}]}));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve)}));
 const reader=createNawaLoopbackReader('http://127.0.0.1:'+server.address().port,{timeoutMs:100,clock:()=>1800000000000});
 const input={caseId:'case-1',nativeSubject:'native-user',nativeOrganization:'native-org',credential};
 assert.deepEqual(await reader(input),{authorization:'allowed',caseId:'case-1',nativeOrganization:'native-org',status:'draft',observedAt:1800000000000});
 for(const value of ['wrong-tenant','denied','revoked','user-changed','tenant-changed']){mode=value;meCalls=0;assert.deepEqual(await reader(input),{authorization:'denied'})}
 for(const value of ['redirect','oversized','timeout','wrong-case']){mode=value;meCalls=0;await assert.rejects(()=>reader(input))}
 mode='timeout';const controller=new AbortController();controller.abort();await assert.rejects(()=>reader({...input,signal:controller.signal}));
 const pending=new AbortController(),slowReader=createNawaLoopbackReader('http://127.0.0.1:'+server.address().port,{timeoutMs:1000});
 const request=slowReader({...input,signal:pending.signal});setTimeout(()=>pending.abort(),20);await assert.rejects(()=>request);
});

test('reader rejects unsafe endpoint and credential formats',async()=>{
 for(const base of ['https://example.com','http://localhost:8000','http://user:secret@127.0.0.1','http://127.0.0.1:8000/api'])assert.throws(()=>createNawaLoopbackReader(base));
 const reader=createNawaLoopbackReader('http://127.0.0.1:1');
 await assert.rejects(()=>reader({caseId:'../secret',nativeSubject:'user',nativeOrganization:'org',credential:'synthetic_cookie_1234567890123456'}));
 await assert.rejects(()=>reader({caseId:'case-1',nativeSubject:'user',nativeOrganization:'org',credential:'bad\r\nCookie: attack'}));
});
