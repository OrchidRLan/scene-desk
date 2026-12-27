'use strict';
const DeskConnections=(()=>{
  const $=id=>document.getElementById(id);
  // Form presets describe wire formats. They do not silently activate endpoints.
  const presets={
    http:['MCP · Streamable HTTP','','bearer','Full /mcp endpoint. Use a server token if required.'],
    sse:['MCP · Legacy SSE','','bearer','Enter the server’s SSE endpoint.'],
    stdio:['MCP · Local stdio'],
    chat:['Chat Completions','https://api.openai.com/v1/chat/completions','bearer','Enter a full compatible endpoint, including a custom gateway or local server.'],
    responses:['Responses','https://api.openai.com/v1/responses','bearer','One non-streaming request with text or images. Storage is disabled in the request.'],
    messages:['Claude Messages','https://api.anthropic.com/v1/messages','x-api-key','Messages with JPEG inputs. Set max_tokens in parameters.'],
    gemini:['Gemini · generateContent','https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent','x-goog-api-key','Keep {model} in the URL. Supports images or one local audio or video clip.'],
    ollama:['Ollama · chat','http://127.0.0.1:11434/api/chat','none','Start Ollama on your machine and select an installed vision model.'],
    fal:['fal · Queue','https://queue.fal.run/','key','Append the model path to the endpoint. Choose a model-specific image field, e.g. start_image_url.'],
    replicate:['Replicate · Predictions','https://api.replicate.com/v1/predictions','bearer','Specify a model version or use /v1/models/owner/name/predictions and leave Version empty.'],
    wan:['Wan · DashScope','https://dashscope-intl.aliyuncs.com/api/v1/services/aigc/video-generation/video-synthesis','bearer','Use your regional workspace endpoint and a compatible model. Additional parameters go into parameters.'],
    comfy:['ComfyUI · API workflow','http://127.0.0.1:8188/prompt','none','Import a trusted API JSON export. Check the positive prompt and optional LoadImage node. Additional parameters use node IDs and field names.'],
    custom:['Video · JSON endpoint','','bearer','Map a JSON object, status paths and job endpoints. Leave poll empty only for synchronous URL results.']
  };
  const mapping={body:{model:'$model',prompt:'$prompt',image:'$image',options:'$params'},
    id:'id',state:'status',poll:'/jobs/{id}',output:'result.url'};
  const labels=k=>presets[k]?.[0]||k;
  const category=k=>['http','sse','stdio'].includes(k)?'mcp':
    ['fal','replicate','wan','custom','comfy'].includes(k)?'video':'model';
  const pretty=o=>JSON.stringify(o,null,2);
  const signal=(text,error=false)=>{$('flash').textContent=text;$('flash').classList.toggle('error',error);};
  function setup({post,all,changed,save}){
    let edit='';
    for(const [kind,[name]] of Object.entries(presets))$('kind').add(new Option(name,kind));
    function menu(){
      $('saved').replaceChildren(...all().map(p=>{
        const b=document.createElement('button'),s=document.createElement('small');
        s.textContent=labels(p.kind)+(p.local?' · launch':'');
        b.append(p.name,s);b.setAttribute('aria-current',String(edit===p.name));
        b.onclick=()=>populate(p.kind,p);
        return b;
      }));
    }
    function populate(k,p={}){
      const m=category(k),file=k==='stdio';
      edit=p.name&&!p.local?p.name:'';
      $('editTitle').textContent=edit?'Edit connection':p.local&&!file?'Copy launch profile':'Add connection';
      $('kind').value=k;$('alias').value=edit||(p.name&&!file?p.name+' copy':'');
      $('delete').hidden=!edit;
      $('stdioHelp').hidden=!file;
      $('remote').hidden=file;
      $('alias').closest('label').hidden=file;
      $('idLabel').hidden=m==='mcp'||k==='fal'||k==='comfy';
      $('idName').textContent=k==='replicate'?'Version · optional':'Model ID';
      $('modelId').value=p.id||'';
      $('modelNames').replaceChildren();
      $('auth').value=p.auth||presets[k][2]||'none';
      $('endpoint').value=p.url||presets[k][1]||'';
      $('secret').value='';
      $('secret').placeholder=edit&&p.credential==='set'?'Re-enter to replace':'Optional';
      $('optionsLabel').hidden=m==='mcp';
      $('defaults').value=pretty(p.params||{});
      $('imageLabel').hidden=m!=='video'||k==='comfy';
      $('imageField').value=p.imageField||({wan:'img_url',fal:'image_url',replicate:'image',custom:'image'}[k]||'');
      $('mappingLabel').hidden=k!=='custom';
      $('workflow').hidden=k!=='comfy';
      $('graphFile').value='';
      setGraph(k==='comfy'?p.mapping:null);
      $('mapping').value=pretty(p.mapping||mapping);
      $('discover').hidden=m!=='model';
      $('how').textContent=(presets[k][3]||'')+' '+(edit?'Saving replaces the previous key.':'Keys are cleared when the local service stops.');
      $('saveProfile').textContent=edit?'Replace connection':'Save connection';
      signal('');menu();
    }
    let graph=null;
    function setGraph(m){
      graph=m?.workflow||null;
      $('promptNode').replaceChildren(new Option('Select a literal text input',''));
      $('imageNode').replaceChildren(new Option('Use workflow defaults',''));
      if(!graph)return;
      for(const [id,node] of Object.entries(graph)){
        if(!node?.class_type||!node.inputs)throw Error('Export the workflow in API format.');
        const label='#'+id+' · '+(node._meta?.title||node.class_type);
        if(node.class_type==='LoadImage')$('imageNode').add(new Option(label,id));
        for(const [field,value] of Object.entries(node.inputs)){
          if(typeof value!=='string')continue;
          const option=new Option(label+' / '+field,JSON.stringify([id,field]));
          $('promptNode').add(option);
          if(id===String(m?.promptNode) && field===(m?.promptInput||'text'))option.selected=true;
        }
      }
      $('imageNode').value=m?.imageNode?String(m.imageNode):'';
    }
    $('graphFile').onchange=async e=>{
      const f=e.target.files[0];if(!f)return;
      try{
        if(f.size>1800000)throw Error('Use an API graph smaller than 1.8 MB.');
        setGraph({workflow:JSON.parse(await f.text())});
        signal('Check node choices. The entire workflow is sent on submission.');
      }catch(err){setGraph(null);signal('Select a valid API-format workflow under 1.8 MB.',true);}
    };
    function entry(){
      const k=$('kind').value;
      const e={kind:k,name:$('alias').value.trim(),url:$('endpoint').value.trim(),id:$('modelId').value.trim(),
        auth:$('auth').value,key:$('secret').value};
      if(k==='fal' && new URL(e.url).pathname==='/')throw Error('Append the model path.');
      if(category(k)!=='mcp')e.params=JSON.parse($('defaults').value);
      if(category(k)==='video')e.imageField=$('imageField').value.trim();
      if(k==='comfy'){
        if(!graph||!$('promptNode').value)throw Error('Load a workflow and choose its positive prompt input.');
        const [promptNode,promptInput]=JSON.parse($('promptNode').value);
        e.mapping={workflow:graph,promptNode,promptInput,imageNode:$('imageNode').value};
      }
      if(k==='custom')e.mapping=JSON.parse($('mapping').value);
      return e;
    }
    function open(k){
      populate(k||'http');
      $('connections').showModal();
    }
    $('manage').onclick=()=>open();
    $('new').onclick=()=>populate('http');
    $('close').onclick=()=>$('connections').close();
    $('connections').onclose=()=>{$('secret').value='';};
    $('kind').onchange=()=>populate($('kind').value);
    $('endpoint').onchange=()=>{if($('secret').value){$('secret').value='';signal('Endpoint changed. Re-enter the credential.',true);}};
    $('discover').onclick=async()=>{
      try{
        $('discover').disabled=true;
        const e=entry();e.name=e.name||'Discover';
        const {ids}=await post('discover',{entry:e});
        $('modelNames').replaceChildren(...ids.map(id=>new Option(id,id)));
        $('modelId').value='';$('modelId').focus();
        signal(ids.length+' model IDs found. Pick an ID with the input support you need.');
      }catch(err){signal(err.message,true);}
      finally{$('discover').disabled=false;}
    };
    $('profileForm').onsubmit=async event=>{
      event.preventDefault();
      try{
        const e=entry();
        if(e.kind==='stdio')return;
        if(e.auth!=='none'&&!e.key && !confirm('No key provided. Save this connection without a key?'))return;
        const result=await post('profiles',{entry:e,replace:edit});
        changed(result.profiles,e.name);
        $('connections').close();
      }catch(err){signal(err instanceof SyntaxError?'Check the JSON fields.':err.message,true);}
    };
    $('delete').onclick=async()=>{
      if(!edit || !confirm('Remove this session connection? Jobs need the original profile to resume.'))return;
      try{
        changed((await post('profiles',{remove:edit})).profiles);
        populate('http');
      }catch(err){signal(err.message,true);}
    };
    $('saveConfig').onclick=()=>{
      const profiles=all().filter(p=>!p.local).map(({name,kind,url,id,auth,params,mapping,imageField})=>
        ({name,kind,url,id,auth,params,mapping,imageField}));
      if(profiles.some(p=>p.kind==='comfy') && !confirm('The export includes complete workflow graphs and their embedded fields. Only share reviewed files.'))return;
      if(!profiles.length)return signal('No session connections to export.',true);
      save('connections.json',{profiles});
    };
    $('loadConfig').onclick=()=>$('configFile').click();
    $('configFile').onchange=async ev=>{
      const file=ev.target.files[0];ev.target.value='';
      if(!file)return;
      let n=0;
      try{
        if(file.size>8000000)throw Error('Configuration too large.');
        const {profiles}=JSON.parse(await file.text());
        if(!Array.isArray(profiles)||profiles.some(p=>!p || p.key || p.keyEnv || p.command || p.kind==='stdio'))
          throw Error('Only import session profiles without secrets or commands.');
        for(const p of profiles){
          const {profiles:updated}=await post('profiles',{entry:p});changed(updated,p.name);n++;
        }
        menu();signal(n+' profiles imported. Open each to add any required key.');
      }catch(e){menu();signal(n+' imported. '+(e instanceof SyntaxError?'Invalid JSON.':e.message),true);}
    };
    return open;
  }
  return {setup,labels};
})();
