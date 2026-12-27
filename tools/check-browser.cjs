const {chromium,webkit,firefox}=require('playwright');
const {start}=require('../server');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const http=require('node:http');

async function run(engine){
  const requests=[];
  const model=http.createServer(async(req,res)=>{
    let body='';
    for await(const chunk of req)body+=chunk;
    requests.push(JSON.parse(body));
    res.setHeader('Content-Type','application/json');
    res.end(JSON.stringify({choices:[{message:{content:'Reviewed a pinned frame'},finish_reason:'stop'}]}));
  });
  await new Promise(resolve=>model.listen(0,'127.0.0.1',resolve));
  const desk=await start({model:{id:'vision-fixture',url:'http://127.0.0.1:'+model.address().port+'/v1/chat/completions'}});
  let browser;
  try{
    browser=await engine.launch(engine===chromium?{executablePath:process.env.CHROMIUM_PATH}:{});
    const p=await browser.newPage({viewport:{width:1320,height:920}});
    p.setDefaultTimeout(10000);
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.route(/^https?:/,r=>r.request().url().startsWith(desk.origin+'/')?r.continue():r.abort());
    await p.goto(desk.origin);
    await p.click('#connect');
    await p.waitForSelector('#args');
    await p.click('#shots button:nth-child(2)');
    assert.ok(await p.isDisabled('#run'));
    await p.check('#agree');
    await p.click('#run');
    await p.waitForSelector('#history article');
    assert.match(await p.textContent('#history'),/frame 24/);
    assert.ok(await p.isDisabled('#run'));
    if(engine===chromium && process.env.CAPTURE)
      await p.screenshot({path:'examples/preview.png',fullPage:true});
    await p.click('#model');
    await p.check('#agree');
    await p.click('#insert');
    assert.equal(await p.isChecked('#agree'),false);
    assert.equal(requests.length,0);
    await p.check('#agree');
    await p.click('#run');
    await p.waitForFunction(()=>document.querySelectorAll('article').length===2);
    assert.equal(requests.length,1);
    const content=requests[0].messages[0].content;
    assert.match(content[0].text,/frame 24/);
    assert.match(content[1].image_url.url,/^data:image\/jpeg;base64,/);
    assert.equal(content.length,2);
    const [dl]=await Promise.all([p.waitForEvent('download'),p.click('#export')]);
    const saved=await fs.readFile(await dl.path(),'utf8');
    assert.equal(JSON.parse(saved)[0].ms,1000);
    assert.doesNotMatch(saved,/image_url|image\/jpeg|Reference note/);
    await p.click('#shots button:first-child');
    assert.doesNotMatch(await p.inputValue('#prompt'),/frame 24/);
    await p.click('#mcp');
    if(engine===chromium){
      const data=await p.evaluate(async()=>{
        const canvas=document.createElement('canvas');
        canvas.width=160;canvas.height=90;
        const ctx=canvas.getContext('2d');
        const stream=canvas.captureStream(12);
        const rec=new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8'});
        const chunks=[];
        rec.ondataavailable=e=>chunks.push(e.data);
        const stopped=new Promise(resolve=>rec.onstop=resolve);
        rec.start();
        for(let i=0;i<7;i++){
          ctx.fillStyle=i%2?'navy':'teal';ctx.fillRect(0,0,160,90);
          await new Promise(resolve=>setTimeout(resolve,90));
        }
        rec.stop();await stopped;
        stream.getTracks().forEach(t=>t.stop());
        return Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()));
      });
      await p.setInputFiles('#file',{name:'test.webm',mimeType:'video/webm',buffer:Buffer.from(data)});
      await p.waitForFunction(()=>document.querySelector('#shots').children.length===1);
      await p.evaluate(()=>{document.querySelector('video').currentTime=.2;});
      await p.waitForFunction(()=>!document.querySelector('video').seeking);
      await p.click('#capture');
      await p.waitForFunction(()=>document.querySelector('#shots').children.length===2);
      await p.selectOption('#tool','luma_note');
      await p.check('#agree'); await p.click('#run');
      await p.waitForFunction(()=>document.querySelectorAll('#history article').length===3);
      const recent=await p.locator('#history article').first().textContent();
      assert.match(recent,/00:00.200.*luma_note/);
      assert.match(recent,/Mean luma/);
      assert.match(await p.textContent('#history'),/frame 24/);
      assert.equal(requests.length,1);
    }
    for(const width of [320,390,880,1300]){
      await p.setViewportSize({width,height:800});
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Overflow '+width);
    }
    assert.deepEqual(errors,[]);
    console.log(engine.name(),'OK');
  } finally {await browser?.close();desk.close();model.close();model.closeAllConnections();}
}
(async()=>{for(const engine of process.env.ALL_ENGINES?[chromium,webkit,firefox]:[chromium])await run(engine);})()
.catch(err=>{console.error(err);process.exitCode=1;});
