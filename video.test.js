'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const os=require('node:os');
const fs=require('node:fs');
const path=require('node:path');
const {Registry}=require('./profiles');
const {Jobs}=require('./jobs');
const {payload}=require('./video');
const image='data:image/jpeg;base64,/9j/2Q==';
const prompt='local test prompt';
const media='https://media.invalid/film.mp4?access=temporary';
const base='https://provider.invalid';
const nonce='request-number-one';
function provider(kind,more={}){
  const profiles=[{kind,name:'Video',url:base+'/submit',key:'fixture-secret',...more}];
  const registry=new Registry({profiles});
  return {p:registry.get('Video'),registry};
}
function fixture(t,answers){
  const calls=[];
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    calls.push({url:url.href,...opts,body:opts.body && JSON.parse(opts.body)});
    const response=answers.shift();
    if(!response)throw Error('No scripted response left');
    return response instanceof Response?response:Response.json(response);
  });
  return calls;
}

test('fal uses returned control paths, distinguishes status and output, never reposts a nonce',async t=>{
  const {p,registry}=provider('fal',{imageField:'start_image_url'});
  const calls=fixture(t,[
    {request_id:'job',status_url:base+'/q/status',response_url:base+'/q/result',cancel_url:base+'/q/cancel'},
    {status:'IN_PROGRESS'},{status:'COMPLETED'},{video:{url:media}}
  ]);
  const j=new Jobs();
  const data={nonce,prompt,images:[image],params:{duration:'5'}};
  const job=await j.submit(p,data);
  assert.equal(job.state,'queued');
  assert.deepEqual(await j.submit(p,data),job);
  assert.equal((await j.action(job.id,'poll',registry)).state,'running');
  const final=await j.action(job.id,'poll',registry);
  assert.equal(final.media,media);
  assert.equal(final.state,'succeeded');
  assert.deepEqual(calls.map(c=>c.url.slice(base.length)),['/submit','/q/status','/q/status','/q/result']);
  assert.equal(calls[0].body.start_image_url,image);
  assert.ok(calls.every(c=>c.headers.Authorization==='Key fixture-secret' && c.redirect==='error'));
});
test('cancel requested is separate from canceled, and a job can still finish',async t=>{
  const {p,registry}=provider('fal');
  const calls=fixture(t,[{request_id:'j',status_url:base+'/s',cancel_url:base+'/c'},
    new Response(null,{status:204}),{status:'IN_PROGRESS'},{status:'COMPLETED',video:{url:media}}]);
  const j=new Jobs();
  await j.submit(p,{nonce,prompt});
  assert.equal((await j.action(nonce,'cancel',registry)).state,'cancel requested');
  assert.equal(calls[1].method,'PUT');
  assert.equal((await j.action(nonce,'poll',registry)).state,'cancel requested');
  assert.equal((await j.action(nonce,'poll',registry)).state,'succeeded');
});
test('Replicate accepts a version and a reference image and supports cancellation',async t=>{
  const {p,registry}=provider('replicate',{id:'version-id'});
  const calls=fixture(t,[{id:'one',status:'starting'},{status:'canceled'}]);
  const j=new Jobs();
  await j.submit(p,{nonce,prompt,images:[image]});
  assert.deepEqual(calls[0].body,{version:'version-id',input:{prompt,image}});
  await assert.rejects(j.action(nonce,'forget',registry));
  assert.equal((await j.action(nonce,'cancel',registry)).state,'canceled');
  assert.equal(calls[1].url,base+'/v1/predictions/one/cancel');
  await j.action(nonce,'forget',registry);
  assert.deepEqual(j.list(),[]);
});
test('Wan submits async, reloads a journal without input or secrets and checks the same job',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'scene-journal-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,'jobs.json');
  const {p,registry}=provider('wan',{id:'sample-t2v'});
  const calls=fixture(t,[{output:{task_id:'abc',task_status:'PENDING'}},
    {output:{task_status:'SUCCEEDED',video_url:media}}]);
  const j=new Jobs(file);
  await j.submit(p,{prompt,nonce,params:{resolution:'720P'}});
  assert.equal(calls[0].headers['X-DashScope-Async'],'enable');
  assert.equal(calls[0].body.parameters.resolution,'720P');
  assert.deepEqual(calls[0].body.input,{prompt});
  const restored=new Jobs(file);
  await assert.rejects(restored.action(nonce,'poll',provider('wan',{id:'other'}).registry));
  assert.equal((await restored.action(nonce,'poll',registry)).media,media);
  assert.equal(calls[1].url,base+'/api/v1/tasks/abc');
  assert.doesNotMatch(fs.readFileSync(file,'utf8'),/fixture-secret|local test prompt|temporary|media.invalid/);
});
test('custom mapping supports nested arguments, arbitrary status names and result paths',async t=>{
  const mapping={body:{input:[{content:'$prompt',still:'$image'}],options:'$params'},
    id:'task.key',poll:'/jobs/{id}',state:'phase',states:{ready:'succeeded'},output:'artifacts.0.link'};
  const {p,registry}=provider('custom',{mapping});
  const calls=fixture(t,[{task:{key:'job-id'}},{phase:'READY',artifacts:[{link:media}]}]);
  const j=new Jobs();
  await j.submit(p,{nonce,prompt,images:[image],params:{fps:12}});
  assert.deepEqual(calls[0].body,{input:[{content:prompt,still:image}],options:{fps:12}});
  assert.equal((await j.action(nonce,'poll',registry)).media,media);
  assert.equal(calls[1].url,base+'/jobs/job-id');
});
test('custom synchronous responses work, explicit rejection and off-origin controls are contained',async t=>{
  const {p}=provider('custom');
  const calls=fixture(t,[{url:media},{status:'failed'},{request_id:'one',status_url:'https://unrelated.invalid/jobs'}]);
  const j=new Jobs();
  assert.equal((await j.submit(p,{nonce,prompt})).media,media);
  assert.equal((await j.submit(p,{nonce:nonce+'2',prompt})).state,'failed');
  const fal=provider('fal').p;
  await assert.rejects(j.submit(fal,{nonce:nonce+'3',prompt}),/origin/);
  assert.equal(j.list()[0].state,'unconfirmed');
  assert.equal(calls.length,3);
});
test('a lost response leaves an uncertain receipt and invalid inputs are stopped before POST',async t=>{
  const {p}=provider('replicate');
  const calls=fixture(t,[]);
  const j=new Jobs();
  assert.throws(()=>payload(p,{images:[image,image],prompt}));
  await assert.rejects(j.submit(p,{nonce,prompt}));
  assert.equal((await j.submit(p,{nonce,prompt})).state,'unconfirmed');
  assert.equal(calls.length,1);
});
