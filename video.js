'use strict';
const comfy=require('./comfy');
const {check,json,inputs,endpoint,record}=require('./net');

function at(data,key){
  return (key||'').split('.').filter(Boolean).reduce((v,k)=>v && Object.hasOwn(v,k)?v[k]:undefined,data);
}
function localPath(p,raw){
  if(!raw)return undefined;
  const url=endpoint(new URL(raw,p.url),p.url.origin);
  check(!url.search,'Use an unsigned control URL.');
  return url.pathname;
}
function expand(template,vars){
  if(Array.isArray(template))return template.map(x=>expand(x,vars));
  if(record(template))return Object.fromEntries(Object.entries(template).map(([k,v])=>[k,expand(v,vars)]));
  if(typeof template==='string' && Object.hasOwn(vars,template))return vars[template];
  return template;
}
function outputUrl(value){
  if(Array.isArray(value))value=value[0];
  if(record(value))value=value.url;
  check(typeof value==='string' && value.length<16000,'Job completed without a video URL. Check the output path.');
  return endpoint(value).href;
}
function status(p,body){
  const m=p.mapping;
  const raw=String(p.kind==='custom'?at(body,m.state||'status'):
    body.output?.task_status || body.status || '').toLowerCase();
  if(body.error || body.code || ['failed','error','expired','aborted'].includes(raw))return 'failed';
  if(['cancelled','canceled'].includes(raw))return 'canceled';
  if(['succeeded','completed','success','done','finished'].includes(raw))return 'succeeded';
  if(['starting','in_queue','queued','pending','created','submitted'].includes(raw))return 'queued';
  if(['running','processing','in_progress','rendering'].includes(raw))return 'running';
  if(record(m.states) && ['failed','canceled','succeeded','queued','running'].includes(m.states[raw]))return m.states[raw];
  return 'unknown';
}
function output(p,body){
  if(p.kind==='wan')return body.output?.video_url || body.output?.results?.[0]?.url;
  if(p.kind==='replicate')return body.output;
  if(p.kind==='fal')return body.video || body.videos?.[0] || body.video_url;
  return at(body,p.mapping.output||'url');
}
function payload(p,body){
  if(p.kind==='comfy')return comfy.graph(p,body);
  const {prompt,images,params}=inputs(body);
  check(!body.clip && images.length<=1,'Use text or one reference image for generation.');
  const image=images[0];
  const field=p.imageField || ({fal:'image_url',replicate:'image',wan:'img_url'})[p.kind] || 'image';
  const ref=image?{[field]:image}:{};
  if(p.kind==='fal')return {...params,prompt,...ref};
  if(p.kind==='replicate')return {...(p.id?{version:p.id}:{}),input:{...params,prompt,...ref}};
  if(p.kind==='wan')return {model:p.id,input:{prompt,...ref},parameters:params};
  check(p.kind==='custom','Choose a video profile.');
  const template=p.mapping.body;
  if(template){
    check(record(template) && JSON.stringify(template).includes('"$prompt"'),'Template must contain $prompt.');
    if(image)check(JSON.stringify(template).includes('"$image"'),'Add $image to the template or deselect the frame.');
    return expand(template,{$prompt:prompt,$image:image,$model:p.id,$params:params});
  }
  return {...params,model:p.id,prompt,...ref};
}

function controls(p,r){
  const m=p.mapping;
  const id=p.kind==='fal'?r.request_id:p.kind==='wan'?r.output?.task_id:
    p.kind==='custom'?at(r,m.id||'id'):r.id;
  check((typeof id==='string'||typeof id==='number') && /^[a-zA-Z0-9_:-]{1,240}$/.test(String(id)),
    'Missing job ID. Inspect the provider before retrying.');
  const token=encodeURIComponent(id);
  let poll,cancel,result;
  if(p.kind==='fal'){
    poll=r.status_url;result=r.response_url;cancel=r.cancel_url;
  }else if(p.kind==='replicate'){
    poll=r.urls?.get || '/v1/predictions/'+token;
    cancel=r.urls?.cancel || '/v1/predictions/'+token+'/cancel';
  }else if(p.kind==='wan'){
    poll='/api/v1/tasks/'+token;
  }else{
    poll=m.poll?.replaceAll('{id}',token);
    cancel=m.cancel?.replaceAll('{id}',token);
    result=m.result?.replaceAll('{id}',token);
  }
  check(poll,'Missing status path. Check the provider before resubmitting.');
  return {remote:String(id),poll:localPath(p,poll),cancel:localPath(p,cancel),result:localPath(p,result)};
}
async function submit(p,data){
  if(p.kind==='comfy')return comfy.submit(p,data);
  const raw=await json(p,p.url,'POST',payload(p,data),p.kind==='wan'?{'X-DashScope-Async':'enable'}:{});
  const state=status(p,raw);
  if(['failed','canceled'].includes(state))return {state};
  if((state==='succeeded'||state==='unknown') && output(p,raw)){
    const job={state:'succeeded',media:outputUrl(output(p,raw))};
    if(raw.id || raw.request_id || at(raw,p.mapping.id||'id')){
      try{Object.assign(job,controls(p,raw));}catch{}
    }
    return job;
  }
  return {...controls(p,raw),state:state==='unknown'?'queued':state};
}
async function poll(p,j){
  if(p.kind==='comfy')return comfy.poll(p,j);
  check(j.poll,'No provider status URL. Save synchronous outputs before closing.');
  const data=await json(p,new URL(j.poll,p.url));
  const state=status(p,data);
  check(state!=='unknown','Unknown status. Check the provider or state mapping.');
  if(state!=='succeeded')return {state:j.state==='cancel requested'&&['queued','running'].includes(state)?j.state:state};
  const finished=j.result?await json(p,new URL(j.result,p.url)):data;
  return {state,media:outputUrl(output(p,finished))};
}
async function cancel(p,j){
  check(j.cancel && ['queued','running'].includes(j.state),'Cancellation unavailable.');
  const method=p.kind==='fal'?'PUT':p.kind==='custom'?(p.mapping.cancelMethod||'POST'):'POST';
  check(['PUT','POST','DELETE'].includes(method),'Unsupported cancellation method.');
  const raw=await json(p,new URL(j.cancel,p.url),method);
  return {state:status(p,raw)==='canceled'?'canceled':'cancel requested'};
}
module.exports={submit,poll,cancel,payload};
