'use strict';
const {randomUUID}=require('node:crypto');
const {check,record,inputs,headers,json,endpoint}=require('./net');

function routes(p){
  const route=p.url.pathname.replace(/\/+$/,'');
  check(route.endsWith('/prompt'),'Use the ComfyUI /prompt endpoint.');
  return route.slice(0,-7);
}

function graph(p,b,filename){
  routes(p);
  const {prompt,images,params}=inputs(b);
  const m=p.mapping, workflow=structuredClone(m.workflow);
  check(record(workflow) && Object.keys(workflow).length>0 &&
    Object.values(workflow).every(n=>record(n.inputs) && typeof n.class_type==='string'),
    'Use an API-format workflow with class_type and inputs on every node.');
  function assign(id,key,value){
    const node=Object.hasOwn(workflow,id)?workflow[id]:null;
    check(node && Object.hasOwn(node.inputs,key) && !Array.isArray(node.inputs[key]),
      'Map a literal input on an existing node. Connected sockets cannot be replaced.');
    node.inputs[key]=value;
  }
  for(const [id,fields] of Object.entries(params)){
    check(record(fields),'Parameters must map node IDs to input values.');
    for(const [key,value] of Object.entries(fields)){
      check(['string','number','boolean'].includes(typeof value),'Use simple workflow input values.');
      assign(id,key,value);
    }
  }
  assign(m.promptNode,m.promptInput||'text',prompt);
  check(images.length<=1 && !b.clip,'Use text or one image.');
  if(images.length){
    check(m.imageNode && workflow[m.imageNode]?.class_type==='LoadImage','Map a LoadImage node to upload the frame.');
    assign(m.imageNode,'image',filename||'pending.jpg');
  }
  return {prompt:workflow};
}

async function submit(p,b){
  graph(p,b);
  const base=routes(p),{images}=inputs(b);
  let filename;
  if(images.length){
    const data=new FormData();
    data.set('image',new Blob([Buffer.from(images[0].split(',')[1],'base64')],{type:'image/jpeg'}),
      'scene-'+randomUUID()+'.jpg');
    data.set('type','input');
    const res=await fetch(new URL(base+'/upload/image',p.url),{
      method:'POST',headers:headers(p),body:data,redirect:'error',signal:AbortSignal.timeout(30000)});
    check(res.ok,'The ComfyUI image upload failed.');
    const file=await res.json();
    check(typeof file.name==='string' && !file.subfolder && /^[\w .-]+\.jpg$/i.test(file.name),
      'Expected a JPEG in the ComfyUI input directory.');
    filename=file.name;
  }
  const result=await json(p,p.url,'POST',graph(p,b,filename));
  check(typeof result.prompt_id==='string' && /^[\w-]+$/.test(result.prompt_id),'Check the ComfyUI queue for the submitted prompt.');
  return {remote:result.prompt_id,poll:base+'/history/'+result.prompt_id,state:'queued',outputNode:p.mapping.outputNode};
}

async function poll(p,j){
  const response=await json(p,new URL(j.poll,p.url));
  const row=response[j.remote];
  if(!row)return {state:'queued'};
  if(row.status?.status_str==='error')return {state:'failed'};
  if(!row.outputs || row.status?.completed===false)return {state:'running'};
  const nodes=j.outputNode?[row.outputs[j.outputNode]]:Object.values(row.outputs);
  const files=nodes.flatMap(n=>n?[n.videos,n.gifs,n.images,n.files].flat().filter(Boolean):[]);
  const file=files.find(f=>/\.(mp4|webm|mov|mkv)$/i.test(f.filename)&&f.type==='output');
  if(!file)return {state:'failed',reason:'No saved video found in the selected output. Check SaveVideo and its node ID.'};
  const url=new URL(routes(p)+'/view',p.url);
  url.search=new URLSearchParams({filename:file.filename,subfolder:file.subfolder||'',type:'output'});
  return {state:'succeeded',media:url.href};
}

// Only a known job can request a video. The browser never supplies a download URL.
async function read(p,url){
  const target=endpoint(url,p.url.origin);
  check(target.pathname===routes(p)+'/view' && target.searchParams.get('type')==='output','Unexpected video route.');
  const r=await fetch(target,{headers:headers(p),redirect:'error',signal:AbortSignal.timeout(90000)});
  check(r.ok && r.body,'ComfyUI could not return the output file.');
  let size=0;
  const chunks=[];
  for await(const data of r.body){
    size+=data.byteLength;
    check(size<=128*1024**2,'Video exceeds 128 MiB. Save it directly from ComfyUI.');
    chunks.push(data);
  }
  return {data:Buffer.concat(chunks),mime:target.searchParams.get('filename').toLowerCase().endsWith('.webm')?'video/webm':'video/mp4'};
}
module.exports={graph,submit,poll,read};
