'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const {randomUUID}=require('node:crypto');
const {McpServer}=require('@modelcontextprotocol/sdk/server/mcp.js');
const {StreamableHTTPServerTransport}=require('@modelcontextprotocol/sdk/server/streamableHttp.js');
const {SSEServerTransport}=require('@modelcontextprotocol/sdk/server/sse.js');
const {Registry,profile}=require('./profiles');
const {analyze}=require('./models');
const {start}=require('./server');

const listen=async(t,fn)=>{
  const server=http.createServer((req,res)=>{
    Promise.resolve(fn(req,res)).catch(()=>{res.writeHead(500);res.end();});
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>{server.close();server.closeAllConnections();});
  return 'http://127.0.0.1:'+server.address().port;
};

for(const kind of ['http','sse'])test('official MCP '+kind+' lists and invokes a namespaced tool with auth',async t=>{
  const service=new McpServer({name:'remote',version:'1'});
  service.registerTool('shot_info',{inputSchema:{}},async()=>({content:[
    {type:'text',text:'Studio window'},{type:'image',mimeType:'image/jpeg',data:'/9j/2Q=='}
  ]}));
  const seen=[];
  let transport;
  const origin=await listen(t,async(req,res)=>{
    seen.push(req.headers.authorization);
    if(kind==='sse'){
      if(req.method==='GET'){
        transport=new SSEServerTransport('/messages',res);
        await service.connect(transport);
      }else await transport.handlePostMessage(req,res);
    }else{
      if(!transport){
        transport=new StreamableHTTPServerTransport({sessionIdGenerator:randomUUID});
        await service.connect(transport);
      }
      await transport.handleRequest(req,res);
    }
  });
  const registry=new Registry({profiles:[{kind,name:'Remote',url:origin+'/mcp',key:'sample'}]});
  const client=registry.get('Remote').tools;
  try{
    const catalog=await client.connect();
    assert.deepEqual(catalog.map(x=>x.name),['shot_info']);
    const result=await client.result('shot_info',{});
    assert.equal(result.text,'Studio window');
    assert.deepEqual(result.images,['data:image/jpeg;base64,/9j/2Q==']);
    assert.ok(seen.length>=4 && seen.every(a=>a==='Bearer sample'));
    assert.ok(!JSON.stringify(registry.list()).includes('sample'));
  }finally{await registry.close();await service.close();}
});

test('separate tool processes can share identical tool names',async t=>{
  const r=new Registry({mcpServers:{Other:{command:process.execPath,args:['examples/frame-tools.js']}}});
  t.after(()=>r.close());
  const clients=r.list().map(p=>r.get(p.name).tools);
  const listed=await Promise.all(clients.map(c=>c.connect()));
  assert.deepEqual(listed[0],listed[1]);
  await clients[0].close();
  assert.match(await clients[1].call('luma_note',{luma:60}),/Low/);
});

test('profile endpoints, keys and versions are isolated',async()=>{
  const r=new Registry();
  const entry={name:'A',kind:'chat',url:'https://one.invalid/v1/chat/completions',id:'local',key:'KEY_FIXTURE'};
  await r.change({entry});
  const before=r.get('A');
  assert.ok(!JSON.stringify(r.list()).includes('KEY_FIXTURE'));
  await r.change({replace:'A',entry:{...entry,url:'https://two.invalid/v1/chat/completions',key:''}});
  assert.throws(()=>r.get('A','model',before.version));
  assert.equal(r.get('A').key,'');
  await assert.rejects(r.change({entry:{...entry,name:'x',keyEnv:'SOME_KEY'}}));
  await assert.rejects(r.change({entry:{kind:'stdio',name:'example',command:'node'}}));
  await assert.rejects(r.change({entry:{...entry,name:'extra',url:'https://example.invalid/?key=fixture'}}));
  await assert.rejects(r.change({remove:'Frame tools'}));
  await r.change({remove:'A'});
  assert.equal(r.list().length,1);
});

test('extra provider headers are local-only and never appear in profiles',t=>{
  process.env.SCENE_FIXTURE_WORKSPACE='private-project';
  t.after(()=>{delete process.env.SCENE_FIXTURE_WORKSPACE;});
  const a={name:'X',kind:'http',url:'https://example.invalid/mcp',headerEnv:{'X-Workspace':'SCENE_FIXTURE_WORKSPACE'}};
  const r=new Registry({profiles:[a]});
  assert.equal(require('./net').headers(r.get('X'))['X-Workspace'],'private-project');
  assert.doesNotMatch(JSON.stringify(r.list()),/private-project|SCENE_FIXTURE_WORKSPACE/);
  assert.throws(()=>profile(a,false));
  assert.throws(()=>profile({...a,headerEnv:{Host:'X'}},true));
});

const image='data:image/jpeg;base64,/9j/2Q==';
test('five model formats deliver multiple ordered images and normalized text',async t=>{
  const bodies={};
  const origin=await listen(t,async(req,res)=>{
    const name=req.url.slice(1);
    let raw='';
    for await(const data of req)raw+=data;
    bodies[name]={input:JSON.parse(raw),headers:req.headers};
    const replies={
      chat:{choices:[{message:{content:'ok'},finish_reason:'stop'}]},
      messages:{content:[{type:'text',text:'ok'}],stop_reason:'end_turn'},
      responses:{output:[{type:'message',content:[{type:'output_text',text:'ok'}]}]},
      gemini:{candidates:[{content:{parts:[{text:'ok'}]},finishReason:'STOP'}]},
      ollama:{message:{content:'ok'},done:true}
    };
    res.end(JSON.stringify(replies[name]));
  });
  for(const kind of ['chat','messages','responses','gemini','ollama']){
    const p=profile({kind,name:kind,url:origin+'/'+kind,key:'fake',id:'v1'},false);
    assert.equal(await analyze(p,{images:[image,image],prompt:'inspect'}),'ok');
  }
  assert.equal(bodies.chat.input.messages[0].content.length,3);
  assert.equal(bodies.messages.headers['x-api-key'],'fake');
  assert.equal(bodies.messages.input.messages[0].content[0].source.data,'/9j/2Q==');
  assert.equal(bodies.responses.input.store,false);
  assert.equal(bodies.responses.input.input[0].content[1].type,'input_image');
  assert.deepEqual(bodies.ollama.input.messages[0].images,['/9j/2Q==','/9j/2Q==']);
  assert.equal(bodies.gemini.headers['x-goog-api-key'],'fake');
  assert.equal(bodies.gemini.input.contents[0].parts.length,3);
  const gemini=profile({kind:'gemini',name:'Clip',url:origin+'/gemini',id:'vision'},false);
  for(const mimeType of ['video/mp4','audio/wav']){
    await analyze(gemini,{clip:'data:'+mimeType+';base64,AA==',prompt:'inspect'});
    assert.equal(bodies.gemini.input.contents[0].parts[0].inlineData.mimeType,mimeType);
  }
  await assert.rejects(analyze(gemini,{images:[image],clip:'data:video/mp4;base64,AAA=',prompt:'inspect'}));
});

test('model list discovery uses only the selected credential and excludes raw metadata',async t=>{
  let dest,auth;
  const origin=await listen(t,(req,res)=>{
    dest=req.url;auth=req.headers.authorization;
    res.end(JSON.stringify({data:[{id:'v-model',other:'detail'}]}));
  });
  const desk=await start();t.after(desk.close);
  const token=(await (await fetch(desk.origin)).text()).match(/name="session" content="([^"]+)"/)[1];
  const response=await fetch(desk.origin+'/api/discover',{method:'POST',
    headers:{'content-type':'application/json',origin:desk.origin,'x-scene-session':token},
    body:JSON.stringify({entry:{kind:'chat',name:'A',url:origin+'/v1/chat/completions',key:'abc'}})});
  assert.deepEqual(await response.json(),{ids:['v-model']});
  assert.equal(dest,'/v1/models');
  assert.equal(auth,'Bearer abc');
});
