'use strict';
// Run the whole user journey with independent loopback endpoints. No paid APIs.
const {chromium,firefox,webkit}=require('playwright');
const {start}=require('../server');
const fs=require('node:fs/promises');
const assert=require('node:assert/strict');
const http=require('node:http');

async function exercise(engine){
  const calls=[],errors=[];
  let clip;
  const provider=http.createServer(async(req,res)=>{
    let data='';
    for await(const c of req)data+=c;
    const body=req.url==='/upload/image'?data:data?JSON.parse(data):null;
    calls.push({url:req.url,method:req.method,auth:req.headers.authorization,body});
    res.setHeader('content-type','application/json');
    if(req.url.startsWith('/view?')){
      res.writeHead(200,{'content-type':'video/webm'});res.end(clip||'fixture');return;
    }
    const results={
      '/upload/image':{name:'studio.jpg',subfolder:''},
      '/prompt':{prompt_id:'render-17'},
      '/history/render-17':{'render-17':{status:{completed:true},outputs:{'9':{videos:[
        {filename:'scene.webm',subfolder:'studio',type:'output'}]}}}},
      '/v1/models':{data:[{id:'sandbox-vision'}]},
      '/v1/chat/completions':{choices:[{message:{content:'A slow lavender river of light.'},finish_reason:'stop'}]},
      '/other':{output:[{type:'message',content:[{type:'output_text',text:'A violet ribbon at dusk.'}]}]},
      '/video':{task:{id:'test-701'},phase:'queued'},
      '/results/test-701':{phase:'done',clip:{url:'https://media.invalid/review.webm'}}
    };
    res.end(JSON.stringify(results[req.url]||{}));
  });
  await new Promise(r=>provider.listen(0,'127.0.0.1',r));
  const origin='http://127.0.0.1:'+provider.address().port;
  const desk=await start({mcpServers:{Second:{command:process.execPath,args:['examples/frame-tools.js']}}});
  let browser;
  try{
    browser=await engine.launch(engine===chromium?{executablePath:process.env.CHROMIUM_PATH}:{});
    const page=await browser.newPage({viewport:{width:1350,height:950},acceptDownloads:true});
    page.setDefaultTimeout(10000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.route(/^https?:/,async r=>{
      const url=r.request().url();
      if(url.startsWith(desk.origin+'/'))return r.continue();
      if(clip && url==='https://media.invalid/review.webm')
        return r.fulfill({body:clip,headers:{'Access-Control-Allow-Origin':'*','Content-Type':'video/webm'}});
      errors.push('Unexpected browser request');await r.abort();
    });
    const download=async selector=>{
      const [dl]=await Promise.all([page.waitForEvent('download'),page.click(selector)]);
      return fs.readFile(await dl.path());
    };
    const shot=async name=>{
      if(process.env.CAPTURE && engine===chromium)await page.screenshot({path:'examples/'+name+'.png',fullPage:true});
    };
    await page.goto(desk.origin);
    await page.waitForFunction(()=>document.querySelector('#profile').options.length===2);
    await page.click('#connect');await page.waitForSelector('#tool');
    await page.selectOption('#profile','Second');
    await page.click('#connect');await page.waitForSelector('#tool');
    await page.selectOption('#profile','Frame tools');
    assert.equal(await page.locator('#tool option').count(),2);
    await page.fill('#fields input:first-of-type >> nth=0','1000');
    await page.check('#agree');await page.click('#run');
    await page.waitForFunction(()=>document.querySelector('#history').textContent.includes('frame 24'));
    if(engine===chromium){
      await page.click('#generate');
      assert.match(await page.locator('#profile option:checked').innerText(),/Local reel/);
      await page.check('#agree');clip=await download('#run');
      assert.ok(clip.length>10000);
      assert.equal(calls.length,0);
    }
    await page.click('#model');await page.click('#add');
    await page.fill('#alias','Sandbox vision');await page.fill('#endpoint',origin+'/v1/chat/completions');
    await page.fill('#secret','demo-only');
    await page.click('#discover');
    await page.waitForFunction(()=>document.querySelector('#modelNames').options.length===1);
    await page.fill('#modelId','sandbox-vision');await page.click('#saveProfile');
    await page.waitForSelector('dialog',{state:'hidden'});
    await page.selectOption('#mode','tray');await page.click('#insert');
    await page.check('#agree');await page.click('#run');
    await page.waitForFunction(()=>document.querySelector('#history').textContent.includes('lavender'));
    const analysis=calls.find(c=>c.url==='/v1/chat/completions');
    assert.equal(analysis.auth,'Bearer demo-only');
    assert.equal(analysis.body.messages[0].content.length,4);
    assert.match(analysis.body.messages[0].content[0].text,/frame 24/);
    await page.click('#add');
    await page.selectOption('#kind','responses');
    await page.fill('#alias','Second vision');
    await page.fill('#endpoint',origin+'/other');
    await page.fill('#modelId','other-model');
    await page.selectOption('#auth','none');
    await page.click('#saveProfile');
    await page.waitForSelector('dialog',{state:'hidden'});
    await page.selectOption('#profile','Sandbox vision');
    assert.ok(await page.isHidden('#disconnect'));
    await page.selectOption('#compare','Second vision');
    await page.selectOption('#mode','tray');
    await page.check('#agree');
    assert.equal(await page.isDisabled('#run'),true);
    assert.equal(calls.filter(c=>c.url==='/other').length,0);
    await page.check('#secondConsent');
    await page.click('#run');
    await page.waitForSelector('.pair article');
    assert.equal(await page.locator('.pair article').count(),2);
    assert.equal(calls.filter(c=>c.url==='/other').length,1);
    assert.match(await page.textContent('.pair'),/violet/);
    assert.equal(calls.find(c=>c.url==='/other').body.input[0].content.length,4);
    await shot('compare');
    await page.locator('.pair article').first().getByText('Use as video prompt').click();
    await page.selectOption('#kind','custom');
    await page.fill('#alias','Studio render');
    await page.fill('#endpoint',origin+'/video');
    await page.fill('#modelId','river-v1');
    await page.selectOption('#auth','none');
    await page.fill('#mapping',JSON.stringify({
      body:{text:'$prompt',start_frame:'$image',render:'$params'},
      id:'task.id',state:'phase',poll:'/results/{id}',output:'clip.url'
    },null,2));
    await page.fill('#defaults','{"duration": 5}');
    await page.click('#saveProfile');
    await page.waitForSelector('dialog',{state:'hidden'});
    await page.selectOption('#mode','frame');
    assert.equal(await page.inputValue('#prompt'),'A slow lavender river of light.');
    await page.check('#agree');
    await page.click('#shots button:nth-child(2)');
    assert.equal(await page.isChecked('#agree'),false);
    await page.click('#shots button:first-child');
    await page.check('#agree');await page.click('#run');
    await page.waitForFunction(()=>document.querySelector('#queue').textContent.includes('test-701'));
    assert.equal(calls.filter(c=>c.url==='/video').length,1);
    const video=calls.find(c=>c.url==='/video');
    assert.equal(video.auth,undefined);
    assert.equal(video.body.render.duration,5);
    assert.equal(video.body.text,'A slow lavender river of light.');
    assert.ok(video.body.start_frame.startsWith('data:image/jpeg;base64,'));
    await page.getByText('Check now',{exact:true}).click();
    await page.waitForSelector('#queue a');
    assert.match(await page.textContent('#queue'),/succeeded/);
    await shot('generate');
    if(clip){
      await page.getByText('Load into monitor',{exact:true}).click();
      await page.waitForFunction(()=>document.querySelector('#video').readyState>=2);
    }
    await page.click('#manage');
    const saved=String(await download('#saveConfig'));
    assert.equal(JSON.parse(saved).profiles.length,3);
    assert.doesNotMatch(saved,/demo-only|command|temporary/);
    await page.click('#saved button:last-child');
    if(process.env.CAPTURE && engine===chromium){
      await page.selectOption('#kind','gemini');
      await page.fill('#alias','Video analysis');
      await page.locator('dialog').screenshot({path:'examples/connections.png'});
    }
    for(const width of [320,390,800,1280]){
      await page.setViewportSize({width,height:800});
      assert.ok(await page.evaluate(()=>{const d=document.querySelector('dialog');return d.scrollWidth<=d.clientWidth+1;}),'Dialog overflow '+width);
    }
    await page.click('#new');
    await page.selectOption('#kind','comfy');
    await page.fill('#alias','Graph test');
    await page.fill('#endpoint',origin+'/prompt');
    const graph={
      '3':{class_type:'CLIPTextEncode',inputs:{text:'template'}},
      '5':{class_type:'LoadImage',inputs:{image:'initial.jpg'}},
      '9':{class_type:'SaveVideo',inputs:{filename_prefix:'test'}}
    };
    await page.setInputFiles('#graphFile',{name:'fixture.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(graph))});
    await page.waitForFunction(()=>document.querySelector('#promptNode').options.length>1);
    await page.selectOption('#promptNode',{index:1});await page.selectOption('#imageNode','5');
    await page.click('#saveProfile');
    await page.waitForSelector('dialog',{state:'hidden'});
    await page.selectOption('#mode','frame');
    await page.fill('#prompt','Follow the river');
    await page.check('#agree');await page.click('#run');
    await page.waitForFunction(()=>document.querySelector('#queue').textContent.includes('render-17'));
    assert.match(calls.find(c=>c.url==='/upload/image').body,/image\/jpeg/);
    const submit=calls.find(c=>c.url==='/prompt').body;
    assert.equal(submit.prompt['5'].inputs.image,'studio.jpg');
    assert.equal(submit.prompt['3'].inputs.text,'Follow the river');
    await page.getByText('Check now',{exact:true}).click();
    const output=await download('#queue .job:first-child button:has-text("Save video")');
    assert.deepEqual(output,clip||Buffer.from('fixture'));
    assert.ok(calls.some(c=>c.url.startsWith('/view?filename=scene.webm')));
    await page.reload();
    await page.waitForSelector('#queue a');
    assert.equal(calls.filter(c=>c.url==='/video').length,1);
    assert.deepEqual(errors,[]);
    console.log(engine.name(),'Two MCP sessions → model discovery → multi-frame input → video job → result → reload OK');
  }finally{await browser?.close();await desk.close();provider.close();provider.closeAllConnections();}
}
(async()=>{for(const engine of process.env.ALL_ENGINES?[chromium,webkit,firefox]:[chromium])await exercise(engine);})()
.catch(e=>{console.error(e);process.exitCode=1;});
