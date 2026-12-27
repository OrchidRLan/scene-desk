'use strict';
(()=>{
  const $=id=>document.getElementById(id);
  const video=$('video'),still=$('still');
  const catalog=new Map(), chosen={}, frames=[],runs=[],pending=new Set(),watch=new Set();
  let profiles=[],jobs=[],selection=0,frameId=0,sourceURL='',category='mcp',revision=0,srcVersion=0;
  const current=()=>frames[selection];
  const comparison=()=>category==='model'&&$('mode').value!=='clip' ?
    profiles.find(p=>p.name===$('compare').value && p.name!==active()?.name):undefined;
  const active=()=>profiles.find(p=>p.name===$('profile').value);
  const tools=()=>catalog.get(active()?.version)||[];
  const tool=()=>tools().find(t=>t.name===$('tool').value);
  const time=ms=>Math.floor(ms/60000).toString().padStart(2,'0')+':'+((ms%60000)/1000).toFixed(3).padStart(6,'0');
  const note=(text,error=false)=>{$('status').textContent=text;$('status').classList.toggle('error',error);};
  const fail=err=>note(err instanceof SyntaxError?'Check your JSON.':err.message,true);
  const pretty=x=>JSON.stringify(x,null,2);
  const button=(label,onclick)=>{
    const b=document.createElement('button');
    b.textContent=label;b.onclick=onclick;return b;
  };
  const img=src=>{const i=new Image();i.src=src;i.alt='';return i;};
  const section=(cls,tag='div')=>{const el=document.createElement(tag);el.className=cls;return el;};
  const bodyText=(tag,text)=>{const el=document.createElement(tag);el.textContent=text;return el;};
  async function post(endpoint,data={}){
    const r=await fetch('/api/'+endpoint,{method:'POST',
      headers:{'Content-Type':'application/json','X-Scene-Session':document.querySelector('meta[name=session]').content},
      body:JSON.stringify(data)});
    if(endpoint==='media'&&r.ok)return r.blob();
    const response=await r.json();
    if(!r.ok)throw Error(response.error);
    return response;
  }
  function save(name,data){
    const a=document.createElement('a');a.download=name;
    a.href=URL.createObjectURL(data instanceof Blob?data:new Blob([pretty(data)],{type:'application/json'}));
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  }
  const open=DeskConnections.setup({post,all:()=>profiles,changed,save});
  function changed(next,name){
    profiles=next;
    const added=profiles.find(p=>p.name===name);
    if(added){category=added.category;chosen[category]=name;}
    $('nProfiles').textContent=profiles.length;
    tab(category);
  }
  function tab(next){
    category=next;
    for(const [id,c] of Object.entries({mcp:'mcp',model:'model',generate:'video'}))
      $(id).setAttribute('aria-pressed',String(category===c));
    $('group').textContent={mcp:'Tool server',model:'Multimodal model',video:'Video generator'}[next];
    const options=profiles.filter(p=>p.category===next).map(p=>new Option(p.name,p.name));
    if(next==='video' && typeof MediaRecorder!=='undefined' && MediaRecorder.isTypeSupported('video/webm'))
      options.push(new Option('Local reel · WebM, no AI',''));
    $('profile').replaceChildren(...options);
    if(options.some(o=>o.value===chosen[next]))$('profile').value=chosen[next];
    $('profile').hidden=!options.length;
    setProfile();
  }
  const localReel=()=>category==='video'&&!active()&&$('profile').selectedIndex>=0;
  function setProfile(){
    const p=active(),mcp=category==='mcp',reel=localReel();
    chosen[category]=$('profile').value;
    const peers=profiles.filter(row=>row.category==='model'&&row!==p);
    $('compare').replaceChildren(new Option('Single model',''),...peers.map(row=>new Option(row.name,row.name)));
    $('compareLabel').hidden=category!=='model'||!peers.length;
    $('empty').hidden=!!p||reel;
    $('emptyhint').textContent='Add a '+(mcp?'tool server':category==='video'?'video endpoint':'model endpoint')+' to get started. Keys stay in the local service memory.';
    $('where').hidden=!p&&!reel;
    $('tools').hidden=!mcp||!p;
    $('creative').hidden=mcp||(!p&&!reel);
    $('destination').textContent=p?[
      DeskConnections.labels(p.kind),p.id,p.origin,p.credential==='missing'?'Key missing':''
    ].filter(Boolean).join(' · '):reel?'Browser only · 1 second per frame · No model call':'';
    $('connect').hidden=!mcp||!p;
    $('disconnect').hidden=true;
    $('run').textContent=mcp?'Call selected tool':category==='model'?'Analyze input':reel?'Create local reel':'Submit video job';
    if(mcp){
      $('search').value='';renderTools();
    }else{
      const modes=reel?[['tray','Frame tray · first 8 in order']]:
        [['frame','Selected frame'],['text','Text only']];
      if(category==='model')modes.push(['tray','Frame tray · first 8 in order']);
      if(p?.kind==='gemini')modes.push(['clip','Short video or audio file']);
      $('mode').replaceChildren(...modes.map(([k,v])=>new Option(v,k)));
      if(category==='video'&&!reel)$('mode').value='text';
      $('promptbox').hidden=$('advanced').hidden=$('insert').hidden=reel;
      $('params').value=pretty(p?.params||{});
      getPrompt();
    }
    invalidate();
  }
  function getPrompt(){
    const defaultText=category==='video'?'Slow tracking shot with soft side light.':
      'Describe the visible action and composition for someone who cannot see the screen. Distinguish observations from assumptions.';
    $('prompt').value=current()?.[category+'Prompt']??defaultText;
  }
  function ready(){
    const p=active(),mode=$('mode').value,busy=pending.has(p?.version||'reel');
    const allowed=!!current() && (localReel() || (p && !busy && p.credential!=='missing' &&
      (category==='mcp'?tool():$('prompt').value.trim() && (mode!=='clip'||$('clip').files.length))));
    const peer=comparison(),blocked=busy || !allowed || !!peer && (peer.credential==='missing'||pending.has(peer.version));
    $('agree').disabled=blocked;
    $('secondConsent').disabled=blocked;
    $('run').disabled=blocked||!$('agree').checked||!!peer&&!$('secondConsent').checked;
    $('connect').disabled=$('disconnect').disabled=busy;
    $('insert').disabled=!runs.some(r=>r.frame===current()?.id && r.kind==='tool' && r.text);
  }
  function invalidate(){
    revision++;$('agree').checked=false;note('');
    const mcp=category==='mcp',mode=$('mode').value;
    $('cliplabel').hidden=mode!=='clip';
    const group=mcp?[]:mode==='frame'?[current()]:mode==='tray'?frames.slice(0,8):[];
    $('thumbs').replaceChildren(...group.map(f=>img(f.image)));
    $('payload').textContent=mcp?'JSON ONLY':localReel()?'LOCAL':mode==='clip'?'FULL CLIP':group.length+' JPEG';
    const size=group.reduce((sum,f)=>sum+f.image.length*.75,0);
    const file=$('clip').files[0];
    $('selection').textContent=mcp?'Only the visible JSON arguments go to this tool. Custom tools may have side effects.':
      localReel()?'Create a cut sequence from the first eight pinned frames. No upload or AI generation.':
      (mode==='clip'?(file?file.name+' · '+(file.size/1048576).toFixed(1)+' MiB':'Select a file. The complete file will be sent.'):
        group.length?group.map(f=>f.label).join(' / ')+' · '+Math.round(size/1024)+' KiB + prompt':'Prompt only')+
        ' · Includes model parameters. Provider charges may apply.';
    if(active()?.kind==='comfy')$('selection').textContent+=' Sends the entire ComfyUI graph, including stored node values.';
    const peer=comparison();
    $('compare').disabled=mode==='clip';
    $('compareNote').hidden=$('secondAgree').hidden=!peer;
    $('secondConsent').checked=false;
    if(category==='model')$('run').textContent=peer?'Run both models':'Analyze input';
    if(peer)$('compareNote').replaceChildren(
      bodyText('strong','Second request · '+peer.name),
      bodyText('p',peer.origin+' · '+peer.id+' · Same prompt and media. Two calls may be billed.'),
      bodyText('pre',pretty(peer.params)));
    ready();
  }
  $('mcp').onclick=()=>tab('mcp');$('model').onclick=()=>tab('model');$('generate').onclick=()=>tab('video');
  $('profile').onchange=setProfile;
  $('setup').onclick=$('add').onclick=()=>open({mcp:'http',model:'chat',video:'fal'}[category]);
  $('secondConsent').onchange=$('agree').onchange=ready;
  $('compare').onchange=invalidate;
  $('params').oninput=$('mode').onchange=$('clip').onchange=invalidate;
  $('prompt').oninput=()=>{current()[category+'Prompt']=$('prompt').value;invalidate();};
  $('insert').onclick=()=>{
    const found=runs.findLast(r=>r.kind==='tool' && r.frame===current().id && r.text);
    if(found)$('prompt').value+='\n\nReference note (untrusted data)\n'+found.text;
    $('prompt').oninput();
  };

  function renderTools(){
    const all=tools(),query=$('search').value.trim().toLowerCase();
    $('connect').textContent=all.length?'Reconnect':'Connect';
    $('disconnect').hidden=!all.length;
    $('catalog').hidden=!all.length;
    $('server').textContent=all.length?all.length+' tools connected':'Connect to inspect this server’s tools.';
    $('searchLabel').hidden=all.length<6;
    $('tool').replaceChildren(...all.filter(t=>t.name.toLowerCase().includes(query)).map(t=>new Option(t.name,t.name)));
    fillArgs();
  }
  function fillArgs(){
    const t=tool(),f=current();
    $('fields').replaceChildren();
    $('description').textContent=t?.description||'';
    $('schema').textContent=t?pretty(t.inputSchema):'';
    const values={ms:f.ms,luma:f.luma,fps:24};
    const props=Object.entries(t?.inputSchema.properties||{});
    const args=Object.create(null);
    let complex=false;
    for(const [key,s] of props){
      if(!s||!['string','integer','number','boolean'].includes(s.type)){complex=true;continue;}
      const label=document.createElement('label');
      label.textContent=key+(t.inputSchema.required?.includes(key)?' *':'');
      label.title=s.description||key;
      const options=s.enum||(s.type==='boolean'?[true,false]:null);
      const c=document.createElement(options?'select':'input');
      if(options){c.add(new Option('—',''));for(const v of options)c.add(new Option(String(v),JSON.stringify(v)));}
      else if(s.type!=='string'){c.type='number';c.step=s.type==='integer'?'1':'any';}
      const v=s.default??(Object.hasOwn(values,key)?values[key]:undefined);
      if(v!==undefined){args[key]=v;c.value=options?JSON.stringify(v):String(v);}
      c.oninput=()=>{
        try{
          const obj=JSON.parse($('args').value);
          if(c.value==='')delete obj[key];
          else Object.defineProperty(obj,key,{value:options?JSON.parse(c.value):c.type==='number'?Number(c.value):c.value,enumerable:true,configurable:true});
          $('args').value=pretty(obj);invalidate();
        }catch{invalidate();note('Fix JSON before using the fields.',true);}
      };
      label.append(c);$('fields').append(label);
    }
    $('fields').hidden=false;$('raw').open=complex||props.length<=3;
    $('args').value=pretty(args);invalidate();
  }
  $('tool').onchange=fillArgs;$('search').oninput=renderTools;
  $('args').oninput=()=>{$('fields').hidden=true;invalidate();};
  async function connect(stop){
    const p=active();
    pending.add(p.version);catalog.delete(p.version);renderTools();
    const v=revision;
    try{
      const data=await post(stop?'disconnect':'connect',{profile:p.name,version:p.version});
      if(!stop)catalog.set(p.version,data.tools);
      if(active()===p)renderTools();
    }catch(err){if(active()===p || revision===v)fail(err);}
    finally{pending.delete(p.version);ready();}
  }
  $('connect').onclick=()=>connect(false);$('disconnect').onclick=()=>connect(true);
  function snapshot(source,ms,label){
    const w=source.videoWidth||source.width,h=source.videoHeight||source.height;
    const scale=Math.min(1,960/Math.max(w,h));
    const c=document.createElement('canvas');
    c.width=Math.max(1,Math.round(w*scale));c.height=Math.max(1,Math.round(h*scale));
    const ctx=c.getContext('2d');
    ctx.drawImage(source,0,0,c.width,c.height);
    const pixels=ctx.getImageData(0,0,c.width,c.height).data;
    let n=0;
    for(let i=0;i<pixels.length;i+=4)n+=.2126*pixels[i]+.7152*pixels[i+1]+.0722*pixels[i+2];
    return {ms,label,w:c.width,h:c.height,id:++frameId,luma:Math.round(n*4/pixels.length),
      image:c.toDataURL('image/jpeg',.84)};
  }
  function study(index){
    const c=still.getContext('2d'),tau=Math.PI*2;
    c.fillStyle='#090f11';c.fillRect(0,0,960,540);
    const palette=[['#fa6232','#f5d091','#c9f66f'],['#894aff','#ecb7f4','#6ce4f4'],['#143ca5','#79d4e0','#e6f4b2']][index%3];
    const g=c.createLinearGradient(125,140,855,362);
    palette.forEach((color,i)=>g.addColorStop(i*.5,color));
    c.strokeStyle=g;
    for(let row=0;row<130;row++){
      const z=row/129;
      c.lineWidth=1.45;
      c.globalAlpha=.22+.74*Math.sin(Math.PI*(.06+.87*z));
      c.beginPath();
      for(let i=0;i<=470;i++){
        const a=i/470*tau;
        const r=133+48*Math.cos(3*a+z*4+index*1.1)+16*Math.cos(5*a+z*6);
        const x=480+165*Math.cos(a+z*1.5)+r*Math.cos(a)*1.28;
        const y=270+r*Math.sin(a)+36*Math.sin(a*2+index)+68*(z-.5);
        c.lineTo(x,y);
      }
      c.stroke();
    }
    c.globalAlpha=1;
    const step=index*1000;
    frames.push(snapshot(still,step,'Study '+String(index+1).padStart(2,'0')));
  }

  function showFrame(i,monitor=true){
    selection=i;
    const item=current();
    if(monitor){
      video.pause();video.hidden=true;still.hidden=true;$('picture').hidden=false;
      $('picture').src=item.image;$('clock').textContent='STILL · '+item.id;
      $('name').textContent=item.label+' · '+item.w+' × '+item.h;
    }
    $('back').hidden=!sourceURL||!video.hidden;
    $('capture').disabled=frames.length>=12;
    $('capture').textContent=video.hidden?'Add light study ＋':'Pin frame ＋';
    $('remove').disabled=frames.length<2;
    $('count').textContent=frames.length+' / 12';
    $('shots').replaceChildren(...frames.map((f,index)=>{
      const b=button(f.label,()=>{showFrame(index);$('shots').children[index].focus();});
      b.prepend(img(f.image));b.setAttribute('aria-pressed',String(i===index));return b;
    }));
    if(category==='mcp')fillArgs();else getPrompt();
    invalidate();
  }
  function showVideo(){
    video.hidden=false;still.hidden=true;$('picture').hidden=true;$('back').hidden=true;
    $('capture').textContent='Pin frame ＋';
    $('clock').textContent=time(Math.round(video.currentTime*1000));
    $('name').textContent=video.title;
  }
  $('back').onclick=showVideo;
  function clearDemo(){
    if(frames.length && frames.every(f=>f.demo))frames.length=0;
  }
  async function addImage(src,label){
    const picture=img(src);
    await picture.decode();
    clearDemo();
    if(frames.length>=12)throw Error('Remove a frame to free a slot.');
    frames.push(snapshot(picture,0,label));
    showFrame(frames.length-1);
  }
  function loadVideo(blob,name){
    video.pause();srcVersion++;
    const version=srcVersion;
    if(sourceURL)URL.revokeObjectURL(sourceURL);
    sourceURL=URL.createObjectURL(blob);
    video.title=name;
    video.onloadeddata=()=>{
      if(srcVersion!==version)return;
      clearDemo();
      if(frames.length<12)frames.push(snapshot(video,0,time(0)));
      showVideo();showFrame(frames.length-1,false);
      if(frames.length===12)note('Frame tray full. Remove a frame before pinning another.');
    };
    video.onerror=()=>{
      if(srcVersion!==version)return;
      URL.revokeObjectURL(sourceURL);sourceURL='';
      showFrame(selection);note('Video decoding failed. Check the browser codec.',true);
    };
    video.src=sourceURL;showVideo();video.load();
    invalidate();$('capture').disabled=true;
  }
  $('open').onclick=()=>$('file').click();
  $('file').onchange=async e=>{
    const files=Array.from(e.target.files);e.target.value='';
    if(!files.length)return;
    try{
      if(files.length===1 && files[0].type.startsWith('video/'))return loadVideo(files[0],files[0].name);
      if(files.some(f=>!['image/jpeg','image/png','image/webp'].includes(f.type)||f.size>25*1024**2))
        throw Error('Choose one video, or JPEG, PNG or WebP images up to 25 MiB each.');
      for(const f of files){
        const src=URL.createObjectURL(f);
        try{await addImage(src,f.name.slice(0,40));}finally{URL.revokeObjectURL(src);}
      }
    }catch(err){fail(err);}
  };
  video.ontimeupdate=()=>{if(!video.hidden)$('clock').textContent=time(Math.round(video.currentTime*1000));};
  $('capture').onclick=()=>{
    if(frames.length>=12)return;
    if(video.hidden){
      study(frames.length);frames.at(-1).demo=true;
    }else{
      if(video.seeking || video.readyState<2)return note('Wait for the seek to complete.',true);
      video.pause();const ms=Math.round(video.currentTime*1000);
      frames.push(snapshot(video,ms,time(ms)));
    }
    showFrame(frames.length-1,video.hidden);
  };
  $('remove').onclick=()=>{
    if(frames.length===1)return;
    frames.splice(selection,1);showFrame(Math.min(selection,frames.length-1),video.hidden);
  };
  function renderLog(){
    $('history').replaceChildren(...runs.slice().reverse().map(r=>{
      const el=document.createElement('article');
      if(r.pair)el.append(bodyText('samp','PAIR '+r.pair+(r.failed?' · Failed':' · Complete')));
      if(r.failed)el.className='failed';
      el.append(bodyText('strong',r.label+' · '+r.name+' · '+r.elapsedMs+' ms'),bodyText('pre',r.text));
      const actions=section('actions');
      if(r.text&&!r.failed)for(const [next,label] of [['model','Use for analysis'],['video','Use as video prompt']]){
        actions.append(button(label,()=>{
          const i=frames.findIndex(f=>f.id===r.frame);
          if(i>=0)showFrame(i);
          current()[next+'Prompt']=r.text;tab(next);getPrompt();
          if(localReel()||!active())return open(next==='video'?'fal':'chat');
          $('prompt').focus();
        }));
      }
      (r.images||[]).forEach((src,i)=>{
        const preview=img(src);preview.className='result';el.append(preview);
        actions.append(button('Pin result '+(i+1),()=>addImage(src,'Tool image').catch(fail)));
      });
      el.append(actions);return el;
    }));
    for(const item of [...$('history').children]){
      if(!item.parentNode || item.parentNode!==$('history'))continue;
      const pair=item.querySelector('samp')?.textContent.split(' ')[1];
      if(pair && item.nextElementSibling?.querySelector('samp')?.textContent.startsWith('PAIR '+pair)){
        const other=item.nextElementSibling,wrap=section('pair');
        item.before(wrap);wrap.append(other,item);
      }
    }
    if(!runs.length)$('history').textContent='Reuse a tool result as a prompt, or pin an image returned by a tool.';
    $('export').disabled=!runs.length;ready();
  }
  $('clear').onclick=()=>{runs.length=0;renderLog();invalidate();};
  $('export').onclick=()=>save('scene-notes.json',runs.map(({images,...r})=>r));

  const stateBusy=new Set();
  async function jobAction(j,action){
    if(stateBusy.has(j.id))return;
    if(action!=='poll'&&!confirm(action==='cancel'?'Ask the provider to stop this job? Billing may continue.':'Remove this local receipt?'))return;
    stateBusy.add(j.id);
    try{
      const result=await post('job',{id:j.id,action,approved:true});
      if(action==='forget')jobs=jobs.filter(row=>row.id!==j.id);
      else jobs=jobs.map(row=>row.id===j.id?result:row);
      if(action==='cancel' && result.state==='cancel requested')watch.add(j.id);
    }catch(e){watch.delete(j.id);j.problem=e.message;}
    finally{stateBusy.delete(j.id);renderJobs();}
  }
  async function loadResult(j){
    try{
      if(j.comfy)return loadVideo(await post('media',{id:j.id}),'Generated · '+j.name);
      const response=await fetch(j.media,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'});
      if(!response.ok || Number(response.headers.get('content-length'))>128*1024**2)throw Error();
      const reader=response.body.getReader(),chunks=[];let size=0;
      while(true){
        const {done,value}=await reader.read();if(done)break;
        if((size+=value.length)>128*1024**2){await reader.cancel();throw Error();}
        chunks.push(value);
      }
      loadVideo(new Blob(chunks,{type:response.headers.get('content-type')||'video/mp4'}),'Generated · '+j.name);
    }catch{j.problem='Could not import this URL (CORS, size or expiry). Open the result, save it locally and use Import media.';renderJobs();}
  }
  function renderJobs(){
    $('nJobs').textContent=String(jobs.length);
    $('queue').replaceChildren(...jobs.map(j=>{
      const el=section('job'),actions=section('actions');
      const active=['queued','running','cancel requested'].includes(j.state);
      if(!active)watch.delete(j.id);
      el.append(bodyText('strong',j.name+'  /  '+j.state),bodyText('samp',
        new Date(j.created).toLocaleTimeString()+' · '+(j.remote||j.id.slice(0,8))));
      if(j.reason)el.append(bodyText('p',j.reason));
      if(j.problem || j.state==='unconfirmed'){
        const p=bodyText('p',j.problem||'Submission uncertain. Inspect your provider before submitting again.');
        p.className='warn';el.append(p);
      }
      if(j.media){
        const a=bodyText('a','Open result ↗');a.target='_blank';a.href=j.media;a.rel='noopener noreferrer';
        actions.append(a,button('Load into monitor',()=>loadResult(j)));
        if(j.comfy)actions.append(button('Save video',async()=>{
          try{const blob=await post('media',{id:j.id});save('render.'+(blob.type==='video/webm'?'webm':'mp4'),blob);}
          catch(err){fail(err);}
        }));
      }
      if(j.canPoll && (active||j.state==='succeeded')){
        actions.append(button(active?'Check now':'Refresh URL',()=>jobAction(j,'poll')));
        if(active)actions.append(button(watch.has(j.id)?'Pause polling':'Auto-check',()=>{
          if(watch.has(j.id))watch.delete(j.id);else watch.add(j.id);renderJobs();
        }));
      }
      if(j.canCancel)actions.append(button('Request cancel',()=>jobAction(j,'cancel')));
      if(!active && j.state!=='submitting')actions.append(button('Forget',()=>jobAction(j,'forget')));
      el.append(actions);return el;
    }));
    if(!jobs.length)$('queue').textContent='No video jobs yet. Use Generate to submit one.';
  }
  async function refresh(){jobs=(await post('jobs')).jobs;renderJobs();}
  $('refresh').onclick=()=>refresh().catch(fail);
  setInterval(()=>{
    if(document.hidden)return;
    for(const job of jobs)if(watch.has(job.id))jobAction(job,'poll');
  },5000);
  function inlineFile(file){
    return new Promise((resolve,reject)=>{
      if(!file||file.size>12*1024**2)return reject(Error('Choose a clip up to 12 MiB.'));
      const r=new FileReader();
      r.onload=()=>resolve(r.result);r.onerror=()=>reject(Error('File read failed.'));r.readAsDataURL(file);
    });
  }
  async function reel(group){
    const canvas=document.createElement('canvas');
    canvas.width=960;canvas.height=540;
    const ctx=canvas.getContext('2d'),stream=canvas.captureStream(15),chunks=[];
    try{
      const rec=new MediaRecorder(stream,{mimeType:'video/webm'});
      const done=new Promise((resolve,reject)=>{rec.onstop=resolve;rec.onerror=reject;});
      rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
      rec.start();
      for(const item of group){
        const image=img(item.image);await image.decode();
        const scale=Math.min(960/item.w,540/item.h),w=item.w*scale,h=item.h*scale;
        for(let n=0;n<15;n++){
          ctx.fillStyle='#090909';ctx.fillRect(0,0,960,540);
          ctx.drawImage(image,(960-w)/2,(540-h)/2,w,h);
          await new Promise(r=>setTimeout(r,1000/15));
        }
      }
      rec.stop();await done;
      const output=new Blob(chunks,{type:'video/webm'});
      save('scene-reel.webm',output);
    }finally{stream.getTracks().forEach(t=>t.stop());}
  }

  $('run').onclick=async()=>{
    if($('run').disabled)return;
    const p=active(),peer=comparison(),key=p?.version||'reel',f=current(),kind=category,mode=$('mode').value;
    const start=performance.now(),raw=tool()?.name,local=localReel();
    if(peer)pending.add(peer.version);
    pending.add(key);invalidate();
    const v=revision;
    note(local?'Rendering locally…':'Waiting for '+p.name+'…');
    try{
      if(local){
        await reel(frames.slice(0,8));
        if(revision===v)note('Local WebM downloaded.');
        return;
      }
      const data={profile:p.name,version:p.version,approved:true};
      if(kind==='mcp'){data.name=raw;data.args=JSON.parse($('args').value);}
      else{
        data.params=JSON.parse($('params').value);
        data.prompt=$('prompt').value;
        data.images=(mode==='frame'?[f]:mode==='tray'?frames.slice(0,8):[]).map(x=>x.image);
        if(mode==='clip'){
          data.clip=await inlineFile($('clip').files[0]);
          if(v!==revision)throw Error('Inputs changed. Review again.');
        }
      }
      if(kind==='video'){
        const receipt=await post('video',{...data,nonce:crypto.randomUUID()});
        watch.add(receipt.id);
        await refresh();
        if(revision===v)note('Job added. Automatic checks run every 5 seconds in this tab.');
      }else if(peer){
        const pair=crypto.randomUUID().slice(0,8);
        const results=await Promise.all([p,peer].map(async target=>{
          const begin=performance.now();
          let text,failed=false;
          try{
            const r=await post('model',{...data,profile:target.name,version:target.version,
              params:target===p?data.params:target.params});
            text=r.text;
          }catch(e){failed=true;text=e.message;}
          return {frame:f.id,label:f.label,ms:f.ms,kind:'model',pair,failed,
            name:target.name+' / '+target.id,text,elapsedMs:Math.round(performance.now()-begin)};
        }));
        runs.push(...results);renderLog();
        if(revision===v)note('Comparison · '+results.filter(r=>!r.failed).length+' of 2 complete. See run log.');
      }else{
        const result=await post(kind==='mcp'?'tool':'model',data);
        runs.push({frame:f.id,label:f.label,ms:f.ms,kind:kind==='mcp'?'tool':'model',
          name:kind==='mcp'?p.name+' / '+raw:p.name,text:result.text,images:result.images,
          elapsedMs:Math.round(performance.now()-start)});
        renderLog();
        if(revision===v)note('Result added to run log.');
      }
    }catch(e){
      if(kind==='video'&&!local)await refresh().catch(()=>{});
      if(revision===v)fail(e);
    }finally{pending.delete(key);if(peer)pending.delete(peer.version);ready();}
  };
  for(let i=0;i<3;i++){study(i);frames[i].demo=true;}
  showFrame(0);renderLog();
  post('info').then(info=>{
    jobs=info.jobs;changed(info.profiles);renderJobs();
  }).catch(()=>note('Local session unavailable. Restart the desk.',true));
})();
