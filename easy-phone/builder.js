/* The editor owns a draft. Only Save layout replaces the screen used each day. */
(function(root){
  'use strict';
  root.createPhoneBuilder=function(host){
    const model=root.PhoneLayout;
    const esc=host.escape;
    let draft=null,selected='',starting='everyday',drag=null,suppressClick=false,sharedDraft=false;
    function open(){
      if(!draft){draft=model.read(host.getLayout());selected=draft.tiles[0].id;starting='everyday';}
      return draft;
    }
    const active=()=>draft.tiles.find(t=>t.id===selected)||draft.tiles[0];
    const selectOptions=(entries,value)=>Object.entries(entries).map(([k,name])=>'<option value="'+esc(k)+'"'+(value===k?' selected':'')+'>'+esc(name)+'</option>').join('');
    const select=(id,label,values,current)=>'<label class="field">'+label+'<select id="'+id+'">'+selectOptions(values,current)+'</select></label>';
    const btn=(label,action,classes='quiet',attrs='')=>'<button type="button" data-build="'+action+'" class="'+classes+'" '+attrs+'>'+label+'</button>';
    function paint(focus){
      const pos=window.scrollY;
      host.render();
      if(focus){const el=document.getElementById(focus);if(el)el.focus({preventScroll:true});}
      window.scrollTo(0,pos);
    }
    function applyViewSettings(layout){
      const html=document.documentElement;
      html.dataset.theme=layout.theme;html.dataset.textSize=layout.textSize;html.dataset.targetSize=layout.targetSize;
      const tag=document.querySelector('meta[name="theme-color"]');
      if(tag)tag.content=({familiar:'#fffaf0',contrast:'#10151b',calm:'#f4f8fa'})[layout.theme];
    }
    function stageFields(){
      const t=active(), pos=draft.tiles.indexOf(t);
      const functions={};
      for(const p of host.people())functions['call/'+p.id]='Call '+p.name;
      Object.assign(functions,model.actions);
      if(!(t.action in functions))functions[t.action]='Choose a contact again';
      return '<section class="builder-group builder-detail"><h2>Edit box '+(pos+1)+'</h2><div class="builder-fields">'+
        select('tile-function','Function',functions,t.action)+
        '<label class="field">Label<input id="tile-label" maxlength="40" value="'+esc(t.label)+'" placeholder="'+esc(model.caption({...t,label:''},host.people()))+'"></label>'+
        select('tile-icon','Icon',model.icons,t.icon)+select('tile-size','Width',model.widths,t.size)+'</div>'+
        (t.action==='help'?'<p class="hint">The emergency function always shows “Emergency” or “Call 000” alongside its label.</p>':'')+
        '<div class="builder-move">'+btn('↑ Move earlier','up','quiet',pos===0?'disabled':'')+btn('↓ Move later','down','quiet',pos===draft.tiles.length-1?'disabled':'')+'</div>'+
        btn('Back to the boxes','boxes','quiet')+btn('Remove this box','remove','builder-link',draft.tiles.length===1?'disabled':'')+'</section>';
    }
    function row(t,i){
      const name=model.caption(t,host.people());
      return '<div class="builder-item'+(t.id===selected?' selected':'')+'" data-id="'+esc(t.id)+'">'+
        btn('<span aria-hidden="true">⠿</span>','handle','builder-handle','data-id="'+esc(t.id)+'" aria-label="Drag '+esc(name)+' to reorder"')+
        btn('<span class="row-symbol">'+host.icon(model.symbol(t))+'</span><span><b>'+esc(name)+'</b><small>'+esc(t.action==='hidden'?'Hidden':model.widths[t.size])+'</small></span><span class="row-chosen" aria-hidden="true">'+(t.id===selected?'✓':'›')+'</span>','pick','builder-summary',
          'data-id="'+esc(t.id)+'" aria-label="Edit '+esc(name)+', box '+(i+1)+'" aria-pressed="'+(t.id===selected)+'"')+'</div>';
    }
    function screen(){
      open();
      return '<section class="builder"><div class="builder-head"><div class="builder-emblem">'+host.icon('settings')+'</div><div><h1>Phone builder</h1><p>Choose a starting layout, then edit its boxes.</p></div></div>'+
        '<section class="builder-group"><h2>Start with a layout</h2><div class="builder-preset">'+select('starting-layout','Starting layout',{everyday:'Everyday',bold:'Big and bold',few:'Fewer choices'},starting)+btn('Apply starting layout','preset','quiet')+'</div>'+
        '<p class="hint" id="preset-description">'+esc(description(starting))+'</p></section>'+
        '<section class="builder-group"><h2>Look and feel</h2><div class="builder-fields"><label class="field">Screen title<input id="layout-title" value="'+esc(draft.title)+'" maxlength="40"></label>'+
        select('layout-theme','Theme',model.themes,draft.theme)+select('layout-text','Text size',model.sizes,draft.textSize)+select('layout-target','Touch targets',model.sizes,draft.targetSize)+'</div></section>'+
        '<section class="builder-group"><h2>Arrange the boxes</h2><p class="hint">Select a box to set its function. Drag the dotted handle, or use the move buttons below.</p><div class="builder-items">'+draft.tiles.map(row).join('')+'</div>'+
        btn('+ Add a box','add','quiet',draft.tiles.length>=20?'disabled':'')+'</section>'+stageFields()+
        '<section class="builder-group"><h2>Use this design on another phone</h2><p>A link or template includes the title, labels you write and style choices. Check your wording before sharing. Saved contacts, numbers and chats stay on this phone.</p>'+
        '<p class="hint">Family buttons use the four contacts on the receiving phone. Other personal contact buttons become Contacts.</p><div class="builder-transfer">'+btn('Share layout link','share-link','action')+btn('Copy layout link','copy-link','quiet')+
        btn('Export layout template','export','quiet')+
        '<label class="filelabel">Import layout template<input id="template-import" type="file" accept=".json,application/json" aria-label="Import layout template"></label></div><p id="builder-share-feedback" role="status" hidden></p><div id="copy-layout-field" hidden><label class="field">Layout link<textarea id="copy-layout-url" readonly rows="2" spellcheck="false"></textarea></label></div></section>'+
        '<section class="builder-group resources"><h2>Guides and starter files</h2><a href="./design-guide.html" target="_blank" rel="noopener">Dementia-friendly design guidance</a><a href="./starter/Family-Phone-Builder.pdf" target="_blank" rel="noopener">Family quick guide (PDF)</a><a href="./starter/Familiar-Phone-Template.json" download>Familiar phone template (JSON)</a><a href="https://jujubeans85.github.io/easy-phone/starter/Family-Phone-Starter.zip" download>Complete family starter (ZIP)</a></section>'+
        '<div class="builder-actions">'+btn('Preview','preview','quiet')+btn('Save layout','save','action')+'</div>'+btn('Discard changes','discard','builder-link')+'</section>';
    }
    function description(p){
      return ({everyday:'Family and everyday tools in their familiar positions.',bold:'High contrast with larger words and tap targets.',few:'Five full-width buttons, larger words and a calm blue background.'})[p];
    }
    function preview(){
      open();applyViewSettings(draft);
      return '<div class="builder-preview"><div class="preview-bar"><p>'+(sharedDraft?'Shared layout preview':'Layout preview')+'</p>'+btn('Back to editor','edit','quiet')+'</div>'+
        '<h1 class="preview-title">'+esc(draft.title||'My phone')+'</h1>'+host.homeTiles(draft,true)+
        '<p class="hint">'+(sharedDraft?'Save to use this screen with the contacts already on your phone. You can also discard it.':'Buttons are for display in this preview.')+'</p><div class="builder-actions">'+btn('Edit layout','edit','quiet')+btn('Save layout','save','action')+'</div>'+(sharedDraft?btn('Discard shared layout','discard','quiet'):'')+'</div>';
    }
    function notice(message){
      const node=document.getElementById('builder-feedback');
      if(node){node.textContent=message;node.hidden=false;}
      host.say(message);
    }
    function move(from,to,sayMove=true){
      if(from<0||to<0||to>=draft.tiles.length||from===to)return;
      const t=draft.tiles.splice(from,1)[0];draft.tiles.splice(to,0,t);selected=t.id;
      paint();
      if(sayMove)host.say(model.caption(t,host.people())+' moved to position '+(to+1)+'.');
    }
    function locateEditor(){
      const details=document.querySelector('.builder-detail');
      details?.scrollIntoView({block:'start',behavior:'instant'});
      document.getElementById('tile-function')?.focus({preventScroll:true});
    }
    function shareFeedback(message){
      const field=document.getElementById('builder-share-feedback');
      if(field){field.textContent=message;field.hidden=false;}
    }
    function offerCopy(url,copyNow){
      const field=document.getElementById('copy-layout-url');
      document.getElementById('copy-layout-field').hidden=false;
      field.value=url;field.focus();field.select();field.setSelectionRange(0,url.length);
      let copied=false;
      if(copyNow){try{copied=document.execCommand('copy');}catch{}}
      shareFeedback(copied?'Layout link copied. Paste it into a message.':'The link is selected. Use Copy, then paste it into a message.');
    }
    async function shareLink(action){
      try{
        const url=model.shareURL(draft,location.href);
        document.getElementById('copy-layout-field').hidden=true;
        if(action==='share-link'&&typeof navigator.share==='function'){
          try{await navigator.share({title:'Phone layout',url});shareFeedback('Layout link shared.');return;}
          catch(err){if(err.name==='AbortError'){shareFeedback('Sharing cancelled.');return;}}
        }
        if(action==='copy-link'){
          try{await navigator.clipboard.writeText(url);shareFeedback('Layout link copied. Paste it into a message.');return;}catch{}
        }
        offerCopy(url,action==='copy-link');
      }catch(err){shareFeedback(err.message);}
    }
    function act(action,id){
      open();
      if(action==='share-link'||action==='copy-link'){shareLink(action);return;}
      if(action==='boxes'){
        const row=document.querySelector('.builder-item.selected .builder-summary');
        row?.scrollIntoView({block:'center'});row?.focus({preventScroll:true});return;
      }
      if(action==='pick'||action==='handle'){
        if(suppressClick)return;
        selected=id;paint();locateEditor();return;
      }
      if(action==='up'||action==='down'){
        const i=draft.tiles.indexOf(active());move(i,i+(action==='up'?-1:1));
        const button=document.querySelector('[data-build="'+action+'"]:not([disabled])')||document.querySelector('[data-build="'+(action==='up'?'down':'up')+'"]');
        button?.focus({preventScroll:true});return;
      }
      if(action==='add'){
        if(draft.tiles.length>=20)return;
        let n=1;while(draft.tiles.some(t=>t.id==='tile'+n))n++;
        const t=model.tile(n,'contacts');draft.tiles.push(t);selected=t.id;paint();locateEditor();return;
      }
      if(action==='remove'){
        if(draft.tiles.length<=1)return;
        const i=draft.tiles.indexOf(active());draft.tiles.splice(i,1);selected=draft.tiles[Math.min(i,draft.tiles.length-1)].id;paint('tile-function');host.say('Box removed from this draft.');return;
      }
      if(action==='preset'){
        const title=draft.title;
        draft=model.preset(starting);draft.title=title||'My phone';selected=draft.tiles[0].id;paint('starting-layout');host.say('Starting layout applied to your draft.');return;
      }
      if(action==='discard'){draft=null;host.go('home',true);return;}
      if(action==='edit'){host.go('builder',true);return;}
      if(action==='preview'||action==='save'||action==='export'){
        try{
          const checked=model.read(draft);
          if(action==='preview'){host.go('builder-preview');return;}
          if(action==='export'){host.download(model.portable(checked),'My-Phone-Layout.json');host.say('Layout template exported.');return;}
          host.saveLayout(checked);draft=null;host.go('home',true);host.say('Layout saved.');return;
        }catch(err){notice(err.message);if(!draft.title.trim())document.getElementById('layout-title')?.focus();}
      }
    }
    function editValue(e){
      if(!draft)return;
      const el=e.target, id=el.id, v=el.value, t=active();
      switch(id){
        case 'layout-title':draft.title=v;break;
        case 'starting-layout':starting=v;document.getElementById('preset-description').textContent=description(v);break;
        case 'layout-theme':draft.theme=v;break;
        case 'layout-text':draft.textSize=v;break;
        case 'layout-target':draft.targetSize=v;break;
        case 'tile-function':t.action=v;t.label='';t.icon='auto';paint(id);break;
        case 'tile-label':{
          t.label=v;const row=document.querySelector('.builder-item.selected .builder-summary b');if(row)row.textContent=model.caption(t,host.people());
          break;
        }
        case 'tile-icon':t.icon=v;paint(id);break;
        case 'tile-size':t.size=v;paint(id);break;
      }
    }
    document.addEventListener('input',e=>{if(e.target.matches('#layout-title,#tile-label'))editValue(e);});
    document.addEventListener('change',async e=>{
      if(e.target.id==='template-import'){
        const file=e.target.files?.[0];if(!file)return;
        try{
          if(file.size>64000)throw Error('Choose a small phone layout JSON file.');
          const loaded=JSON.parse(await file.text());
          if(loaded.format!=='easy-phone-layout')throw Error('Choose a layout template. Restore private backups in Phone setup.');
          draft=model.read(loaded.layout);selected=draft.tiles[0].id;paint();host.say('Template loaded into your draft. Preview it before saving.');
        }catch(err){e.target.value='';notice(err instanceof SyntaxError?'This file is not a phone layout template.':err.message);}
      }else if(e.target.matches('.builder select'))editValue(e);
    });
    document.addEventListener('click',e=>{
      const target=e.target.closest('[data-build]');if(target){act(target.dataset.build,target.dataset.id);}
    });
    function cleanup(){
      if(!drag)return;
      cancelAnimationFrame(drag.frame);
      document.querySelectorAll('.drag-target,.being-dragged').forEach(e=>e.classList.remove('drag-target','being-dragged'));
      drag=null;
    }
    function markTarget(){
      if(!drag)return;
      const target=document.elementFromPoint(drag.x,drag.y)?.closest('.builder-item');
      if(!target || target.dataset.id===drag.dest)return;
      document.querySelector('.drag-target')?.classList.remove('drag-target');
      drag.dest=target.dataset.id;target.classList.add('drag-target');
    }
    function scrollDrag(){
      if(!drag)return;
      if(drag.moved){
        const margin=65;
        const speed=drag.y<margin?-Math.ceil((margin-drag.y)/6):drag.y>innerHeight-margin?Math.ceil((drag.y-(innerHeight-margin))/6):0;
        if(speed){window.scrollBy(0,speed);markTarget();}
      }
      drag.frame=requestAnimationFrame(scrollDrag);
    }
    document.addEventListener('pointerdown',e=>{
      const h=e.target.closest('.builder-handle');if(!h||!e.isPrimary||e.button!==0)return;
      cleanup();h.setPointerCapture(e.pointerId);drag={id:h.dataset.id,dest:h.dataset.id,pointer:e.pointerId,start:e.clientY,x:e.clientX,y:e.clientY,moved:false,frame:0};
      h.closest('.builder-item').classList.add('being-dragged');drag.frame=requestAnimationFrame(scrollDrag);
    });
    document.addEventListener('pointermove',e=>{
      if(!drag||drag.pointer!==e.pointerId)return;
      drag.x=e.clientX;drag.y=e.clientY;
      if(Math.abs(drag.start-drag.y)>4)drag.moved=true;
      if(drag.moved)markTarget();
    });
    document.addEventListener('pointerup',e=>{
      if(!drag||drag.pointer!==e.pointerId)return;
      const state=drag;cleanup();
      if(state.moved){
        suppressClick=true;setTimeout(()=>{suppressClick=false;},250);
        move(draft.tiles.findIndex(t=>t.id===state.id),draft.tiles.findIndex(t=>t.id===state.dest));
      }
    });
    document.addEventListener('pointercancel',cleanup);
    function receive(url){
      draft=model.linkedLayout(url);selected=draft.tiles[0].id;sharedDraft=true;
    }
    function forget(){cleanup();draft=null;sharedDraft=false;}
    return {screen,preview,applyViewSettings,receive,forget,errorBox:(message='')=>'<p class="alert" id="builder-feedback"'+(message?'':' hidden')+'>'+esc(message)+'</p>'};
  };
})(window);
