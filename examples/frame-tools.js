'use strict';
// Local, read-only MCP server for translating milliseconds into editing notes.
const rl=require('node:readline').createInterface({input:process.stdin});
const tools=[
  {name:'frame_mark',description:'Format a timestamp and calculate its frame at a constant frame rate.',
   inputSchema:{type:'object',properties:{ms:{type:'integer',minimum:0},fps:{type:'number',exclusiveMinimum:0}},required:['ms','fps']}},
  {name:'luma_note',description:'Classify a sampled brightness value for a manual shot review.',
   inputSchema:{type:'object',properties:{luma:{type:'number',minimum:0,maximum:255}},required:['luma']}}
];
let initialized=false;
rl.on('line',line=>{
  const {id,method,params}=JSON.parse(line);
  const reply=msg=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',id,...msg})+'\n');
  if(method==='initialize') return reply({result:{protocolVersion:'2025-11-25',capabilities:{tools:{}},
    serverInfo:{name:'frame-notes',version:'1.0'}}});
  if(method==='notifications/initialized'){initialized=true;return;}
  if(id===undefined)return;
  if(initialized && method==='tools/list')return reply({result:{tools}});
  if(initialized && method==='tools/call'){
    const {ms,fps,luma}=params.arguments;
    let text;
    if(params.name==='frame_mark' && Number.isSafeInteger(ms)&&ms>=0&&ms<=86400000 &&
       Number.isFinite(fps)&&fps>0&&fps<=240)
      text=`${ms} ms · frame ${Math.floor(ms*fps/1000)} at ${fps} fps (zero-based estimate)`;
    if(params.name==='luma_note' && Number.isFinite(luma)&&luma>=0&&luma<=255)
      text=`Mean luma ${luma.toFixed(1)} / 255 · ${luma<65?'Low':luma>190?'High':'Mid'} key`;
    return reply({result:{isError:!text,content:[{type:'text',text:text||'Check arguments'}]}});
  }
  reply({error:{code:-32601,message:'Unsupported request'}});
});
