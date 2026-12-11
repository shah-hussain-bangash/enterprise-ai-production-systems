import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readdirSync,readFileSync,writeFileSync,chmodSync,unlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {createLocalSessionStore} from '../lib/local-session-store.mjs';

test('session handles are opaque, persistent across store instances and revoked on logout',t=>{
 const dir=mkdtempSync(join(tmpdir(),'zenith-session-test-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const now=1800000000000,first=createLocalSessionStore(dir,{clock:()=>now}),second=createLocalSessionStore(dir,{clock:()=>now});
 const handle=first.issue(now+60000);assert.equal(first.active(handle),true);assert.equal(second.active(handle),true);
 const files=readdirSync(dir);assert.equal(files.length,1);assert.ok(!files[0].includes(handle));assert.ok(!readFileSync(join(dir,files[0]),'utf8').includes(handle));
 assert.equal(second.revoke(handle),true);assert.equal(first.active(handle),false);assert.equal(first.revoke(handle),true);
});
test('expiration, malformed handles and corrupted records fail closed',t=>{
 const dir=mkdtempSync(join(tmpdir(),'zenith-session-test-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 let now=1800000000000;const store=createLocalSessionStore(dir,{clock:()=>now}),handle=store.issue(now+1000);
 assert.equal(store.active('../secret'),false);now+=1000;assert.equal(store.active(handle),false);
 const fresh=store.issue(now+1000),files=readdirSync(dir);for(const f of files)writeFileSync(join(dir,f),'not-json');assert.equal(store.active(fresh),false);
 assert.throws(()=>store.issue(now+8*60*60*1000+1));
});
test('a different process observes a revoked handle',t=>{
 const dir=mkdtempSync(join(tmpdir(),'zenith-session-test-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const store=createLocalSessionStore(dir),handle=store.issue(Date.now()+60000);assert.equal(store.revoke(handle),true);
 const source=`import {createLocalSessionStore} from ${JSON.stringify(new URL('../lib/local-session-store.mjs',import.meta.url).href)};process.exit(createLocalSessionStore(process.argv[1]).active(process.argv[2])?1:0)`;
 const child=spawnSync(process.execPath,['--input-type=module','-e',source,dir,handle],{encoding:'utf8'});assert.equal(child.status,0,child.stderr);
});
test('missing or non-private stores fail closed',t=>{
 const dir=mkdtempSync(join(tmpdir(),'zenith-session-test-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const store=createLocalSessionStore(dir),handle=store.issue(Date.now()+60000);
 if(process.platform!=='win32'){chmodSync(dir,0o755);assert.equal(store.active(handle),false);assert.throws(()=>store.issue(Date.now()+60000));chmodSync(dir,0o700)}
 rmSync(dir,{recursive:true,force:true});assert.equal(store.active(handle),false);assert.throws(()=>store.issue(Date.now()+60000));
});
test('bounded issuance prunes old expired sessions and leaves live sessions intact',t=>{
 const dir=mkdtempSync(join(tmpdir(),'zenith-session-test-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 let now=1800000000000;const store=createLocalSessionStore(dir,{clock:()=>now,maxEntries:2});
 const expired=store.issue(now+1000),live=store.issue(now+200000);assert.throws(()=>store.issue(now+300000),/capacity/);
 now+=62000;const fresh=store.issue(now+1000);assert.equal(store.active(expired),false);assert.equal(store.active(live),true);assert.equal(store.active(fresh),true);
 writeFileSync(join(dir,'.issue.lock'),'');assert.throws(()=>store.issue(now+1000));assert.equal(store.active(live),true);
});
test('concurrent processes cannot exceed the local issuance limit',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'zenith-session-test-')),workers=[];t.after(()=>{for(const child of workers)if(child.exitCode===null)child.kill();rmSync(dir,{recursive:true,force:true})});
 const moduleUrl=new URL('../lib/local-session-store.mjs',import.meta.url).href;
 const source=`import {createLocalSessionStore} from ${JSON.stringify(moduleUrl)};const store=createLocalSessionStore(process.argv[1],{maxEntries:4});console.log('READY');process.stdin.once('data',()=>{try{store.issue(Date.now()+60000);process.exit(0)}catch{process.exit(2)}})`;
 const ready=[],exits=[];
 for(let i=0;i<8;i++){const child=spawn(process.execPath,['--input-type=module','-e',source,dir],{stdio:['pipe','pipe','pipe']});workers.push(child);ready.push(once(child.stdout,'data'));exits.push(once(child,'exit'))}
 await Promise.all(ready);for(const child of workers)child.stdin.end('go');
 const results=(await Promise.all(exits)).map(([code])=>code);assert.ok(results.every(code=>code===0||code===2));
 const created=results.filter(code=>code===0).length;assert.ok(created>=1&&created<=4);assert.equal(readdirSync(dir).filter(name=>/^[a-f0-9]{64}\.json$/.test(name)).length,created);assert.ok(!readdirSync(dir).includes('.issue.lock'));
});
test('an interrupted issuer leaves a lock and requires recovery before new sessions',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'zenith-session-test-'));let worker;t.after(()=>{if(worker&&worker.exitCode===null)worker.kill();rmSync(dir,{recursive:true,force:true})});
 const store=createLocalSessionStore(dir),existing=store.issue(Date.now()+60000),lock=join(dir,'.issue.lock');
 const source=`import {openSync} from 'node:fs';openSync(process.argv[1],'wx',0o600);console.log('READY');setInterval(()=>{},1000)`;
 worker=spawn(process.execPath,['--input-type=module','-e',source,lock],{stdio:['ignore','pipe','pipe']});await once(worker.stdout,'data');const exited=once(worker,'exit');worker.kill();await exited;
 assert.throws(()=>store.issue(Date.now()+60000));assert.equal(store.active(existing),true);
 // Recovery is safe here only because this disposable worker is confirmed stopped.
 unlinkSync(lock);const next=store.issue(Date.now()+60000);assert.equal(store.active(next),true);
});
