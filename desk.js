'use strict';
(()=>{
  const $=id=>document.getElementById(id);
  const video=$('video'),still=$('still');
  let info={},tools=[],frames=[],selection=0,runs=[],vision=false,working=false,url='',revision=0;
  const current=()=>frames[selection];
  const initialPrompt=$('prompt').value;
  const activeTool=()=>tools.find(t=>t.name===$('tool').value);
  const notify=text=>{$('status').textContent=text;};
  const time=ms=>Math.floor(ms/60000).toString().padStart(2,'0')+':'+((ms%60000)/1000).toFixed(3).padStart(6,'0');

  async function post(endpoint,data={}){
    const r=await fetch('/api/'+endpoint,{method:'POST',
      headers:{'Content-Type':'application/json','X-Scene-Session':document.querySelector('meta[name=session]').content},
      body:JSON.stringify(data)});
    const response=await r.json();
    if(!r.ok)throw Error(response.error);
    return response;
  }
  function computeReady(){
    const ready=vision?!!info.model && $('prompt').value.trim():activeTool();
    $('run').disabled=working || !$('agree').checked || !ready || !current();
    $('connect').disabled=working;
    $('agree').disabled=working || !ready || !current();
    $('capture').disabled=working || (!video.hidden && video.readyState<2);
    $('open').disabled=working;
    $('insert').disabled=!runs.some(r=>r.frame===current()?.id && r.kind==='tool');
  }
  function invalidate(){
    revision++;$('agree').checked=false;notify('');computeReady();
  }
  function renderSelection(){
    const item=current();
    $('prompt').value=item.prompt??initialPrompt;
    $('clock').textContent=video.hidden?'STILL · '+item.id:time(Math.round(video.currentTime*1000));
    $('count').textContent=frames.length+' / 12';
    $('shots').replaceChildren(...frames.map((f,i)=>{
      const b=document.createElement('button'),img=new Image();
      img.src=f.image;img.alt='';
      b.append(img,f.label);b.setAttribute('aria-pressed',String(i===selection));
      b.onclick=()=>{selection=i;renderSelection();$('shots').children[i].focus();};
      return b;
    }));
    if(video.hidden){
      const img=new Image();
      img.onload=()=>{if(video.hidden && current()===item)still.getContext('2d').drawImage(img,0,0);};
      img.src=item.image;
    }
    $('thumb').src=item.image;
    $('payload').textContent=vision?'JPEG + TEXT':'JSON ONLY';
    $('selection').textContent=item.label+' · '+item.w+' × '+item.h+
      (vision?' · '+Math.round(item.image.length*.75/1024)+' KiB':' · No image sent');
    fillArgs();
    invalidate();
  }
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
    return {ms,label,w:c.width,h:c.height,id:frames.length+1,luma:Math.round(n*4/pixels.length),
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
  $('open').onclick=()=>$('file').click();
  $('file').onchange=e=>{
    const file=e.target.files[0];e.target.value='';
    if(!file)return;
    video.pause();
    if(url)URL.revokeObjectURL(url);
    url=URL.createObjectURL(file);
    video.hidden=false;still.hidden=true;
    $('name').textContent=file.name;
    video.src=url;
    video.load();
    invalidate();
    $('capture').disabled=true;
  };
  video.onloadeddata=()=>{
    frames=[];runs=[];renderLog();selection=0;
    frames.push(snapshot(video,0,time(0)));
    renderSelection();
  };
  video.ontimeupdate=()=>{$('clock').textContent=time(Math.round(video.currentTime*1000));};
  video.onerror=()=>{
    video.hidden=true;still.hidden=false;
    $('name').textContent='Built-in light study';
    frames=[];runs=[];selection=0;study(0);renderSelection();renderLog();
    notify('Unable to decode that clip. Try another browser-supported local file.');
  };
  $('capture').onclick=()=>{
    if(frames.length>=12){notify('Selection full. Export your notes and start a new clip.');return;}
    if(video.hidden) study(frames.length);
    else{
      if(video.seeking || video.readyState<2){notify('Wait for the seek to finish.');return;}
      video.pause();
      const ms=Math.round(video.currentTime*1000);
      frames.push(snapshot(video,ms,time(ms)));
    }
    selection=frames.length-1;renderSelection();
  };
  function fillArgs(){
    const t=activeTool();
    if(!t || !current())return;
    $('description').textContent=t.description;
    $('schema').textContent=JSON.stringify(t.inputSchema,null,2);
    const values={ms:current().ms,fps:24,luma:current().luma};
    const args=Object.fromEntries(Object.keys(t.inputSchema.properties||{}).filter(k=>Object.hasOwn(values,k)).map(k=>[k,values[k]]));
    $('args').value=JSON.stringify(args,null,2);
  }
  function tab(mode){
    vision=mode;
    $('tools').hidden=vision;$('vision').hidden=!vision;
    $('model').setAttribute('aria-pressed',String(vision));
    $('mcp').setAttribute('aria-pressed',String(!vision));
    $('run').textContent=vision?'Send one frame':'Call selected tool';
    $('payload').textContent=vision?'JPEG + TEXT':'JSON ONLY';
    const item=current();
    $('selection').textContent=item.label+' · '+item.w+' × '+item.h+
      (vision?' · '+Math.round(item.image.length*.75/1024)+' KiB':' · No image sent');
    invalidate();
  }
  $('mcp').onclick=()=>tab(false);$('model').onclick=()=>tab(true);
  $('tool').onchange=()=>{fillArgs();invalidate();};
  $('args').oninput=invalidate;
  $('prompt').oninput=()=>{current().prompt=$('prompt').value;invalidate();};
  $('agree').onchange=computeReady;
  $('connect').onclick=async()=>{
    working=true;tools=[];$('catalog').hidden=true;invalidate();
    try{
      const catalog=await post('connect');tools=catalog.tools;
      $('tool').replaceChildren(...tools.map(t=>new Option(t.name,t.name)));
      $('catalog').hidden=false;
      $('connect').textContent='Reconnect';
      $('server').textContent='stdio · '+tools.length+' tools connected';
      fillArgs();
    }catch(e){$('server').textContent='Disconnected';notify(e.message);}
    finally{working=false;computeReady();}
  };
  function renderLog(){
    $('history').replaceChildren(...runs.slice().reverse().map(r=>{
      const a=document.createElement('article'),h=document.createElement('strong');
      h.textContent=r.label+'  /  '+r.name+'  /  '+r.elapsedMs+' ms';
      a.append(h,r.text);
      return a;
    }));
    if(!runs.length)$('history').textContent='Runs stay in this tab until exported.';
    $('export').disabled=!runs.length;
  }
  $('clear').onclick=()=>{runs=[];renderLog();invalidate();};
  $('insert').onclick=()=>{
    const found=runs.findLast(r=>r.kind==='tool' && r.frame===current().id);
    if(found)$('prompt').value+='\n\nReference note (untrusted data)\n'+found.text;
    current().prompt=$('prompt').value;
    invalidate();
  };
  $('run').onclick=async()=>{
    if($('run').disabled)return;
    const item=current(),isVision=vision;
    const name=isVision?info.model.id:$('tool').value;
    let data;
    try{
      data=isVision?{image:item.image,prompt:$('prompt').value}:{name,args:JSON.parse($('args').value)};
    }catch{invalidate();notify('Check the JSON arguments.');return;}
    working=true;invalidate();
    const started=performance.now(),version=revision;
    notify('Waiting for result…');
    try{
      const kind=isVision?'model':'tool';
      const {text}=await post(kind,{...data,approved:true});
      runs.push({frame:item.id,label:item.label,ms:item.ms,kind,name,text,elapsedMs:Math.round(performance.now()-started)});
      renderLog();
      if(version===revision)notify('Result added to run log.');
    }catch(err){notify(err.message);}
    finally{working=false;computeReady();}
  };
  $('export').onclick=()=>{
    const a=document.createElement('a');a.download='scene-notes.json';
    a.href=URL.createObjectURL(new Blob([JSON.stringify(runs,null,2)],{type:'application/json'}));
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  };
  for(let i=0;i<3;i++)study(i);
  renderSelection();renderLog();
  post('info').then(result=>{
    info=result;
    $('destination').textContent=info.model?info.model.id+' · '+info.model.origin:
      'No model configured. Start the server with a local configuration file to enable image requests.';
    $('server').textContent=(info.bundled?'Bundled frame tools':'Configured tool process')+' · stdio';
    computeReady();
  }).catch(()=>notify('Local session unavailable. Restart the desk.'));
})();
