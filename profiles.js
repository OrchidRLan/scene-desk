'use strict';
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {ToolSession}=require('./bridge');
const {check,record,endpoint}=require('./net');
const models=require('./models').types;
const kinds={mcp:['stdio','http','sse'],model:models,video:['fal','replicate','wan','comfy','custom']};
const defaultAuth={messages:'x-api-key',gemini:'x-goog-api-key',fal:'key'};
const sample={name:'Frame tools',kind:'stdio',command:process.execPath,args:[path.join(__dirname,'examples/frame-tools.js')]};
function profile(raw,local){
  check(record(raw),'Invalid connection.');
  const {kind,name,id='',url='',params={},imageField='',mapping={}}=raw;
  const category=Object.keys(kinds).find(k=>kinds[k].includes(kind));
  check(category && typeof name==='string' && name.trim()===name && name && name.length<=72,
    'Use a unique name and a supported adapter.');
  const base={name,kind,category,local,version:randomUUID()};
  if(kind==='stdio'){
    check(local && typeof raw.command==='string' && raw.command,'Local commands must come from the launch file.');
    return {...base,tools:new ToolSession({...raw,kind})};
  }
  check(typeof id==='string' && id.length<=180 && typeof url==='string' && url.length<1500,
    'Check the endpoint and model ID.');
  if(category==='model'||kind==='wan')check(id.trim(),'This adapter requires a model ID.');
  const resolved=endpoint(url.replaceAll('{model}',encodeURIComponent(id)));
  check(!resolved.search,'Use a header for credentials. Endpoint query strings are disabled.');
  check(record(params) && record(mapping) && typeof imageField==='string' &&
    (!imageField || /^[A-Za-z][\w-]{0,63}$/.test(imageField)),'Check parameters, mapping and image field.');
  const auth=raw.auth||defaultAuth[kind]||'bearer';
  check(['bearer','key','none','x-api-key','x-goog-api-key','api-key'].includes(auth),'Unsupported auth scheme.');
  if(!local)check(!raw.keyEnv && !raw.command,'Environment references require a launch file.');
  const key=local && raw.keyEnv?process.env[raw.keyEnv]:raw.key;
  check(!key || typeof key==='string' && key.length<=8192 && !/[\r\n]/.test(key),'Invalid credential.');
  const extra={};
  let missing=!!(raw.keyEnv&&!key);
  if(raw.headerEnv){
    check(local && record(raw.headerEnv),'Header environment references require a launch file.');
    for(const [header,variable] of Object.entries(raw.headerEnv)){
      check(/^(x-[a-z0-9-]+|api-key|openai-organization|openai-project)$/i.test(header) &&
        typeof variable==='string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(variable),'Invalid custom header reference.');
      if(!process.env[variable])missing=true;
      else extra[header]=process.env[variable];
    }
  }
  const p={...base,url:resolved,template:url,id,auth,key,missing,extra,params,imageField,mapping};
  if(category==='mcp')p.tools=new ToolSession(p);
  return p;
}
function visible(p){
  const {name,kind,id,auth,params,mapping,imageField,category,version,local}=p;
  return {name,kind,id,auth,params,mapping,imageField,category,version,local,url:p.template,
    origin:p.url?.origin,connected:!!p.tools?.tools.length,credential:p.key?'set':p.missing?'missing':'none'};
}
class Registry{
  constructor(config={}){
    this.map=new Map();
    this.add(profile(config.mcp?{name:'Frame tools',...config.mcp,kind:'stdio'}:sample,true));
    if(config.model)this.add(profile({name:'Vision',...config.model,kind:'chat',
      key:process.env.SCENE_MODEL_KEY},true));
    for(const [name,m] of Object.entries(config.mcpServers||{}))
      this.add(profile({...m,name,kind:m.command?'stdio':m.type==='sse'?'sse':'http'},true));
    for(const raw of config.profiles||[])this.add(profile(raw,true));
  }
  add(p){
    check(!this.map.has(p.name),'That name is already in use.');
    check(this.map.size<64,'Maximum 64 connections.');
    this.map.set(p.name,p);
  }
  list(){return [...this.map.values()].map(visible);}
  get(name,category,version){
    const p=this.map.get(name);
    check(p && (!category||p.category===category),'Choose an available connection.');
    check(!version || p.version===version,'Connection changed. Refresh and review again.');
    check(!p.missing,'The configured credential is missing. Check your launch environment.');
    return p;
  }
  async change({entry,replace,remove}){
    const next=entry?profile(entry,false):undefined;
    const old=this.map.get(replace||remove);
    if(replace||remove)check(old && !old.local && !old.busy,'Launch profiles are read only. Wait for any active call.');
    if(next)check(!this.map.has(next.name)||next.name===old?.name,'Name already used.');
    if(old){
      this.map.delete(old.name);
      const closing=old.tools?.close();
      if(next)this.add(next);
      await closing;
    }else if(next)this.add(next);
    return this.list();
  }
  close(){return Promise.all([...this.map.values()].map(p=>p.tools?.close()));}
}
module.exports={Registry,profile};
