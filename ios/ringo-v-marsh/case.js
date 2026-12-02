(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const box = byId('case'), control = byId('catchControl'), label = byId('actionLabel');
  const direct = byId('direct'), docket = byId('docket'), tools = byId('case-tools');
  const help = byId('case-help'), status = byId('case-status'), share = byId('share-case');
  const match = /^#v1\.([A-Za-z0-9_-]{43})$/.exec(location.hash);
  const deliveryHash = location.hash;
  const giftUrl = location.origin + location.pathname + deliveryHash;
  window.addEventListener('hashchange', () => {
    if (location.hash !== deliveryHash) location.reload();
  });
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let stage = 'sealed', key, articles, edition;
  function caption(text) {label.textContent = text; control.setAttribute('aria-label', text);}
  function showHelp(text) {help.textContent = text;}
  async function decrypt(name) {
    const response = await fetch(name);
    if (!response.ok) throw new Error('File unavailable');
    const bytes = new Uint8Array(await response.arrayBuffer());
    return crypto.subtle.decrypt({
      name: 'AES-GCM', iv: bytes.subarray(0, 12), additionalData: new TextEncoder().encode(name)
    }, await key, bytes.subarray(12));
  }
  function loadBrief() {
    if (!articles) {
      articles = decrypt('dossier.bin').then(buffer => {
        docket.innerHTML = new TextDecoder('utf-8', {fatal:true}).decode(buffer);
        const paper = docket.querySelector('.case-pdf');
        const book = document.createElement('a');
        book.textContent = 'Apple Books edition';
        book.download = 'Ringo_v_Marsh.epub';
        book.href = '#books';
        book.addEventListener('click', async e => {
          if (book.protocol === 'blob:') return;
          e.preventDefault();
          if (edition) return;
          book.textContent = 'Preparing Apple Books edition…';
          try {
            edition = decrypt('books.bin');
            const data = await edition;
            book.href = URL.createObjectURL(new Blob([data], {type: 'application/epub+zip'}));
            book.textContent = 'Download Apple Books edition';
            book.click();
          } catch {
            edition = undefined; book.textContent = 'Retry Apple Books download';
          }
        });
        paper.append(document.createElement('br'), book);
      }).catch(err => {articles = undefined; throw err;});
    }
    return articles;
  }
  async function openCase() {
    if (stage === 'opening' || stage === 'open') return;
    stage = 'opening';showHelp('');box.classList.add('opening');caption('Opening…');
    try {
      await Promise.all([loadBrief(),new Promise(r=>setTimeout(r,reduced ? 0 : 430))]);
      box.open = true;box.classList.remove('opening');document.body.classList.add('reading');
      tools.hidden = false;stage = 'open';status.textContent = 'Briefcase open.';
      docket.focus({preventScroll:true});window.scrollTo(0,0);
    } catch {
      stage = 'released';box.classList.remove('opening');caption('Try opening again');
      showHelp('The case could not open. Check your connection and use the complete gift link.');
    }
  }
  function reset() {
    for (const player of docket.querySelectorAll('video,audio')) player.pause();
    box.open=false;box.classList.remove('released','opening');document.body.classList.remove('reading');
    tools.hidden=true;byId('manual').hidden=true;stage='sealed';caption('Release the catches');
    status.textContent='Briefcase closed.';control.focus({preventScroll:true});window.scrollTo(0,0);
  }
  document.documentElement.classList.add('js');
  control.addEventListener('click', e => {
    e.preventDefault();
    if (!match || !key) {showHelp('Use the complete link that came with the briefcase.');return;}
    if (stage === 'sealed') {
      stage='released';box.classList.add('released');caption('Open the briefcase');
      status.textContent='Catches released.';return;
    }
    if (stage === 'released') openCase();
  });
  if (!match) return;
  if (!self.crypto || !crypto.subtle) {showHelp('Open this gift in a browser over HTTPS.');return;}
  const raw = Uint8Array.from(atob(match[1].replace(/-/g,'+').replace(/_/g,'/') + '='), c=>c.charCodeAt(0));
  key = crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
  caption('Release the catches');direct.hidden = false;share.hidden = false;
  direct.addEventListener('click',e=>{e.preventDefault();openCase();});
  byId('close-case').addEventListener('click',reset);
  docket.addEventListener('click',e=>{
    const a=e.target.closest('a[href^="#"]');
    if (!a) return;
    const target=byId(a.hash.slice(1)); if (!target) return;
    e.preventDefault();target.setAttribute('tabindex','-1');target.focus({preventScroll:true});
    target.scrollIntoView({block:'start'}); // Preserve the delivery fragment on reload.
  });
  share.addEventListener('click',async()=>{
    try {if(navigator.share){await navigator.share({url:giftUrl});return;}} catch(e){if(e.name==='AbortError')return;}
    try {await navigator.clipboard.writeText(giftUrl);share.textContent='Gift link copied';setTimeout(()=>share.textContent='Share the sealed case',1600);}
    catch {const manual=byId('manual');manual.hidden=false;manual.value=giftUrl;manual.focus();manual.select();}
  });
})();
