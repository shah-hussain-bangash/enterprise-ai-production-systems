// Bounds the overall response time; providers must separately cancel underlying I/O.
export function createContractDeadline(timeoutMs){
 if(!Number.isInteger(timeoutMs)||timeoutMs<50||timeoutMs>10000)throw new TypeError('Invalid contract timeout');
 const end=performance.now()+timeoutMs;
 return async function run(operation){
  const left=end-performance.now();if(left<=0)throw new Error('Contract timeout');
  let timer;
  try{return await Promise.race([Promise.resolve().then(operation),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Contract timeout')),left)})])}
  finally{clearTimeout(timer)}
 };
}
