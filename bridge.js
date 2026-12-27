'use strict';
const {Client}=require('@modelcontextprotocol/sdk/client/index.js');
const {StdioClientTransport,DEFAULT_INHERITED_ENV_VARS}=require('@modelcontextprotocol/sdk/client/stdio.js');
const {StreamableHTTPClientTransport}=require('@modelcontextprotocol/sdk/client/streamableHttp.js');
const {SSEClientTransport}=require('@modelcontextprotocol/sdk/client/sse.js');
const {check,record,endpoint,headers}=require('./net');
const {analyze}=require('./models');

function transport(p){
  if(p.kind==='stdio'||p.command){
    const env=Object.fromEntries(DEFAULT_INHERITED_ENV_VARS.map(k=>[k,'']));
    env.PATH=process.env.PATH;
    for(const k of p.passEnv||[]){
      check(k!=='SCENE_MODEL_KEY','Model key is reserved');
      if(Object.hasOwn(process.env,k))env[k]=process.env[k];
    }
    for(const [k,v] of Object.entries(p.env||{})){
      check(k!=='SCENE_MODEL_KEY' && typeof v==='string','Expected string environment variables');
      env[k]=v;
    }
    return new StdioClientTransport({command:p.command,args:p.args||[],env,stderr:'ignore'});
  }
  const adapter=p.kind==='sse'?SSEClientTransport:StreamableHTTPClientTransport;
  return new adapter(p.url,{
    fetch:(url,init)=>{
      const checked=endpoint(url,p.url.origin);
      const h=new Headers(init?.headers);
      for(const [k,v] of Object.entries(headers(p)))h.set(k,v);
      return fetch(checked,{...init,headers:h,redirect:'error'});
    }
  });
}

class ToolSession{
  constructor(config){this.config=config;this.tools=[];}
  async close(){
    const client=this.client, t=this.transport;
    this.client=null;this.tools=[];this.transport=null;
    if(t?.sessionId && t.terminateSession){
      let timer;
      try {await Promise.race([t.terminateSession(),new Promise(resolve=>{timer=setTimeout(resolve,1200);})]);}
      catch{}finally{clearTimeout(timer);}
    }
    if(client)await client.close().catch(()=>{});
  }
  async connect(){
    await this.close();
    const t=transport(this.config);
    const client=new Client({name:'scene-desk',version:'0.2.0'},{capabilities:{}});
    this.client=client;this.transport=t;
    let timer;
    try{
      await Promise.race([client.connect(t),new Promise((_,reject)=>{
        timer=setTimeout(()=>reject(Error('Connection timed out')),15000);
      })]);
      clearTimeout(timer);
      const found=[];
      let cursor;
      for(let page=0;page<8;page++){
        const r=await client.listTools(cursor?{cursor}:undefined,{timeout:15000});
        for(const tool of r.tools){
          check(!found.some(t=>t.name===tool.name),'Duplicate tool name.');
          found.push({name:tool.name,description:String(tool.description||'').slice(0,2048),inputSchema:tool.inputSchema});
        }
        cursor=r.nextCursor;
        if(!cursor)break;
      }
      check(!cursor && found.length && found.length<=256 && JSON.stringify(found).length<1500000,
        'Expected 1–256 tools across up to eight catalog pages.');
      this.tools=found;
      return found;
    }catch(err){await this.close();throw err;}finally{clearTimeout(timer);}
  }
  async result(name,args){
    check(this.client && this.tools.some(t=>t.name===name) && record(args),'Connect and choose a listed tool with JSON arguments.');
    const r=await this.client.callTool({name,arguments:args},undefined,{timeout:60000});
    check(!r.isError,'The MCP tool returned an error. Review its arguments.');
    const parts=(r.content||[]).filter(c=>c.type==='text').map(c=>c.text);
    if(!parts.length && record(r.structuredContent))parts.push(JSON.stringify(r.structuredContent));
    const images=(r.content||[]).filter(c=>c.type==='image' && /^image\/(png|jpeg|webp)$/.test(c.mimeType)
      && c.data.length<=3000000).slice(0,4).map(c=>'data:'+c.mimeType+';base64,'+c.data);
    const text=parts.join('\n');
    check((text||images.length) && text.length<=64000,'Expected text, JSON or a small image result.');
    return {text,images};
  }
  async call(name,args){return (await this.result(name,args)).text;}
}
// Compatibility helpers for the original single-profile API.
function modelTarget(config){
  if(!config)return null;
  const url=endpoint(config.url);
  check(!url.search && config.id,'Invalid model config');
  return {id:config.id,url};
}
function predict(target,body,key){return analyze({...target,key,auth:'bearer',kind:'chat'},body);}
module.exports={ToolSession,StdioTools:ToolSession,modelTarget,predict};
