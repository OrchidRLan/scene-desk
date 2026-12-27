'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {check}=require('./net');
const video=require('./video');
const active=j=>['queued','running','cancel requested','submitting'].includes(j.state);
const binding=p=>JSON.stringify([p.name,p.kind,p.url.href,p.id,p.auth]);
class Jobs {
  constructor(file){
    this.file=file;
    this.all=new Map();
    if(file && fs.existsSync(file)){
      const entries=JSON.parse(fs.readFileSync(file,'utf8'));
      for(const row of entries){
        if(row.state==='submitting')row.state='unconfirmed';
        this.all.set(row.id,row);
      }
    }
  }
  save(){
    if(!this.file)return;
    fs.mkdirSync(path.dirname(this.file),{recursive:true,mode:0o700});
    // Never journal inputs, prompts, credentials or temporary media links.
    const data=Array.from(this.all.values(),({media,busy,...j})=>j);
    const tmp=this.file+'.'+process.pid+'.tmp';
    fs.writeFileSync(tmp,JSON.stringify(data),{mode:0o600});
    fs.renameSync(tmp,this.file);
  }
  view(j){
    return {id:j.id,created:j.created,name:j.name,state:j.state,remote:j.remote,reason:j.reason,comfy:j.comfy,
      canCancel:!!j.cancel && ['queued','running'].includes(j.state),
      canPoll:!!j.poll,media:j.media,busy:!!j.busy};
  }
  list(){return Array.from(this.all.values(),j=>this.view(j)).reverse();}
  async submit(p,body){
    const id=body.nonce;
    check(typeof id==='string' && /^[a-zA-Z0-9-]{12,80}$/.test(id),'Missing submission ID.');
    const old=this.all.get(id);
    if(old){
      check(old.binding===binding(p),'Submission already belongs to another profile.');
      return this.view(old);
    }
    check(this.all.size<300,'Remove old job receipts first.');
    // Validate before creating a receipt. Once the POST starts, an error is ambiguous.
    video.payload(p,body);
    const j={id,name:p.name,binding:binding(p),created:Date.now(),comfy:p.kind==='comfy',state:'submitting',busy:true};
    this.all.set(id,j);
    try{
      this.save();
      Object.assign(j,await video.submit(p,body));
    }catch(error){
      j.state='unconfirmed';
      throw error;
    }finally{j.busy=false;this.save();}
    return this.view(j);
  }
  async media(id,registry){
    const j=this.all.get(id);
    check(j && j.comfy && j.media,'Select a completed local render.');
    const p=registry.get(j.name,'video');
    check(j.binding===binding(p),'Restore the original workflow profile.');
    return require('./comfy').read(p,j.media);
  }
  async action(id,action,registry){
    const j=this.all.get(id);
    check(j && !j.busy,'Job not found or still busy.');
    if(action==='forget'){
      check(!active(j),'Only remove a finished or unconfirmed receipt.');
      this.all.delete(id);this.save();return {};
    }
    check(['poll','cancel'].includes(action),'Unknown job operation.');
    const p=registry.get(j.name,'video');
    check(j.binding===binding(p),'Restore the original video connection before checking this job.');
    j.busy=true;
    try{
      Object.assign(j,await video[action](p,j));
      this.save();
    }finally{j.busy=false;}
    return this.view(j);
  }
}
module.exports={Jobs};
