// Bounds response time and signals cancellation; providers must honor the signal.
export function createContractDeadline(timeoutMs){
 if(!Number.isInteger(timeoutMs)||timeoutMs<50||timeoutMs>10000)throw new TypeError('Invalid contract timeout');
 const end=performance.now()+timeoutMs,controller=new AbortController();
 return async function run(operation){
  const left=end-performance.now();if(left<=0){controller.abort();throw new Error('Contract timeout')}
  let timer;
  try{return await Promise.race([Promise.resolve().then(()=>operation(controller.signal)),new Promise((_,reject)=>{timer=setTimeout(()=>{reject(new Error('Contract timeout'));controller.abort()},left)})])}
  finally{clearTimeout(timer)}
 };
}
