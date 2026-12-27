'use strict';
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {StdioTools,modelTarget,predict}=require('./bridge');
const defaults={mcp:{command:process.execPath,args:[path.join(__dirname,'examples/frame-tools.js')]}};
const files=new Map([['/',['index.html','text/html']],['/desk.js',['desk.js','text/javascript']],['/style.css',['style.css','text/css']]]);

function start(config=defaults,port=0){
  const model=modelTarget(config.model);
  const tools=new StdioTools(config.mcp||defaults.mcp);
  const token=randomUUID();
  let busy=false, origin;
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; media-src blob:; img-src data: blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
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
    if(busy)return reply(409,{error:'Wait for the current request'});
    busy=true;
    try{
      const chunks=[];
      let size=0;
      for await(const chunk of req){
        size+=chunk.length;
        if(size>1600000) return reply(413,{error:'Input too large'});
        chunks.push(chunk);
      }
      const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if(req.url==='/api/info')
        return reply(200,{model:model?{id:model.id,origin:model.url.origin}:null,
          bundled:!config.mcp || config===defaults});
      if(req.url==='/api/connect')return reply(200,{tools:await tools.connect()});
      if(body.approved!==true)return reply(400,{error:'Review and approve this request'});
      if(req.url==='/api/tool')return reply(200,{text:await tools.call(body.name,body.args)});
      if(req.url==='/api/model')return reply(200,{text:await predict(model,body,process.env.SCENE_MODEL_KEY)});
      return reply(404,{error:'Unknown request'});
    }catch{
      reply(422,{error:req.url==='/api/model'?'No complete model response. Check endpoint, limits and vision support.':
        'Tool request failed. Check your local configuration, selected tool and input schema.'});
    }finally{busy=false;}
  });
  server.requestTimeout=30000;
  return new Promise((resolve,reject)=>{
    server.on('error',reject);
    server.listen(port,'127.0.0.1',()=>{
      origin='http://127.0.0.1:'+server.address().port;
      resolve({origin,close:()=>{tools.close();server.close();server.closeAllConnections();}});
    });
  });
}
module.exports={start};
if(require.main===module){
  (async()=>{
    const config=process.argv[2]?JSON.parse(fs.readFileSync(process.argv[2],'utf8')):defaults;
    const desk=await start(config);
    console.log('Open '+desk.origin+' in a local browser. Press Ctrl+C to stop.');
    for(const sig of ['SIGINT','SIGTERM'])process.once(sig,()=>desk.close());
  })().catch(()=>{console.error('Could not load the selected configuration or start the local service.');process.exitCode=1;});
}
