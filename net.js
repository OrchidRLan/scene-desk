'use strict';
// Every authenticated hop is scoped to the configured origin, including job URLs.
class DeskError extends Error {}
function check(condition,message){
  if(!condition) throw new DeskError(message);
}
const record=x=>!!x && typeof x==='object' && !Array.isArray(x);
function endpoint(raw,origin){
  let u;
  try {u=new URL(raw);} catch {throw new DeskError('Enter a complete endpoint URL.');}
  const loopback=['localhost','127.0.0.1','[::1]'].includes(u.hostname);
  check(!u.username && !u.password && !u.hash && (u.protocol==='https:' ||
    (loopback && u.protocol==='http:')),'Use HTTPS or loopback HTTP without embedded credentials.');
  check(!origin || u.origin===origin,'The service returned a different origin. No credentials were forwarded.');
  return u;
}
function headers(profile){
  const {auth,key,extra={}}=profile;
  if(!key || auth==='none')return {...extra};
  if(auth==='bearer')return {...extra,Authorization:'Bearer '+key};
  if(auth==='key')return {...extra,Authorization:'Key '+key};
  check(['x-api-key','x-goog-api-key','api-key'].includes(auth),'Unsupported authentication type.');
  return {...extra,[auth]:key};
}
async function json(profile,url,method='GET',body,extra={}){
  const target=endpoint(url,profile.url.origin);
  const options={method,headers:{Accept:'application/json',...headers(profile),...extra},
    signal:AbortSignal.timeout(60000),redirect:'error'};
  if(body!==undefined){
    options.headers['Content-Type']='application/json';
    options.body=JSON.stringify(body);
  }
  let res;
  try {res=await fetch(target,options);}
  catch {throw new DeskError('Service unavailable or timed out. Check the provider before resubmitting.');}
  if(!res.ok){
    await res.body?.cancel().catch(()=>{});
    const reason={400:'Review parameters',401:'Check credentials',403:'Check access',
      404:'Check endpoint or job ID',413:'Input too large',422:'Check model inputs',429:'Rate limited'}[res.status];
    throw new DeskError('HTTP '+res.status+' · '+(reason||'Provider request failed'));
  }
  if(res.status===204 || !res.body)return {};
  let size=0;
  const chunks=[];
  for await(const chunk of res.body){
    size+=chunk.byteLength;
    check(size<=4*1024**2,'Provider response exceeds 4 MiB.');
    chunks.push(chunk);
  }
  if(!size)return {};
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}
  catch{throw new DeskError('Expected a JSON response. Check the selected protocol.');}
}
const jpeg=x=>typeof x==='string' && x.length<=1800000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(x);
function inputs(body){
  const {prompt,params={},images=body.image?[body.image]:[]}=body;
  check(typeof prompt==='string' && prompt.trim() && prompt.length<=32000,'Enter a prompt up to 32,000 characters.');
  check(Array.isArray(images) && images.length<=8 && images.every(jpeg),'Select up to eight JPEG frames.');
  check(record(params) && JSON.stringify(params).length<=32000,'Parameters must be a JSON object under 32,000 characters.');
  return {prompt,images,params};
}
module.exports={DeskError,check,record,endpoint,headers,json,inputs};
