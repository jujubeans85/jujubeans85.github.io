/* Device-local personal editions for either the hosted booth or the public station. */
(function(root){
  'use strict';
  const savedKey='jjfm.importedEdition.v1';
  const stationURL='https://jujubeans85.github.io/ios/juice-j-fm/';
  const handoffPrefix='#jjfm-edition=';
  const maxHandoff=48000;
  function handoffLink(show){
    const utf8=new TextEncoder().encode(JSON.stringify(show));
    if(utf8.length>maxHandoff*0.75)throw Error('This edition is too long for a link. Use Export edition JSON instead.');
    let bytes='';
    for(const value of utf8)bytes+=String.fromCharCode(value);
    const payload=btoa(bytes).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
    return stationURL+handoffPrefix+payload;
  }
  function readHandoff(fragment){
    const text=fragment.slice(handoffPrefix.length);
    if(!fragment.startsWith(handoffPrefix)||text.length>maxHandoff||!/^[0-9A-Za-z_-]+$/.test(text))throw Error('The edition link is incomplete.');
    const bytes=atob(text.replace(/-/g,'+').replace(/_/g,'/'));
    const utf8=Uint8Array.from(bytes,c=>c.charCodeAt(0));
    return normalise(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(utf8)));
  }
  const legacySlots={3:'first',7:'second',11:'third'};
  function label(value, max=250){
    if(typeof value!=='string')return '';
    return value.trim().slice(0,max);
  }
  function spotifyLink(raw, type){
    try{
      const url=new URL(raw);
      const match=url.pathname.match(new RegExp('^/(?:intl-[a-z]+/)?'+type+'/([A-Za-z0-9]{22})/?$','i'));
      if(url.protocol==='https:'&&url.host==='open.spotify.com'&&match)return 'https://open.spotify.com/'+type+'/'+match[1];
    }catch{}
    return '';
  }
  function readBreaks(raw){
    const breaks={};
    for(const [key,entry] of Object.entries(raw||{})){
      if(!/^\d+$/.test(key)||entry===null||typeof entry!=='object')continue;
      const scripts={};
      for(const tone of ['dry','cheese']){
        scripts[tone]=(Array.isArray(entry[tone])?entry[tone]:[]).slice(0,12).map(x=>label(x,900)).filter(Boolean);
      }
      if(scripts.dry.length&&scripts.cheese.length){
        breaks[key]={title:label(entry.title),cue:label(entry.cue,500),...scripts};
      }
    }
    return breaks;
  }
  function normalise(raw){
    if(!raw||!Array.isArray(raw.tracks)||!raw.tracks.length||raw.tracks.length>200)throw Error('Choose a station edition JSON with 1 to 200 tracks.');
    const playlist=spotifyLink(raw.playlist?.url||raw.playlist,'playlist');
    if(!playlist)throw Error('This edition needs a valid Spotify playlist link.');
    const tracks=raw.tracks.map((t,i)=>{
      const name=label(t?.name),artists=label(t?.artists||t?.artist),url=spotifyLink(t?.url,'track');
      if(!name||!artists||!url)throw Error('Track '+(i+1)+' is missing its artist, title or Spotify link.');
      const uri='spotify:track:'+url.split('/').pop();
      if(t.uri&&t.uri!==uri)throw Error('Track '+(i+1)+' has conflicting Spotify links.');
      return {name,artists,url,uri,kind:(String(t.kind||'').toLowerCase()==='wildcard'?'Wildcard':'Liked'),ms:Number(t.ms)>0?Math.round(t.ms):0};
    });
    return {title:label(raw.title||raw.name)||'My transmission',playlist,tracks,breaks:readBreaks(raw.breaks)};
  }
  function defaultScript(track,previous,i){
    return {title:String(i+1).padStart(2,'0')+' · '+track.artists,
      cue:'After '+previous.artists+' · before '+track.name,
      dry:['That was '+previous.artists+'. Next is '+track.artists+' with '+track.name+'. I know a bloke who knows the DJ. It’s me.',
           'From '+previous.name+' into '+track.name+'. I have decided this works. Let’s find out together.'],
      cheese:['South central (Coast), make some noise for '+track.artists+'! Actually, that’s plenty. They can hear us.',
              'Straight from the streets to your speakers… via the roundabout. Here’s '+track.name+'!']};
  }
  function cueMap(show,isOriginal){
    const entries=[];
    if(!show)return entries;
    show.tracks.forEach((t,i)=>{
      if(t.kind!=='Wildcard'||i===0)return;
      const key=isOriginal&&legacySlots[i]?legacySlots[i]:'ed-'+show.playlist.split('/').pop()+'-'+show.tracks[i-1].uri.split(':').pop()+'-'+t.uri.split(':').pop();
      const script=show.breaks[i]||defaultScript(t,show.tracks[i-1],i);
      entries.push({i,key,script});
    });
    return entries;
  }
  function mount({base,storedDrops,demoTracks,booth,tab,download,updateCue}){
    const get=id=>document.getElementById(id);
    const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n};
    const chosen=base?.tracks?.length?normalise(base):null;
    let imported=null;
    try{const raw=localStorage.getItem(savedKey);if(raw)imported=normalise(JSON.parse(raw))}catch{}
    let arrival='';
    if(typeof location!=='undefined'&&location.hash.startsWith(handoffPrefix)){
      const fragment=location.hash;
      // Remove the transferred data from the visible URL and current history entry.
      history.replaceState(null,'',location.pathname+location.search);
      try{
        const fresh=readHandoff(fragment);
        imported=fresh;
        try{localStorage.setItem(savedKey,JSON.stringify(fresh));arrival='Edition loaded on this device.'}
        catch{arrival='Edition loaded for this session. Storage is unavailable.'}
      }catch(e){arrival='Could not open the shared edition. '+e.message}
    }
    const studio=get('studio');
    if(base?.studio){studio.href=base.studio;studio.hidden=false}else{studio.removeAttribute('href');studio.hidden=true}
    const list=get('trackList'),panel=list.closest('.panel'),heading=panel.querySelector('h2'),note=panel.querySelector('p.info');
    const plan=el('details'),summary=el('summary','My Spotify edition');
    plan.append(summary);
    const help=el('p','Import an edition from the Mac kit or another copy of the booth. The file stays in this browser.','info');plan.append(help);
    const controls=el('div',null,'actions'),upload=el('label','Import edition JSON','upload'),input=el('input');
    input.type='file';input.accept='application/json,.json';upload.append(input);
    const save=el('button','Export edition JSON','small'),reset=el('button',chosen?'Restore original edition':'Return to demo','small');
    const transfer=el('button','Open this edition on GitHub','small');
    transfer.hidden=!chosen;
    controls.append(upload,save,reset,transfer);plan.append(controls);
    const status=el('p',null,'info');status.setAttribute('role','status');plan.append(status);
    if(arrival){status.textContent=arrival;plan.open=true}
    panel.append(plan);
    const startDemo=el('button','Play the local demo','primary');
    get('spotify').insertAdjacentElement('afterend',startDemo);
    startDemo.onclick=()=>{tab('local');get('source').value='demo';get('source').dispatchEvent(new Event('change'));get('start').click()};
    get('genericMic').onclick=()=>booth('free');
    function show(){return imported||chosen}
    function render(){
      const active=show(),marks=cueMap(active,!imported&&!!chosen);
      for(const key of Object.keys(storedDrops))if(key!=='free')delete storedDrops[key];
      const byIndex=new Map(marks.map(m=>[m.i,m]));
      const select=get('slot');select.replaceChildren();
      for(const m of marks){storedDrops[m.key]=m.script;select.add(new Option(m.script.title||('Mic break '+(m.i+1)),m.key))}
      select.add(new Option(storedDrops.free.title,'free'));
      get('firstBreak').onclick=()=>booth(marks[0]?.key||'free');
      get('spotify').hidden=!active;
      if(active)get('spotify').href=active.playlist;else get('spotify').removeAttribute('href');
      startDemo.hidden=!!active;save.hidden=!active;reset.hidden=!imported;
      get('exportList').hidden=!active;
      const hero=get('air').querySelector('.hero');
      hero.querySelector('.kicker').textContent=active?active.title:'South central (Coast)';
      const lead=hero.querySelector('.lead');
      if(active){const wild=active.tracks.filter(t=>t.kind==='Wildcard').length;
        lead.textContent=(active.tracks.length-wild)+' favourites. '+wild+' wildcards. You on the mic.'}
      else lead.textContent='Play the demo or load your own crates. You’re on the mic.';
      heading.textContent=active?'Running order':'In the demo crate';
      note.textContent=active?'The Spotify playlist plays music. Record the spoken links and add them at the marked positions.':
        'Four original cuts to try the booth. Local radio shuffles the first three and brings in the wildcard after your drop.';
      list.replaceChildren();
      for(const [i,t] of (active?active.tracks:demoTracks).entries()){
        const m=byIndex.get(i);
        if(m){const bar=el('div',null,'breakrow'),btn=el('button','Record link');btn.onclick=()=>booth(m.key);
          bar.append(el('span','Mic break · before cut '+String(i+1).padStart(2,'0')),btn);list.append(bar)}
        const row=el('div',null,'row'),item=el('div',null,'cut');
        row.append(el('span',String(i+1).padStart(2,'0'),'num'),item);
        if(active){const a=el('a',t.name);a.href=t.url;a.target='_blank';a.rel='noopener';item.append(a,el('span',t.artists))}
        else item.append(el('strong',t.name),el('span','Original demo cut'));
        if(t.kind==='wild'||t.kind==='Wildcard')row.append(el('b','WILDCARD','wild'));
        list.append(row);
      }
    }
    function onSelectionChanged(){render();updateCue()}
    input.onchange=async()=>{
      const file=input.files[0];if(!file)return;
      try{
        if(file.size>1048576)throw Error('Choose an edition file under 1 MB.');
        const fresh=normalise(JSON.parse(await file.text()));
        const encoded=JSON.stringify(fresh);localStorage.setItem(savedKey,encoded);
        imported=fresh;onSelectionChanged();status.textContent='Loaded '+fresh.title+'.';
      }catch(e){status.textContent='Could not import. '+e.message}
      finally{input.value=''}
    };
    reset.onclick=()=>{try{localStorage.removeItem(savedKey);imported=null;onSelectionChanged();status.textContent=chosen?'Restored original edition.':'Demo ready.'}
      catch{status.textContent='Could not clear the saved edition on this device.'}};
    transfer.onclick=()=>{
      const active=show();if(!active||!chosen)return;
      try{const destination=handoffLink(active);location.assign(destination)}
      catch(e){status.textContent=e.message}
    };
    save.onclick=()=>{const active=show();if(active)download(new Blob([JSON.stringify(active,null,2)],{type:'application/json'}),'JUICE-J-FM-edition.json')};
    get('exportList').onclick=()=>{
      const a=show();if(!a)return;
      const mark=new Map(cueMap(a,!imported&&!!chosen).map(m=>[m.i,m.script.title]));
      const rows=[['position','artist','title','source','break_before','spotify_uri','spotify_url','playlist']];
      a.tracks.forEach((t,i)=>rows.push([i+1,t.artists,t.name,t.kind,mark.get(i)||'',t.uri,t.url,a.playlist]));
      const escape=x=>{let val=String(x);if(/^\s*[=+@-]/.test(val))val="'"+val;return '"'+val.replaceAll('"','""')+'"'};
      download(new Blob(['\ufeff'+rows.map(r=>r.map(escape).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}),'JUICE-J-FM-tracklist.csv');
    };
    render();
    return {selected:show};
  }
  const api={normalise,cueMap,handoffLink,readHandoff,mount};
  if(typeof module!=='undefined')module.exports=api;
  root.JuiceEditions=api;
})(typeof window==='undefined'?globalThis:window);
