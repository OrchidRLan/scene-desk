'use strict';
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {Registry,profile}=require('./profiles');
const {json}=require('./net');
const {Jobs}=require('./jobs');
const {DeskError,check,record}=require('./net');
const {analyze}=require('./models');
const files=new Map([['/',['index.html','text/html']],['/desk.js',['desk.js','text/javascript']],
  ['/connections.js',['connections.js','text/javascript']],['/style.css',['style.css','text/css']]]);

function start(config={},port=0,journal){
  const registry=new Registry(config);
  const jobs=new Jobs(journal);
  const token=randomUUID();
  let origin;
  async function route(url,b){
    if(url==='/api/info'){
      const first=registry.list().find(p=>p.category==='model');
      return {profiles:registry.list(),jobs:jobs.list(),model:first?{id:first.id,origin:first.origin}:null,
        bundled:!config.mcp,journal:!!journal};
    }
    if(url==='/api/discover'){
      const p=profile({...b.entry,id:b.entry?.id||'candidate'},false);
      check(p.category==='model','Choose a model provider.');
      const suffix={messages:'/messages',chat:'/chat/completions',responses:'/responses',ollama:'/chat'};
      const dest=new URL(p.url);
      if(p.kind==='gemini'){
        check(dest.pathname.includes('/models/'),'Expected a Gemini model endpoint.');
        dest.pathname=dest.pathname.split('/models/')[0]+'/models';
      }else{
        check(dest.pathname.endsWith(suffix[p.kind]),'Use the conventional path for automatic listing.');
        dest.pathname=dest.pathname.slice(0,-suffix[p.kind].length)+(p.kind==='ollama'?'/tags':'/models');
      }
      const answer=await json(p,dest,'GET',undefined,p.kind==='messages'?{'anthropic-version':'2023-06-01'}:{});
      const ids=(answer.data||answer.models||[]).map(x=>x.id||x.name).filter(x=>typeof x==='string')
        .map(x=>x.replace(/^models\//,'')).slice(0,250);
      check(ids.length,'No model IDs returned. Enter an ID manually.');
      return {ids};
    }
    if(url==='/api/profiles')return {profiles:await registry.change(b)};
    if(url==='/api/media')return jobs.media(b.id,registry);
    if(url==='/api/jobs')return {jobs:jobs.list()};
    if(url==='/api/job'){
      check(b.action==='poll'||b.approved===true,'Confirm the job action.');
      return jobs.action(b.id,b.action,registry);
    }
    const category=url==='/api/model'?'model':url==='/api/video'?'video':'mcp';
    const name=b.profile||registry.list().find(p=>p.category===category)?.name;
    const p=registry.get(name,category,b.version);
    if(url!=='/api/connect' && url!=='/api/disconnect' && b.approved!==true)
      return {approvalRequired:true};
    if(p.busy)throw new DeskError('This connection is busy. Other profiles remain available.');
    p.busy=true;
    try{
      if(url==='/api/connect')return {tools:await p.tools.connect()};
      if(url==='/api/disconnect'){await p.tools.close();return {};}
      if(url==='/api/tool')return await p.tools.result(b.name,b.args);
      if(url==='/api/model')return {text:await analyze(p,b)};
      if(url==='/api/video')return await jobs.submit(p,b);
      throw new DeskError('Unknown action.');
    }finally{p.busy=false;}
  }
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self' https:; media-src blob:; img-src data: blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    function reply(status,data){
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
      res.end(JSON.stringify(data));
    }
    if('http://'+req.headers.host!==origin)return reply(403,{error:'Local origin required'});
    if(req.method==='GET' && files.has(req.url)){
      const [file,type]=files.get(req.url);
      const content=fs.readFileSync(path.join(__dirname,file),'utf8');
      res.writeHead(200,{'Content-Type':type+'; charset=utf-8'});
      return res.end(req.url==='/'?content.replace('SESSION_VALUE',token):content);
    }
    if(req.method!=='POST'||req.headers.origin!==origin||req.headers['x-scene-session']!==token ||
       req.headers['content-type']!=='application/json')return reply(403,{error:'Reload the local page'});
    try{
      const chunks=[];
      let size=0;
      const limit=req.url==='/api/model'?18*1024**2:['/api/video','/api/profiles'].includes(req.url)?2200000:384000;
      for await(const chunk of req){
        size+=chunk.length;
        if(size>limit)return reply(413,{error:'Input too large'});
        chunks.push(chunk);
      }
      const data=JSON.parse(Buffer.concat(chunks).toString('utf8'));
      check(record(data),'Expected a JSON object.');
      const result=await route(req.url,data);
      if(Buffer.isBuffer(result.data)){
        res.writeHead(200,{'Content-Type':result.mime,'Content-Disposition':'attachment'});
        return res.end(result.data);
      }
      if(result.approvalRequired)return reply(400,{error:'Review and approve this request'});
      return reply(200,result);
    }catch(err){
      const message=err instanceof DeskError?err.message:
        (['/api/tool','/api/connect'].includes(req.url)?'MCP call failed. Inspect the server, protocol and tool schema.':
          'Request failed. Inspect the connection or provider before retrying.');
      reply(422,{error:message});
    }
  });
  server.requestTimeout=30000;
  return new Promise((resolve,reject)=>{
    server.on('error',reject);
    server.listen(port,'127.0.0.1',()=>{
      origin='http://127.0.0.1:'+server.address().port;
      resolve({origin,close:()=>{server.close();server.closeAllConnections();return registry.close();}});
    });
  });
}
module.exports={start};
if(require.main===module){
  (async()=>{
    const args=process.argv.slice(2);
    const filename=args.find(v=>v!=='--open');
    const config=filename?JSON.parse(fs.readFileSync(filename,'utf8')):{};
    const desk=await start(config,0,path.join(process.cwd(),'.local/jobs.json'));
    console.log('Open '+desk.origin+' in a local browser. Press Ctrl+C to stop.');
    if(args.includes('--open') && process.platform==='darwin'){
      const browser=require('node:child_process').spawn('/usr/bin/open',[desk.origin],{stdio:'ignore'});
      browser.on('error',()=>console.log('Open the address above in your browser.'));
    }
    for(const sig of ['SIGINT','SIGTERM'])process.once(sig,()=>desk.close());
  })().catch(err=>{console.error(err instanceof DeskError?err.message:'Could not load configuration, job journal or local service.');process.exitCode=1;});
}
