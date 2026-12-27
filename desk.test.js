'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {StdioTools,modelTarget,predict}=require('./bridge');
const {start}=require('./server');
const {join}=require('node:path');
const bundled=()=>new StdioTools({command:process.execPath,args:[join(__dirname,'examples/frame-tools.js')]});

test('stdio initialization, listing, dispatch, failure and reconnect',async t=>{
  const tools=bundled(); t.after(()=>tools.close());
  assert.deepEqual((await tools.connect()).map(t=>t.name),['frame_mark','luma_note']);
  assert.match(await tools.call('frame_mark',{ms:1250,fps:24}),/frame 30/);
  await assert.rejects(tools.call('frame_mark',{ms:-10,fps:24}));
  await assert.rejects(tools.call('unlisted',{}));
  await tools.connect();
  assert.match(await tools.call('luma_note',{luma:130}),/Mid/);
});
test('missing local tool process exits cleanly',async()=>{
  const tools=new StdioTools({command:join(__dirname,'missing-command')});
  await assert.rejects(tools.connect());
  tools.close();
});
test('model key cannot be passed in the child environment',async()=>{
  const tools=new StdioTools({command:process.execPath,passEnv:['SCENE_MODEL_KEY']});
  await assert.rejects(tools.connect(),/reserved/);
});
test('remote destination must be configured explicitly over HTTPS',()=>{
  assert.equal(modelTarget(undefined),null);
  for(const url of ['http://host.invalid/v1','https://host.invalid/?key=x','file:///example'])
    assert.throws(()=>modelTarget({url,id:'fixture'}));
  assert.equal(modelTarget({url:'http://127.0.0.1:8000/v1',id:'a'}).id,'a');
});
test('model request sends just one supplied image, text and configured model',async t=>{
  const target=modelTarget({id:'tiny',url:'https://vision.invalid/chat'});
  const image='data:image/jpeg;base64,/9j/2Q==';
  const body={image,prompt:'Describe the frame',extra:'unused'};
  let n=0;
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    n++;
    assert.equal(url.origin,'https://vision.invalid');
    assert.equal(opts.redirect,'error');
    assert.equal(opts.headers.Authorization,'Bearer fixture');
    const sent=JSON.parse(opts.body);
    assert.equal(sent.model,'tiny');
    assert.ok(!opts.body.includes('unused'));
    assert.equal(sent.messages[0].content.length,2);
    assert.equal(sent.messages[0].content[1].image_url.url,image);
    return Response.json({choices:[{message:{content:'frame note'},finish_reason:n===1?'stop':'length'}]});
  });
  assert.equal(await predict(target,body,'fixture'),'frame note');
  await assert.rejects(predict(target,body,'fixture'),/complete/);
  await assert.rejects(predict(target,{...body,image:'other'},'fixture'));
  assert.equal(n,2);
});
test('local session requires an origin, per-session header and explicit approval',async t=>{
  const desk=await start(); t.after(desk.close);
  const page=await fetch(desk.origin);
  const token=(await page.text()).match(/name="session" content="([^"]+)"/)[1];
  const headers={'content-type':'application/json',origin:desk.origin,'x-scene-session':token};
  const post=(route,body={},h={})=>fetch(desk.origin+'/api/'+route,{
    method:'POST',headers:{...headers,...h},body:JSON.stringify(body)});
  assert.equal((await post('info',{}, {'x-scene-session':''})).status,403);
  assert.equal((await post('info',{}, {origin:'https://other.invalid'})).status,403);
  assert.equal((await (await post('info')).json()).model,null);
  assert.equal((await post('connect')).status,200);
  const input={name:'luma_note',args:{luma:230}};
  assert.equal((await post('tool',input)).status,400);
  const result=await post('tool',{...input,approved:true});
  assert.match((await result.json()).text,/High/);
  assert.equal((await fetch(desk.origin+'/examples/config.json')).status,403);
});
