import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createFixtureCaseReader} from '../lib/nawa-status-fixture-http.mjs';
import {createNawaStatusAdapter} from '../lib/nawa-status-adapter.mjs';

test('bounded synthetic HTTP status journey and denial states',async t=>{
 const now=1800000000000;let mode='ok',requests=0;
 const server=createServer((req,res)=>{requests++;assert.equal(req.url,'/fixture/cases/case-1');assert.equal(req.headers.authorization,'Bearer fixture-user');
  if(mode==='timeout')return;
  if(mode==='redirect'){res.writeHead(302,{location:'/elsewhere'});return res.end()}
  if(mode==='denied'){res.writeHead(403);return res.end()}
  if(mode==='invalid'){res.writeHead(200,{'content-type':'text/html'});return res.end('not JSON')}
  if(mode==='oversized'){res.writeHead(200,{'content-type':'application/json'});return res.end(JSON.stringify({padding:'x'.repeat(9000)}))}
  res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({id:'case-1',subject:'native-user',organization:mode==='wrong-org'?'other':'native-org',status:'draft',document:'private fixture body'}));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve)}));
 const base='http://127.0.0.1:'+server.address().port;
 const reader=createFixtureCaseReader(base,{timeoutMs:100,clock:()=>now});
 const adapter=createNawaStatusAdapter({clock:()=>now,verifySession:async()=>({kind:'verified_user',issuer:'https://id.example.test',subject:'user',expiresAt:now+10000}),readMembership:async()=>({active:true,issuer:'https://id.example.test',subject:'user',organization:'org',applications:['nawa'],nativeSubject:'native-user',nativeOrganization:'native-org'}),authorizeCase:async()=>true,readNativeAccess:async()=>({nativeSubject:'native-user',nativeOrganization:'native-org',credential:'fixture-user',expiresAt:now+10000}),readCase:reader});
 const input={session:'opaque',organization:'org',caseId:'case-1'};
 assert.deepEqual(await adapter(input),{state:'current',source:'NAWA',observedAt:new Date(now).toISOString(),status:'draft'});
 mode='denied';assert.deepEqual(await adapter(input),{state:'denied'});
 for(const value of ['redirect','invalid','oversized','wrong-org','timeout']){mode=value;assert.deepEqual(await adapter(input),{state:'unavailable',source:'NAWA'})}
 assert.equal(requests,7);
});

test('fixture reader refuses remote destinations and non-fixture credentials',async()=>{
 for(const url of ['https://example.com','http://localhost:8000','http://user:pass@127.0.0.1','http://127.0.0.1:8000/base'])assert.throws(()=>createFixtureCaseReader(url));
 const reader=createFixtureCaseReader('http://127.0.0.1:1');
 await assert.rejects(()=>reader({caseId:'case-1',nativeSubject:'user',nativeOrganization:'org',credential:'actual-native-token'}));
});
