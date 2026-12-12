// Unwired contract seam. The server-side store must admit a token only after a
// complete OIDC code/PKCE/nonce exchange; callers never supply the token.
import {jwtVerify} from 'jose';
const HANDLE=/^[A-Za-z0-9_-]{32,128}$/;

export function createVerifiedSessionVerifier({issuer,audience,keyResolver,loadSession,isUserActive,clock=Date.now}){
 if(typeof issuer!=='string'||!issuer.startsWith('https://')||typeof audience!=='string'||!audience||!keyResolver||![loadSession,isUserActive,clock].every(v=>typeof v==='function'))throw new TypeError('Invalid identity configuration');
 return async function verifySession(handle){
  if(typeof handle!=='string'||!HANDLE.test(handle))return null;
  try{
   const record=await loadSession(handle),now=clock();
   if(!Number.isFinite(now)||!record||record.active!==true||record.loginVerified!==true||typeof record.idToken!=='string'||record.idToken.length>16384||!Number.isFinite(record.expiresAt)||record.expiresAt<=now)return null;
   const {payload}=await jwtVerify(record.idToken,keyResolver,{issuer,audience,algorithms:['RS256'],requiredClaims:['sub','sid','exp','iat'],currentDate:new Date(now)});
   if(typeof payload.sub!=='string'||!payload.sub||payload.sub.length>256||typeof payload.sid!=='string'||!payload.sid||payload.sid.length>256||!Number.isFinite(payload.iat)||payload.iat>Math.floor(now/1000)||payload.sub!==record.subject||payload.sid!==record.providerSessionId||(Array.isArray(payload.aud)&&payload.aud.length>1&&payload.azp!==audience))return null;
   if(await isUserActive(issuer,payload.sub)!==true)return null;
   // Re-read after asynchronous identity checks so a revoked session fails closed.
   const current=await loadSession(handle),end=clock();
   if(!Number.isFinite(end)||end<now||!current||current.active!==true||current.loginVerified!==true||current.idToken!==record.idToken||current.subject!==record.subject||current.providerSessionId!==record.providerSessionId||!Number.isFinite(current.expiresAt)||current.expiresAt<=end||payload.exp*1000<=end)return null;
   return {kind:'verified_user',subject:payload.sub,issuer,expiresAt:Math.min(current.expiresAt,payload.exp*1000)};
  }catch{return null}
 };
}
