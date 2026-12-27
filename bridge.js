'use strict';
const {spawn}=require('node:child_process');
const {StringDecoder}=require('node:string_decoder');

const versions=['2025-11-25','2025-06-18','2025-03-26','2024-11-05'];
const object=x=>x!==null && typeof x==='object' && !Array.isArray(x);
class StdioTools {
  constructor(config){
    this.config=config;
    this.seq=0;
    this.tools=[];
  }
  close(){
    const child=this.child;
    this.child=null;
    this.tools=[];
    if(this.pending) this.pending.fail(Error('Tool connection closed'));
    if(child){
      child.stdin.destroy();
      child.kill();
      const timer=setTimeout(()=>{if(child.exitCode===null && !child.signalCode) child.kill('SIGKILL');},1000);
      timer.unref();
    }
  }
  write(data){
    this.child.stdin.write(JSON.stringify({jsonrpc:'2.0',...data})+'\n');
  }
  receive(message){
    if(!object(message)||message.jsonrpc!=='2.0') throw Error();
    if(message.method){
      if(message.id!==undefined){
        if(message.method==='ping') this.write({id:message.id,result:{}});
        else this.write({id:message.id,error:{code:-32601,message:'Unsupported request'}});
      }
      return;
    }
    if(!this.pending || message.id!==this.pending.id) return;
    if(message.error || !object(message.result)) this.pending.fail(Error('MCP request failed'));
    else this.pending.ok(message.result);
  }
  request(method,params){
    if(!this.child || this.pending) throw Error('Tool session unavailable');
    const id=++this.seq;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>this.close(),15000);
      const finish=fn=>value=>{clearTimeout(timer);this.pending=null;fn(value);};
      this.pending={id,ok:finish(resolve),fail:finish(reject)};
      this.write({id,method,params});
    });
  }
  async connect(){
    this.close();
    const {command,args=[],passEnv=[]}=this.config;
    const env={PATH:process.env.PATH};
    for(const k of passEnv){
      if(k==='SCENE_MODEL_KEY') throw Error('Model key is reserved');
      if(Object.hasOwn(process.env,k)) env[k]=process.env[k];
    }
    const child=spawn(command,args,{shell:false,env,stdio:['pipe','pipe','ignore']});
    this.child=child;
    const stop=()=>{if(child===this.child) this.close();};
    child.on('error',stop); child.once('exit',stop);child.stdin.on('error',stop);
    const decoder=new StringDecoder('utf8');
    let tail='';
    child.stdout.on('data',data=>{
      if(child!==this.child)return;
      try{
        tail+=decoder.write(data);
        if(tail.length>1048576) throw Error();
        const lines=tail.split('\n');
        tail=lines.pop();
        for(const line of lines)if(line.trim())this.receive(JSON.parse(line));
      }catch{stop();}
    });
    try{
      const init=await this.request('initialize',{protocolVersion:versions[0],
        clientInfo:{name:'scene-desk',version:'1.0.0'},capabilities:{}});
      if(!versions.includes(init.protocolVersion)||!object(init.capabilities?.tools)) throw Error('Tools required');
      this.write({method:'notifications/initialized'});
      const found=[];
      let cursor;
      for(let page=0;page<8;page++){
        const result=await this.request('tools/list',cursor?{cursor}:{});
        if(!Array.isArray(result.tools)) throw Error();
        for(const t of result.tools){
          if(typeof t.name!=='string'||!object(t.inputSchema)||found.some(x=>x.name===t.name)) throw Error();
          found.push({name:t.name,description:String(t.description||'').slice(0,2048),inputSchema:t.inputSchema});
        }
        cursor=result.nextCursor;
        if(!cursor) break;
      }
      if(cursor || found.length>128 || !found.length) throw Error('Unsupported tool catalog');
      this.tools=found;
      return found;
    }catch(e){this.close();throw e;}
  }
  async call(name,args){
    if(!this.tools.some(t=>t.name===name)||!object(args))throw Error('Choose a listed tool and object arguments');
    const r=await this.request('tools/call',{name,arguments:args});
    if(r.isError)throw Error('Tool reported failure');
    const parts=(r.content||[]).filter(c=>c.type==='text' && typeof c.text==='string').map(c=>c.text);
    if(!parts.length && object(r.structuredContent)) parts.push(JSON.stringify(r.structuredContent));
    if(!parts.length) throw Error('No supported text result');
    const text=parts.join('\n');
    if(text.length>12000)throw Error('Tool result too long');
    return text;
  }
}

function modelTarget(config){
  if(!config) return null;
  const url=new URL(config.url);
  const loopback=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  if(url.username||url.password||url.hash||url.search||!config.id||
    !(url.protocol==='https:'||(loopback&&url.protocol==='http:'))) throw Error('Invalid model config');
  return {url,id:config.id};
}

async function predict(target,body,key){
  const {image,prompt}=body;
  if(!target || typeof prompt!=='string'||!prompt.trim()||prompt.length>16000 ||
      typeof image!=='string'||image.length>1500000||!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(image))
    throw Error('Check model input');
  const headers={'Content-Type':'application/json'};
  if(key) headers.Authorization='Bearer '+key;
  const res=await fetch(target.url,{method:'POST',headers,redirect:'error',
    signal:AbortSignal.timeout(45000),
    body:JSON.stringify({model:target.id,max_tokens:512,stream:false,messages:[
      {role:'user',content:[{type:'text',text:prompt},{type:'image_url',image_url:{url:image}}]}
    ]})});
  if(!res.ok){await res.body?.cancel();throw Error('Model request failed');}
  let size=0;
  const chunks=[];
  for await(const chunk of res.body){
    size+=chunk.byteLength;
    if(size>1048576) throw Error('Model response too large');
    chunks.push(chunk);
  }
  const response=JSON.parse(Buffer.concat(chunks).toString('utf8'));
  const choice=response.choices?.[0], text=choice?.message?.content;
  if(response.error || (choice?.finish_reason && choice.finish_reason!=='stop') ||
     typeof text!=='string'||!text.trim()||text.length>24000)throw Error('No complete text response');
  return text;
}
module.exports={StdioTools,modelTarget,predict};
