// Experimental opt-in local mode only. The caller must keep the directory private
// and rotate session keys on restore. No multi-host guarantees are provided.
import {createHash,randomBytes} from 'node:crypto';
import {lstatSync,openSync,writeFileSync,fsyncSync,closeSync,readFileSync,unlinkSync,opendirSync} from 'node:fs';
import {join,isAbsolute} from 'node:path';

const HANDLE=/^[A-Za-z0-9_-]{43}$/;
const MAX_LIFETIME_MS=8*60*60*1000;
function key(handle){return createHash('sha256').update(handle).digest('hex')+'.json'}
export function createLocalSessionStore(directory,{clock=Date.now,maxEntries=512}={}){
 if(typeof directory!=='string'||!isAbsolute(directory)||typeof clock!=='function'||!Number.isInteger(maxEntries)||maxEntries<1||maxEntries>1000)throw new TypeError('Invalid local session store configuration');
 function checkDirectory(){const s=lstatSync(directory);if(!s.isDirectory()||s.isSymbolicLink())throw new Error('Session directory unavailable');if(process.platform!=='win32'&&(s.mode&0o077)!==0)throw new Error('Session directory is not private')}
 function pruneAndCount(now){
  const entries=opendirSync(directory);let count=0,seen=0;
  try{for(let entry;(entry=entries.readSync())!==null;){
   if(entry.name==='.issue.lock')continue;
   if(++seen>maxEntries*2+1)throw new Error('Session store scan limit reached');
   const path=join(directory,entry.name);let expired=false;
   if(/^[a-f0-9]{64}\.json$/.test(entry.name)){
    try{const s=lstatSync(path);if(s.isFile()&&!s.isSymbolicLink()&&s.size<=128){const value=JSON.parse(readFileSync(path,'utf8'));expired=value.version===1&&Number.isSafeInteger(value.expiresAt)&&value.expiresAt<=now-60000}}
    catch(error){if(error?.code==='ENOENT')continue}
   }
   if(expired){try{unlinkSync(path);continue}catch(error){if(error?.code==='ENOENT')continue;throw error}}
   count++;
  }}finally{entries.closeSync()}
  return count;
 }
 function issue(expiresAt){
  checkDirectory();const now=clock();if(!Number.isSafeInteger(now)||!Number.isSafeInteger(expiresAt)||expiresAt<=now||expiresAt-now>MAX_LIFETIME_MS)throw new Error('Invalid session lifetime');
  const lock=join(directory,'.issue.lock');let lockFd,fd;
  try{
   lockFd=openSync(lock,'wx',0o600);
   if(pruneAndCount(now)>=maxEntries)throw new Error('Session store capacity reached');
   const handle=randomBytes(32).toString('base64url'),path=join(directory,key(handle));
   try{fd=openSync(path,'wx',0o600);writeFileSync(fd,JSON.stringify({version:1,expiresAt}));fsyncSync(fd)}finally{if(fd!==undefined)closeSync(fd)}
   return handle;
  }finally{if(lockFd!==undefined){closeSync(lockFd);unlinkSync(lock)}}
 }
 function active(handle){
  if(typeof handle!=='string'||!HANDLE.test(handle))return false;
  try{checkDirectory();const path=join(directory,key(handle)),s=lstatSync(path);if(!s.isFile()||s.isSymbolicLink()||s.size>128)return false;const record=JSON.parse(readFileSync(path,'utf8')),now=clock();return record.version===1&&Number.isSafeInteger(record.expiresAt)&&Number.isSafeInteger(now)&&record.expiresAt>now}catch{return false}
 }
 function revoke(handle){
  if(typeof handle!=='string'||!HANDLE.test(handle))return false;
  try{checkDirectory();const path=join(directory,key(handle));try{const s=lstatSync(path);if(!s.isFile()||s.isSymbolicLink())return false;unlinkSync(path);return true}catch(error){if(error?.code!=='ENOENT')return false;checkDirectory();return true}}catch{return false}
 }
 return {issue,active,revoke};
}
