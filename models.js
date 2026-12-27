'use strict';
const {check,inputs,json}=require('./net');
const types=['chat','responses','messages','gemini','ollama'];
const textParts=parts=>parts?.filter(p=>typeof p.text==='string' && !p.thought).map(p=>p.text).join('\n');
function inline(data){
  return {inlineData:{mimeType:data.slice(5,data.indexOf(';')),data:data.split(',')[1]}};
}
async function analyze(p,body){
  const {prompt,images,params}=inputs(body);
  const {clip}=body;
  check(!clip || (p.kind==='gemini' && !images.length && typeof clip==='string' &&
    clip.length<=16*1024**2+100 && /^data:(?:video\/(?:mp4|webm|quicktime)|audio\/(?:wav|mpeg|mp4|ogg|webm));base64,[A-Za-z0-9+/]+={0,2}$/.test(clip)),
    'Select a supported clip up to 12 MiB with Gemini.');
  const model=p.id, send=(data,extra)=>json(p,p.url,'POST',data,extra);
  let result,text;
  if(p.kind==='chat'){
    const content=[{type:'text',text:prompt},...images.map(url=>({type:'image_url',image_url:{url}}))];
    result=await send({...params,model,stream:false,messages:[{role:'user',content}]});
    const choice=result.choices?.[0];
    if(!choice?.finish_reason || choice.finish_reason==='stop') text=choice?.message?.content;
  }else if(p.kind==='responses'){
    const content=[{type:'input_text',text:prompt},...images.map(image_url=>({type:'input_image',image_url}))];
    result=await send({...params,model,stream:false,store:false,input:[{role:'user',content}]});
    if(!result.status || result.status==='completed')
      text=result.output_text || textParts(result.output?.flatMap(x=>x.type==='message'?x.content||[]:[]));
  }else if(p.kind==='messages'){
    const content=[...images.map(url=>({type:'image',source:{type:'base64',media_type:'image/jpeg',
      data:url.split(',')[1]}})),{type:'text',text:prompt}];
    result=await send({max_tokens:1024,...params,model,stream:false,messages:[{role:'user',content}]},
      {'anthropic-version':'2023-06-01'});
    if(!result.stop_reason || ['end_turn','stop_sequence'].includes(result.stop_reason))text=textParts(result.content);
  }else if(p.kind==='gemini'){
    const parts=[...(clip?[clip]:images).map(inline),{text:prompt}];
    result=await send({...params,contents:[{role:'user',parts}]});
    const candidate=result.candidates?.[0];
    if(!candidate?.finishReason || candidate.finishReason==='STOP')text=textParts(candidate?.content?.parts);
  }else if(p.kind==='ollama'){
    result=await send({...params,model,stream:false,messages:[{role:'user',content:prompt,
      images:images.map(x=>x.split(',')[1])}]});
    if(result.done && result.done_reason!=='length')text=result.message?.content;
  }else check(false,'Select a multimodal profile.');
  check(!result.error && typeof text==='string' && text.trim() && text.length<=64000,
    'No complete text response. Check output format and limits.');
  return text;
}
module.exports={types,analyze};
