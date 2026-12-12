import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createAssignedNawaReader} from '../lib/nawa-assigned-reader.mjs';

test('assigned reader accepts only a minimal native status and matching identity',async t=>{
 let mode='allowed',me=0;const cookie='synthetic_cookie_1234567890123456';
 const server=createServer((req,res)=>{
  assert.equal(req.headers.cookie,'nawa_session='+cookie);
  if(req.url==='/auth/me'){me++;res.writeHead(200,{'content-type':'application/json'});return res.end(JSON.stringify({user:{id:mode==='changed'&&me>1?'other':'user',tenant_id:'org'}}))}
  assert.equal(req.url,'/api/v1/cases/case-1/status-summary');
  if(mode==='denied'){res.writeHead(404);return res.end()}
  res.writeHead(200,{'content-type':'application/json'});return res.end(JSON.stringify({source:'NAWA',status:'draft',observedAt:'2026-12-12T00:00:00Z',...(mode==='extra'?{document:'private'}:{})}));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve)}));
 const reader=createAssignedNawaReader('http://127.0.0.1:'+server.address().port),input={caseId:'case-1',nativeSubject:'user',nativeOrganization:'org',credential:cookie};
 assert.deepEqual(await reader(input),{authorization:'allowed',caseId:'case-1',nativeOrganization:'org',status:'draft',observedAt:Date.parse('2026-12-12T00:00:00Z')});
 mode='denied';me=0;assert.deepEqual(await reader(input),{authorization:'denied'});
 mode='changed';me=0;assert.deepEqual(await reader(input),{authorization:'denied'});
 mode='extra';me=0;await assert.rejects(()=>reader(input));
});
