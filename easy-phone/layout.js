/* Portable screen layouts. Numbers, conversations and helper permissions belong to the phone profile. */
(function (root) {
  'use strict';
  const actions = {help:'Emergency',contacts:'Contacts',torch:'Torch',radio:'2GB radio',chat:'Chat',phone:'Phone',google:'Google',messages:'Text messages',hidden:'Hidden'};
  const icons = {auto:'Automatic',phone:'Handset',people:'People',help:'Cross',light:'Torch',radio:'Radio',chat:'Speech bubble',message:'Text message',google:'Magnifier',home:'House',heart:'Heart',star:'Star'};
  const themes = {familiar:'Familiar',contrast:'High contrast',calm:'Calm blue'};
  const sizes = {standard:'Standard',large:'Large',largest:'Extra large'};
  const widths = {compact:'Compact',regular:'Regular',wide:'Full row'};
  const slots = ['slot1','slot2','slot3','primary'];
  const symbols = {help:'help',contacts:'people',torch:'light',radio:'radio',chat:'chat',phone:'phone',google:'google',messages:'message',hidden:'star'};
  function tile(index,action,size='regular'){
    return {id:'tile'+index,action,label:'',icon:'auto',size};
  }
  function originalLayout() {
    const order=['help','call/slot1','call/slot2','call/slot3','contacts','torch','radio','call/primary','chat','phone','google'];
    return {version:1,title:'My phone',theme:'familiar',textSize:'standard',targetSize:'standard',
      tiles:order.map((action,i)=>tile(i+1,action,i===0?'wide':i>=7?'compact':'regular'))};
  }
  function preset(key='everyday') {
    const result=originalLayout();
    result.tiles.push(tile(12,'messages'));
    if(key==='bold'){
      result.theme='contrast';result.textSize='large';result.targetSize='large';
      result.tiles.forEach(t=>{if(t.size==='compact')t.size='regular';});
    }else if(key==='few'){
      result.theme='calm';result.textSize='large';result.targetSize='large';
      result.tiles=result.tiles.filter(t=>['help','call/primary','contacts','radio','chat'].includes(t.action));
      result.tiles.sort((a,b)=>['help','call/primary','contacts','radio','chat'].indexOf(a.action)-['help','call/primary','contacts','radio','chat'].indexOf(b.action));
      result.tiles.forEach(t=>{t.size='wide';});
    }
    return result;
  }
  const identifier=value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(value);
  const owns=(dictionary,key)=>typeof key==='string'&&Object.prototype.hasOwnProperty.call(dictionary,key);
  const shortText=value=>typeof value==='string'&&Array.from(value).length<=40;
  function read(v) {
    if(!v || v.version!==1 || !shortText(v.title)||!v.title.trim() || !owns(themes,v.theme)||!owns(sizes,v.textSize)||!owns(sizes,v.targetSize))
      throw Error('Check the screen title, theme and sizing in this layout file.');
    if(!Array.isArray(v.tiles)||v.tiles.length<1||v.tiles.length>20)throw Error('A screen needs between 1 and 20 boxes.');
    const ids=new Set();
    const tiles=v.tiles.map(t=>{
      if(!t||!identifier(t.id)||ids.has(t.id)||typeof t.action!=='string'||!(owns(actions,t.action)||(/^call\/[a-zA-Z0-9_-]{1,80}$/).test(t.action))||
        !shortText(t.label)||!owns(icons,t.icon)||!owns(widths,t.size))throw Error('This file contains an invalid or duplicate box. Your current layout is safe.');
      ids.add(t.id);
      return {id:t.id,action:t.action,label:t.label.trim(),icon:t.icon,size:t.size};
    });
    return {version:1,title:v.title.trim(),theme:v.theme,textSize:v.textSize,targetSize:v.targetSize,tiles};
  }
  function portable(v){
    const exported=read(v);
    exported.tiles=exported.tiles.map(t=>t.action.startsWith('call/')&&!slots.includes(t.action.slice(5))
      ?{...t,action:'contacts',label:'',icon:'auto'}:t);
    return {format:'easy-phone-layout',layout:exported};
  }
  // Apply new default buttons to the original installed layout only. Imported
  // designs and any layout saved in the current editor are explicit choices.
  function isOriginalInstalledLayout(layout){
    return JSON.stringify(layout)===JSON.stringify(originalLayout());
  }
  function withMessages(layout){
    if(layout.tiles.some(t=>t.action==='messages'))return layout;
    if(layout.tiles.length>=20)throw Error('Your screen has 20 boxes. Open Phone builder and choose Text messages as the function for a box.');
    const used=new Set(layout.tiles.map(t=>t.id));
    let i=layout.tiles.length+1;
    while(used.has('tile'+i))i++;
    return {...layout,tiles:[...layout.tiles,tile(i,'messages')]};
  }
  const linkLimit=4000;
  function shareURL(layout,base){
    const url=new URL(base);
    if(!['https:','http:'].includes(url.protocol))throw Error('Open the hosted phone builder to share a link, or export a layout template.');
    url.search='';url.hash='';
    const bytes=new TextEncoder().encode(JSON.stringify(portable(layout)));
    const encoded=btoa(Array.from(bytes,b=>String.fromCharCode(b)).join('')).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
    url.hash='layout='+encoded;
    if(url.href.length>linkLimit)throw Error('This layout is too long for a link. Use Export layout template to share the JSON file.');
    return url.href;
  }
  function linkedLayout(url){
    const error='This layout link is incomplete or invalid. Ask for a fresh link or a layout template.';
    if(url.length>linkLimit)throw Error(error);
    const token=new URL(url).hash.slice(8);
    if(!token||!/^[A-Za-z0-9_-]+$/.test(token)||token.length%4===1)throw Error(error);
    try{
      const raw=atob(token.replace(/-/g,'+').replace(/_/g,'/'));
      const bytes=Uint8Array.from(raw,char=>char.charCodeAt(0));
      const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
      if(data.format!=='easy-phone-layout')throw Error();
      return portable(data.layout).layout;
    }catch{throw Error(error);}
  }
  function caption(t,people){
    if(t.action.startsWith('call/')){
      const person=people.find(p=>p.id===t.action.slice(5));
      if(!person)return 'Choose a contact';
      return t.label||person.name;
    }
    if(t.action==='help')return t.label||'Emergency';
    return t.label||actions[t.action];
  }
  function symbol(t){return t.icon==='auto' ? symbols[t.action]||'phone' : t.icon;}
  function visible(layout){
    const list=layout.tiles.filter(t=>t.action!=='hidden');
    if(!list.some(t=>t.action==='help'))list.unshift(tile('fallback','help','wide'));
    return list;
  }
  const api={actions,icons,themes,sizes,widths,slots,tile,preset,read,portable,isOriginalInstalledLayout,withMessages,shareURL,linkedLayout,caption,symbol,visible};
  root.PhoneLayout=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof globalThis==='object'?globalThis:this);
