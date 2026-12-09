(() => {
  'use strict';
  const $ = q => document.querySelector(q);
  const main = $('#content'), header = $('#top'), status = $('#status');
  const DB = 'easy-phone.contacts.v1', slots = ['slot1','slot2','slot3','primary'];
  const blank = () => ['Favourite 1','Favourite 2','Favourite 3','Family'].map((name,i) => ({id:slots[i],name,number:'',notify:false}));
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const glyph = {
    heart:'<path d="M20.8 4.8a5.5 5.5 0 0 0-7.8 0L12 5.9l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.4a5.5 5.5 0 0 0 0-7.8z"/>',
    star:'<path d="m12 2 3.1 6.5 7.1 1-5.1 5 1.2 7.1-6.3-3.3-6.3 3.3 1.2-7.1-5.1-5 7.1-1z"/>',
    phone:'<path d="m8 3 3 5-2 2c1.4 2.7 2.9 4.1 5.7 5.6l1.8-2 4.5 2.8c.8.5.8 1.2.5 2.2l-.6 1.9c-.2.7-.9 1.1-1.8 1C11.4 21.1 3 12.8 2.8 5.1c0-.9.3-1.4 1.1-1.7l2.1-.8c1-.4 1.6-.2 2 .4z"/>',
    people:'<circle cx="9" cy="8" r="3"/><path d="M2 20v-2a7 7 0 0 1 14 0v2M16 5a3 3 0 0 1 0 6m2 3c2.5.5 4 2.3 4 5"/>',
    help:'<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/>',
    light:'<path d="M6 3h12v4l-3 5v8a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1v-8L6 7zM6 7h12m-6 7v2"/>',
    radio:'<rect x="2" y="7" width="20" height="14" rx="3"/><path d="m4 7 14-5M6 11h5m-5 4h5"/><circle cx="16" cy="15" r="2.6"/>',
    chat:'<path d="M21 12a8 8 0 0 1-8 8H9l-6 2 1-6a9 9 0 1 1 17-4Z"/><path d="M7.5 11.5h.1m4.4 0h.1m4.4 0h.1" stroke-width="2.8"/>',
    google:'<circle cx="10.8" cy="10.8" r="7.4"/><path d="m16 16 5 5"/>',
    next:'<path d="m9 5 7 7-7 7"/>',back:'<path d="m15 5-7 7 7 7"/>',
    settings:'<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2.4" fill="currentColor"/><circle cx="15" cy="17" r="2.4" fill="currentColor"/>',
    volume:'<path d="m11 4-5 5H2v6h4l5 5zM15 8c2 2 2 6 0 8m3-11c4.6 3.5 4.6 10.5 0 14"/>',
    home:'<path d="m3 10 9-7 9 7M5 9v12h14V9m-9 12v-7h4v7"/>',
    message:'<path d="M3 4h18v14H8l-5 3zM6 8h12m-12 4h9"/>',
    external:'<path d="M14 3h7v7m0-7L10 14M9 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>'
  };
  const icon = name => '<svg viewBox="0 0 24 24" aria-hidden="true">'+glyph[name]+'</svg>';
  let allowSuggestions=true;
  try{allowSuggestions=localStorage.getItem('easy-phone.chat-family.v1')!=='off';}catch{}
  const family = () => people.find(p=>p.id==='primary') || blank()[3];
  const person = id => people.find(p=>p.id===id);
  const cleanNumber = s => String(s ?? '').trim().replace(/[\s().-]/g,'');
  const isDialable = v => /^\+?\d{3,15}$/.test(v);
  const validContactNumber = v => isDialable(v) && !['000','112','106','911','999'].includes(v.replace(/^\+/,''));
  function decodeProfile(v) {
    if (!v || ![1,2].includes(v.version) || !Array.isArray(v.people) || v.people.length<4 || v.people.length>15) throw Error('Choose a My Phone backup with 4 to 15 people.');
    const namedSlots = v.people.some(p=>p && slots.includes(p.id));
    const ids = new Set();
    const parsed = v.people.map((p,i)=>{
      if (!p || typeof p.name !== 'string' || !p.name.trim() || p.name.trim().length>60 || typeof p.number!=='string' || typeof p.notify!=='boolean') throw Error('One contact is incomplete.');
      const id = !namedSlots && i<4 ? slots[i] : p.id;
      if(typeof id!=='string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(id) || ids.has(id)) throw Error('Check the contact IDs in this backup.');
      ids.add(id);
      const number=cleanNumber(p.number);
      if((number && !validContactNumber(number)) || (p.notify && !number)) throw Error('Check the numbers for contacts and alert recipients.');
      return {id,name:p.name.trim(),number,notify:p.notify};
    });
    if(!slots.every(id=>ids.has(id))) throw Error('The backup must include all four main buttons.');
    return [...slots.map(id=>parsed.find(p=>p.id===id)),...parsed.filter(p=>!slots.includes(p.id))];
  }
  let people=blank(), storageWarning='', route='', bot=null, conversation=null, lastUser='', lastAnswer='', noteDraft='', pendingProfile=null;
  const helperDrafts = new Map();
  let layout=PhoneLayout.preset();
  try {
    const existing=localStorage.getItem(DB);
    if(existing){
      const file=JSON.parse(existing);people=decodeProfile(file);
      if(file.version===2){
        layout=PhoneLayout.read(file.layout);
        if(file.defaultLayoutRevision==null && PhoneLayout.isOriginalInstalledLayout(layout)){
          layout=PhoneLayout.withMessages(layout);
          try{save(people,layout);}catch(err){storageWarning=err.message;}
        }
      }
    }
  }catch{storageWarning='There was a problem reading this phone setup. Open Phone setup to restore your backup.';}
  function save(next,nextLayout=layout){
    try{localStorage.setItem(DB,JSON.stringify({version:2,defaultLayoutRevision:2,people:next,layout:nextLayout}));}
    catch{throw Error('This browser could not save the changes. Try Safari outside Private Browsing.');}
    people=next;layout=nextLayout;
  }
  function download(data,name){
    const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob);
    const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
  }
  if(location.hash.startsWith('#family=')){
    const names = new URLSearchParams(location.hash.slice(1)).get('family')?.split('|').map(s=>s.trim()) || [];
    if(names.length===4 && names.every(s=>s && s.length<=45) && people.every((p,i)=>p.name===blank()[i]?.name && !p.number)){
      const fresh=blank().map((p,i)=>({...p,name:names[i]}));try{save(fresh);}catch(e){people=fresh;storageWarning=e.message;}
    }
    history.replaceState(null,'',location.pathname+location.search+'#home');
  }
  const signals = {notice:'',error:''};
  const say = t => {status.textContent=t;};
  function button(text,act,style='quiet',extra=''){return '<button type="button" class="'+style+'" data-do="'+escape(act)+'" '+extra+'>'+text+'</button>';}
  function link(text,href,cls='action'){return '<a class="'+cls+'" href="'+escape(href)+'">'+text+'</a>';}
  function backToHome(){return button(icon('home')+' My phone','home','quiet');}
  const nav = (r,replace=false) => {
    if(r===route && !replace) return;
    const url=location.pathname+location.search+'#'+r;
    if(replace) history.replaceState(history.state,'',url);
    else history.pushState({easyPhone:true},'',url);
    render(true);
  };
  const back = () => {if(history.state?.easyPhone)history.back();else nav('home',true);};
  const initial = name => [...name][0]?.toLocaleUpperCase() || '•';
  const portrait = (p,i)=>'<span aria-hidden="true" class="portrait t'+i+'">'+escape(initial(p.name))+'</span>';
  const utility = (name,css='') => '<span class="utility-icon '+css+'">'+icon(name)+'</span>';
  function homeTiles(screen,preview=false){
    return '<div class="phone-grid">'+PhoneLayout.visible(screen).map(t=>{
      const caller=t.action.startsWith('call/'),p=caller?person(t.action.slice(5)):null;
      const isHelp=t.action==='help',name=PhoneLayout.caption(t,people);
      const iconName=t.icon==='auto'&&caller&&!p?'people':PhoneLayout.symbol(t);
      const visual=t.icon==='auto'&&caller&&p&&t.size!=='compact'?portrait(p,slots.indexOf(p.id)+1):utility(iconName,iconName==='message'?'text-message':iconName);
      const action=caller&&!p?'contacts':t.action;
      const meta=isHelp?'<small>'+(t.size==='wide'?'Call 000 or tell someone':'Call 000')+'</small>':'';
      const css='home-tile tile sz-'+t.size+(isHelp?' emergency-tile':'')+(t.action==='chat'?' chat-tile':'')+(t.action==='torch'?' torch-tile':'')+(t.action==='radio'?' radio-tile':'');
      const content=visual+'<span class="tile-text"><b>'+escape(name)+'</b>'+meta+'</span>';
      if(preview)return '<div class="'+css+'">'+content+'</div>';
      if(action==='messages')return '<a class="'+css+'" data-tile="'+escape(t.id)+'" href="sms:">'+content+'</a>';
      return button(content,action,css,'data-tile="'+escape(t.id)+'"');
    }).join('')+'</div>';
  }
  function home(){
    header.innerHTML='<div class="bar"><span class="mark">'+icon('phone')+'</span><h1>'+escape(layout.title)+'</h1></div>'+button(icon('settings')+' Phone setup','setup','settings');
    return homeTiles(layout);
  }
  function page(title,body){return '<h1 class="page-title">'+escape(title)+'</h1><div class="stack">'+body+'</div>';}
  const hasMessages=()=>layout.tiles.some(t=>t.action==='messages');
  function addMessages(){
    if(hasMessages())return page('Text messages is on your phone',backToHome());
    if(layout.tiles.length>=20)return page('Your screen has 20 boxes','<p class="panel">Choose a box in Phone builder and change its function to Text messages.</p>'+button('Open Phone builder','builder','action')+backToHome());
    return page('Add Text messages?','<p class="panel">Add a button at the end of your screen. It opens the phone’s messaging app.</p>'+button(icon('message')+' Add Text messages','save-messages','action')+backToHome());
  }
  function setup(){
    const list=people.map(p=>button('<span><b>'+escape(p.name)+'</b><br><span class="hint">'+escape(p.number||'Add a number')+(p.notify?' · Helper':'')+'</span></span>'+icon('next'),'edit/'+p.id,'person')).join('');
    return page('Phone setup',button(icon('settings')+' Phone builder','builder','action')+(hasMessages()?'':button(icon('message')+' Add Text messages','add-messages','quiet'))+'<div class="panel"><h2>People on this phone</h2><p>Choose a name to enter their number. Assign people to home buttons in Phone builder.</p></div><div class="stack">'+list+'</div>'
      +(people.length<15?button('Add a person','new','action'):'<p>All 15 places are in use.</p>')
      +'<section class="panel stack"><h2>Keep a backup</h2><p>This private file includes your contacts, numbers, helper choices and home layout. Keep it somewhere safe before a reset.</p>'
      +button('Save private phone backup','export','quiet')+'<label class="filelabel">Choose a backup to restore<input id="import" type="file" accept="application/json,.json" aria-label="Choose contacts backup"></label></section>'
      +'<section class="panel stack"><h2>Chat companion</h2><label class="check"><input id="suggestions" type="checkbox" '+(allowSuggestions?'checked':'')+'>Occasionally suggest sharing a story with '+escape(family().name)+'</label><p class="hint">A suggestion never sends a message. Conversations end when the page closes.</p></section>'+'<section class="panel"><h2>Use as a Home Screen app</h2><p>In Safari, open Share, then Add to Home Screen. Keep Open as Web App on. Set up the numbers from the new icon.</p><p>'+escape(offlineMessage())+'</p></section>'+backToHome());
  }
  function edit(id){
    const p=id==='new'? {id:'new',name:'',number:'',notify:false}:person(id);if(!p)return missing();
    return page(id==='new'?'Add a person':'Edit contact','<form class="panel stack" id="contact"><label class="field">Button name<input id="name" maxlength="60" required autocomplete="off" value="'+escape(p.name)+'"></label><label class="field">Phone number<input type="tel" id="number" autocomplete="off" maxlength="40" value="'+escape(p.number)+'"></label><label class="check"><input id="notify" type="checkbox" '+(p.notify?'checked':'')+'>Include in “Tell someone”</label><span class="hint">Choose this for people who have agreed to receive a help text. Check with a care service that the number accepts texts.</span><p id="edit-error" class="alert" role="alert"></p><button class="action" type="submit">Save contact</button></form>'
      +(id!=='new'&&!slots.includes(id)?button('Remove this contact','remove/'+id,'quiet'):'')+button('Back to setup','setup','quiet'));
  }
  function missing(){return page('Page not found',backToHome());}
  function call(id){
    const p=person(id);if(!p)return missing();
    return page('Call '+p.name,p.number?'<section class="panel"><h2>'+escape(p.name)+'</h2><p>'+escape(p.number)+'</p></section>'+link(icon('phone')+' Call '+escape(p.name),'tel:'+p.number)+backToHome()
      :'<section class="panel"><h2>Add a number first</h2><p>Save the number for '+escape(p.name)+' on this phone to make this button work.</p></section>'+button('Set up '+escape(p.name),'edit/'+p.id,'action')+backToHome());
  }
  function contacts(){
    return page('Contacts',people.map((p,i)=>button(portrait(p,i%4)+'<b>'+escape(p.name)+'</b>'+icon('next'),'call/'+p.id,'person')).join('')+backToHome());
  }
  function help(){
    return page('Emergency','<section class="panel stack"><h2>Police, fire or ambulance</h2><p>For immediate danger in Australia, call Triple Zero.</p>'+link(icon('phone')+' Call 000','tel:000','action danger')+'<p class="hint">If the call doesn’t open, dial 000 on the iPhone Emergency keypad.</p></section>'
      +'<section class="panel stack"><h2>Tell someone</h2><p>Choose a helper and review a text. A call to 000 does not send a message to your contacts.</p>'+button(icon('message')+' Choose a helper','helpers','quiet')+'</section>'+backToHome());
  }
  function helpers(){
    const choice=people.filter(p=>p.notify && p.number).map(p=>button(icon('message')+' '+escape(p.name),'message/'+p.id,'person')).join('');
    return page('Choose a helper',(choice?'<p>Choose who to text. Send to each person separately.</p>'+choice:'<div class="panel"><h2>No helpers set up yet</h2><p>Open a contact in Phone setup, add a number and tick “Include in Tell someone”.</p></div>')+button('Phone setup','setup','quiet')+backToHome());
  }
  function composeURL(number,body){
    const appleTouch=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel' && navigator.maxTouchPoints>1);
    return 'sms:'+number+(appleTouch?'&body=':'?body=')+encodeURIComponent(body);
  }
  function draft(id,asNote){
    const p=person(id);if(!p||(!asNote&&!p.notify))return missing();
    const value=asNote?noteDraft:helperDrafts.get(id)??'I need some help. Please call me when you see this.';
    return page('Text '+p.name,'<section class="panel stack"><label class="field">Your message<textarea id="draft" maxlength="3000" class="draft">'+escape(value)+'</textarea></label><p>Review your words here, then open Messages. Tap Send there when you’re ready.</p>'+(p.number?'<a class="action" id="open-sms" data-number="'+escape(p.number)+'" href="'+escape(composeURL(p.number,value))+'">'+icon('message')+' Open Messages for '+escape(p.name)+'</a>':button('Set up '+escape(p.name)+'’s number','edit/'+p.id,'action'))+'<p class="hint">If Messages opens with an empty text box, come back, copy the message, then paste it in Messages.</p>'+button('Copy message','copy','quiet')+'</section>'+backToHome());
  }
  function phone(){
    return page('Phone','<form class="panel stack" id="dial"><label class="field">Number to call<input id="dial-number" type="tel" inputmode="tel" autocomplete="off" required></label><p id="dial-error" class="alert" role="alert"></p><button type="submit" class="action">Review number</button></form>'+button('Call a contact','contacts','quiet')+backToHome());
  }
  function dial(v){return isDialable(v)?page('Call this number?','<p class="panel">'+escape(v)+'</p>'+link(icon('phone')+' Call '+escape(v),'tel:'+v)+button('Change number','phone','quiet')):missing();}
  let lamp=null, lampRequest=0, lampPending=false, lampUnavailable=false;
  function releaseTorch(){
    lampRequest++;lampPending=false;
    if(lamp){lamp.getTracks().forEach(t=>t.stop());lamp=null;}
  }
  const canTryTorch=()=>!lampUnavailable && navigator.mediaDevices?.getSupportedConstraints?.().torch===true;
  async function switchTorch(){
    if(lamp){releaseTorch();render(false);say('Torch off.');return;}
    if(lampPending || !canTryTorch())return;
    let result='';lampPending=true;const token=++lampRequest;let stream;
    render(false);
    try {
      stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
      const track=stream.getVideoTracks()[0], capability=track?.getCapabilities?.().torch;
      if(token!==lampRequest || route!=='torch')return;
      if(capability!==true && !(Array.isArray(capability)&&capability.includes(true))){lampUnavailable=true;throw Error('unsupported');}
      await track.applyConstraints({advanced:[{torch:true}]});
      if(token!==lampRequest || route!=='torch')return;
      lamp=stream;stream=null;
      track.onended=()=>{if(lamp){releaseTorch();if(route==='torch'){render(false);say('Torch stopped.');}}};
      result='Torch on. Leave this screen to switch it off.';
    }catch(error){
      if(token===lampRequest && route==='torch')result='Use the iPhone torch in Control Centre.';
    }finally{
      if(stream)stream.getTracks().forEach(t=>t.stop());
      if(token===lampRequest){lampPending=false;if(route==='torch'){render(false);say(result);}}
    }
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden && (lamp||lampPending)){releaseTorch();if(route==='torch')render(false);}});
  window.addEventListener('pagehide',releaseTorch);
  function torch(){
    const control=canTryTorch()?'<section class="panel stack"><h2>Phone torch</h2><p>This uses the rear camera light. Your phone may ask for camera access. No video is recorded.</p>'+button(icon('light')+' '+(lamp?'Switch torch off':lampPending?'Opening torch…':'Switch torch on'),'switch-torch','action',lampPending?'disabled':'')+'</section>':'';
    return page('Torch',control+'<section class="panel stack"><h2>Use the iPhone torch</h2><ol class="detail-list"><li>Swipe down from the <strong>top-right corner</strong> to open Control Centre. On an iPhone with a Home button, swipe up from the bottom.</li><li>Tap the <strong>torch symbol</strong>. Tap it again to switch it off.</li></ol><p class="hint">If you cannot see it, a helper can add Torch to Control Centre. The built-in torch also works from a configured Lock Screen torch button.</p></section>'+backToHome());
  }
  function radio(){return page('2GB radio','<section class="panel stack"><h2>Sydney · 873 AM</h2><p>Open the station’s live player and tap Listen. You’ll need an internet connection.</p>'+link(icon('radio')+' Open 2GB live','https://www.2gb.com/listen-live/')+'</section>'+backToHome());}
  function google(){return page('Google','<form id="search" class="panel stack"><label class="field">What would you like to look up?<input type="search" id="search-term" required maxlength="400" enterkeyhint="search"></label><button type="submit" class="action">Search Google</button><p class="hint">Your search opens on Google and needs internet.</p></form>'+backToHome());}
  function startChat(){
    bot=window.MaCompanion.create({person:family().name,familyNames:people.map(p=>p.name)});
    lastUser='';conversation={text:'I’m a chat program on this phone. '+MaCompanion.greeting,options:MaCompanion.starters};lastAnswer=conversation.text;
  }
  function chat(){
    if(!bot)startChat();
    const c=conversation;
    const options=(c.options||[]).map(t=>button(escape(t),'reply','chip','data-value="'+escape(t)+'"')).join('');
    return page('A little chat', (lastUser?'<div class="userline"><span class="speaker">You</span>'+escape(lastUser)+'</div>':'')+'<div class="message"><span class="speaker">Your chat companion</span><div id="answer" tabindex="-1">'+escape(c.text)+'</div></div>'
      +(c.help?button(icon('help')+' Open Emergency','help','action danger'):'')
      +(c.review&&c.note?button('Review a message for '+escape(family().name),'review-note','action'):'')
      +'<div class="choices" aria-label="Things to say">'+options+'</div><form class="panel stack" id="chat-form"><label class="field">Your reply<textarea id="chat-input" maxlength="600" rows="2" placeholder="Type, or use the keyboard microphone"></textarea></label><button class="action" type="submit">Say it</button></form>'
      +(window.speechSynthesis?button(icon('volume')+' Read reply aloud','speak','quiet'):'')+button('Finish chat','finish','quiet'));
  }
  function answer(t){
    t=t.trim().slice(0,600);if(!t){say('Type a few words or tap one of the replies.');return;}
    if(t.toLowerCase()==='open help'){nav('help');return;}
    if(window.speechSynthesis)window.speechSynthesis.cancel();
    lastUser=t;conversation=bot.respond(t,{allowSuggestions});lastAnswer=conversation.text;
    render(false);$('#answer')?.focus({preventScroll:true});window.scrollTo(0,0);
  }
  let offlineReady=false;
  const offlineMessage=()=>offlineReady?'The phone screen and chat are ready offline on this device.':'Open online once and leave the page open while the offline copy is saved.';
  function render(move){
    if(location.hash.startsWith('#layout=')){
      let destination='builder-preview';
      try{editor.receive(location.href);}
      catch(err){editor.forget();destination='builder';signals.error=err.message;signals.notice=err.message;}
      history.replaceState(null,'',location.pathname+location.search+'#'+destination);
    }
    const r=location.hash.replace(/^#/,'')||'home', prior=route;route=r;
    if(prior==='torch' && r!=='torch')releaseTorch();
    if(prior==='chat' && r!=='chat' && window.speechSynthesis)window.speechSynthesis.cancel();
    const [screen,id='']=r.split('/');
    if(r!=='builder'&&r!=='builder-preview'&&(prior==='builder'||prior==='builder-preview'))editor.forget();
    editor.applyViewSettings(layout);
    if(r==='home') main.innerHTML=home();
    else{
      header.innerHTML=button(icon('back')+' Back','back','back')+button(icon('home')+' My phone','home','settings');
      const screens={setup,contacts,help,helpers,phone,radio,torch,google,chat,'add-messages':addMessages,builder:()=>editor.errorBox(signals.error)+editor.screen(),'builder-preview':()=>editor.errorBox()+editor.preview()};
      const body=screen==='call'?call(id):screen==='edit'?edit(id):screen==='new'?edit('new'):screen==='message'?draft(id,false):screen==='note'?draft('primary',true):screen==='dial'?dial(id)
        :screen==='restore'&&pendingProfile?page('Restore this phone setup?','<div class="panel"><h2>'+pendingProfile.people.length+' people</h2><p>'+(pendingProfile.withLayout?'This replaces your current contacts and layout.':'This older backup replaces contacts and keeps your current layout.')+'</p></div>'+button('Restore backup','commit-restore','action')+button('Keep current phone setup','setup','quiet'))
        :screen==='remove'&&person(id)&&!slots.includes(id)?page('Remove '+person(id).name+'?',button('Remove contact','delete/'+id,'action')+button('Keep contact','setup','quiet')):screens[screen]?screens[screen]():missing();
      main.innerHTML=body;
    }
    if(r==='home' && storageWarning){const er=document.createElement('p');er.className='alert';er.textContent=storageWarning;main.append(er);}
    document.title=(document.querySelector('h1')?.textContent||'My phone')+' · My Phone';
    say(signals.notice||'');signals.notice='';signals.error='';
    if(move){main.focus({preventScroll:true});window.scrollTo(0,0);}
  }
  document.addEventListener('click',async e=>{
    const btn=e.target.closest('button[data-do]');if(!btn)return;
    const act=btn.dataset.do;
    if(act==='switch-torch'){await switchTorch();return;}
    if(act==='back'){back();return;}
    if(act==='reply'){answer(btn.dataset.value||'');return;}
    if(act==='finish'){bot=null;conversation=null;noteDraft='';nav('home');return;}
    if(act==='review-note'){noteDraft=conversation?.note||'';nav('note');return;}
    if(act==='speak'){
      if(!window.speechSynthesis)return; speechSynthesis.cancel(); const utt=new SpeechSynthesisUtterance(lastAnswer);utt.lang='en-AU';utt.rate=.93;speechSynthesis.speak(utt);return;
    }
    if(act==='copy'){
      const el=$('#draft');if(!el.value.trim()){say('Write the message first.');el.focus();return;}
      try{if(!navigator.clipboard?.writeText)throw Error();await navigator.clipboard.writeText(el.value);say('Copied. Open Messages, then paste.');}
      catch{el.focus();el.select();let copied=false;try{copied=document.execCommand('copy');}catch{}say(copied?'Copied. Open Messages, then paste.':'Your words are selected. Tap Copy, then open Messages.');}return;
    }
    if(act==='save-messages'){
      try{save(people,PhoneLayout.withMessages(layout));nav('home',true);}
      catch(err){say(err.message);}return;
    }
    if(act==='export'){download({version:2,defaultLayoutRevision:2,people,layout},'My-Phone-Private-Backup.json');return;}
    if(act==='commit-restore'){
      if(!pendingProfile)return;
      try{save(pendingProfile.people,pendingProfile.layout);editor.forget();pendingProfile=null;bot=null;helperDrafts.clear();noteDraft='';signals.notice='Phone setup restored.';nav('setup',true);}catch(err){say(err.message);}return;
    }
    if(act.startsWith('delete/')){
      const id=act.split('/')[1];if(slots.includes(id)||!person(id))return;
      try{save(people.filter(p=>p.id!==id));signals.notice='Contact removed.';nav('setup',true);}catch(err){say(err.message);}return;
    }
    nav(act);
  });
  document.addEventListener('input',e=>{
    if(e.target.id==='draft'){
      const sms=$('#open-sms');if(sms)sms.href=composeURL(sms.dataset.number,e.target.value);
      if(route==='note')noteDraft=e.target.value;
      else helperDrafts.set(route.split('/')[1],e.target.value);
    }
  });
  document.addEventListener('submit',e=>{
    e.preventDefault();
    if(e.target.id==='chat-form'){answer($('#chat-input').value);return;}
    if(e.target.id==='dial'){const v=cleanNumber($('#dial-number').value);if(!isDialable(v)){$('#dial-error').textContent='Enter a phone number using digits and an optional +.';return;}nav('dial/'+v);return;}
    if(e.target.id==='search'){const v=$('#search-term').value.trim();if(v)location.assign('https://www.google.com/search?q='+encodeURIComponent(v));return;}
    if(e.target.id==='contact'){
      const isNew=route==='new',id=isNew?'vip-'+Date.now().toString(36):route.split('/')[1];
      const name=$('#name').value.trim(),number=cleanNumber($('#number').value),notify=$('#notify').checked;
      try{
        if(!name)throw Error('Give this button a name.');
        if(number&&!validContactNumber(number))throw Error('Enter a family or service number using digits and an optional +. Use the Emergency button for 000.');
        if(notify&&!number)throw Error('Add a mobile number before including this helper.');
        if(isNew&&people.length>=15)throw Error('All 15 contact buttons are in use.');
        const contact={id,name,number,notify};
        save(isNew?[...people,contact]:people.map(p=>p.id===id?contact:p));
        if(id==='primary')bot=null;
        signals.notice='Saved '+name+'.';nav('setup',true);
      }catch(err){$('#edit-error').textContent=err.message;}
    }
  });
  document.addEventListener('change',async e=>{
    if(e.target.id==='suggestions'){
      const previous=allowSuggestions;allowSuggestions=e.target.checked;
      try{localStorage.setItem('easy-phone.chat-family.v1',allowSuggestions?'on':'off');say('Chat preference saved.');}
      catch{allowSuggestions=previous;e.target.checked=previous;say('This browser could not save the preference.');}
      return;
    }
    if(e.target.id!=='import')return;
    try{
      const f=e.target.files?.[0];if(!f)return;if(f.size>64000)throw Error('Choose the small JSON contacts backup.');
      const data=JSON.parse(await f.text());const people=decodeProfile(data);
      pendingProfile={people,layout:data.version===2?PhoneLayout.read(data.layout):layout,withLayout:data.version===2};nav('restore');
    }catch(err){pendingProfile=null;say(err instanceof SyntaxError?'This file is not a My Phone contacts backup.':err.message);e.target.value='';}
  });
  const editor=createPhoneBuilder({escape,icon,people:()=>people,getLayout:()=>layout,
    saveLayout:next=>save(people,next),download,render:()=>render(false),go:nav,say,homeTiles});
  window.addEventListener('hashchange',()=>render(true));
  render(false);
  if('serviceWorker' in navigator && location.protocol!=='file:'){
    navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready).then(()=>{offlineReady=true;if(route==='setup' && !document.activeElement?.matches('input,textarea'))render(false);}).catch(()=>{});
  }
})();
