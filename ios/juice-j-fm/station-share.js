/* The booth freezes one show. Only its finished, playable items leave the device. */
(function () {
  'use strict';

  const listener = window.JUICE_LISTENER_URL || new URL('listen/', document.baseURI).href;
  const slugFor = new Map([['d1','jetty'], ['d2','spool'], ['d3','servo'], ['d4','gravels']]);
  const panel = $('stationShare');
  let originButton, generation = 0, plan, readyMix, file, downloadURL, upload, publishedURL;

  function freezeLocal() {
    const demoSource = $('source').value === 'demo';
    const library = demoSource ? demos : tracks;
    const onAir = session.length > 0 && !session.some(entry => entry.sample);
    let sequence = onAir ? session.slice() : buildSet(library);
    if (!onAir) {
      const selected = new Set(sequence);
      sequence = sequence.concat(buildSet(library.filter(entry => !selected.has(entry))));
    }
    const mode = $('voice').value;
    const recordPool = recordOptions();
    let lastId = '';
    const items = [];
    for (const entry of sequence) {
      if (entry.type !== 'break') {
        items.push({kind:'music', title:entry.name, track:entry, demo:entry.src && slugFor.get(entry.id)});
        continue;
      }
      const previousChoice = entry.sharedBreak;
      let take;
      if (previousChoice) take = previousChoice.take;
      else if (preparedBreak?.entry === entry && preparedBreak.mode === mode) take = preparedBreak.take;
      else if (mode === 'mine') {
        take = shuffled(recordPool.filter(t => recordPool.length === 1 || t.id !== lastId))[0];
      }
      if (take) {
        lastId = take.id;
        items.push({kind:'break', title:'Juice J on the mic', take, side:previousChoice?.side || $('bedSide').value});
      }
    }
    return {
      title:'Juice J FM · South central (Coast)',
      items,
      note:(onAir ? 'This is the current set in playing order.' : 'This is the running order for this link.') +
        (mode !== 'mine' && mode !== 'silent' ? ' Device-voice lines play only in your booth.' : '')
    };
  }

  function demoPlan() {
    return {title:'Juice J FM · South central (Coast)',
      items:demos.map(track => ({kind:'music', title:track.name, demo:slugFor.get(track.id)}))};
  }

  async function makeMix(frozen) {
    const output = frozen.items.map(item => {
      if (item.kind === 'break') return {kind:item.kind, title:item.title};
      if (item.demo) return {kind:item.kind, title:item.title, demo:item.demo};
      const blob = item.track?.blob;
      if (!(blob instanceof Blob) || !blob.size) throw Error('A track is unavailable. Re-import it in Local radio.');
      return {kind:item.kind, title:item.title, blob:blob.slice(0, blob.size, blob.type)};
    });
    for (const [i, item] of frozen.items.entries()) {
      if (item.kind !== 'break') continue;
      const master = await ensureFMMaster(item.take);
      const neighbor = item.side === 'previous' ? i - 1 : i + 1;
      const cut = output[neighbor];
      if (item.side === 'off' || cut?.kind !== 'music') {
        output[i].blob = master;
        continue;
      }
      let bed = cut.blob;
      if (cut.demo) bed = await window.JuiceStationPackage.demoBlob(cut.demo);
      // Same processed-voice path as withBed(), with offsets for continuous playback.
      const mixed = await JuiceMaster.render(master, {bed, side:item.side, processed:true});
      output[i].blob = mixed.blob;
      if (item.side === 'previous' && mixed.bedSeconds > 0) cut.trimEnd = mixed.bedSeconds;
      if (item.side === 'next' && mixed.nextOffset > 0) cut.startAt = mixed.nextOffset;
    }
    return {title:frozen.title, items:output};
  }

  function mix() {
    if (!readyMix) {
      const task = makeMix(plan);
      readyMix = task;
      task.catch(() => { if (readyMix === task) readyMix = null; });
    }
    return readyMix;
  }

  function showLink(href) {
    const url = new URL(href);
    if (url.protocol !== 'https:') throw Error('Invalid listener address.');
    $('shareUrl').value = $('shareOpen').href = url.href;
    $('shareSend').hidden = typeof navigator.share !== 'function';
    $('shareLinkActions').hidden = false;
  }

  function resetResults() {
    generation++;
    upload?.abort();
    upload = null;
    if (downloadURL) URL.revokeObjectURL(downloadURL);
    readyMix = file = downloadURL = publishedURL = null;
    for (const id of ['shareLinkActions','shareOrder','shareFileActions','sharePublish','sharePrepare','shareApprove']) $(id).hidden = true;
    $('shareOrder').open = false;
    $('shareItems').replaceChildren();
    $('shareApprove').removeAttribute('href');
    $('shareProgress').textContent = $('shareFileStatus').textContent = '';
    $('sharePublish').disabled = $('sharePrepare').disabled = false;
  }

  function reset() {
    resetResults();
    plan = null;
    $('shareInsert').hidden = true;
    $('shareInsert').open = false;
  }

  function configureMic() {
    if (!takes.length || !plan.items.some(item => item.kind === 'music')) return;
    const menu = $('shareTake');
    menu.replaceChildren();
    const recent = [...takes].reverse().sort((a, b) => (b.recordedAt || 0) - (a.recordedAt || 0));
    for (const [i,take] of recent.entries()) {
      const [slot, tone, variation] = take.id.split('.');
      const label = take.cueLabel || drops[slot]?.title || ('Saved edition break ' + (i + 1));
      option(menu, take.id, label + ' · ' + (tone === 'cheese' ? 'Full regional FM' : 'Bone dry') + ' · Take ' + (Number(variation || 0) + 1));
    }
    $('shareAfter').replaceChildren();
    const songs = plan.items.filter(item => item.kind === 'music');
    songs.forEach((song, i) => option($('shareAfter'), String(i), (i + 1) + ' · ' + song.title));
    $('shareBed').value = $('bedSide').value;
    $('shareAdd').textContent = 'Add this break';
    $('shareRemove').hidden = true;
    $('shareInsert').hidden = false;
  }

  function editAdditionalBreak(add) {
    const items = plan.items.filter(item => !item.added);
    let status = 'Added mic break removed.';
    if (add) {
      const take = takes.find(t => t.id === $('shareTake').value);
      const song = items.filter(item => item.kind === 'music')[Number($('shareAfter').value)];
      if (!take || !song) return;
      const at = items.indexOf(song) + 1;
      const side = $('shareBed').value;
      const neighbor = side === 'previous' ? song : items[at];
      items.splice(at, 0, {kind:'break', title:'Juice J on the mic', take, side, added:true});
      status = 'Mic break added to the running order.';
      if (side === 'next' && neighbor?.kind !== 'music') {
        status += neighbor ? ' Another mic break follows, so this one plays voice only.' : ' It closes the show on voice alone.';
      }
    }
    plan = {...plan, items};
    resetResults();
    $('shareRemove').hidden = !add;
    $('shareAdd').textContent = add ? 'Update added break' : 'Add this break';
    renderPlan();
    $('shareOrder').open = true;
    $('shareFileStatus').textContent = status;
  }
  $('shareAdd').onclick = () => editAdditionalBreak(true);
  $('shareRemove').onclick = () => editAdditionalBreak(false);

  function draw() {
    reset();
    const source = $('shareSource').value;
    const selected = boothEdition.selected();
    $('shareSource').querySelector('option[value="spotify"]').disabled = !selected;
    if (source === 'spotify' && selected) {
      const link = new URL(listener);
      link.searchParams.set('spotify', new URL(selected.playlist).pathname.split('/').pop());
      $('shareInfo').textContent = selected.title + ' · The listener plays this playlist through Spotify. Mic-booth recordings stay separate.';
      showLink(link.href);
      return;
    }
    plan = source === 'demo' ? demoPlan() : freezeLocal();
    if (source === 'local') configureMic();
    renderPlan();
  }

  function renderPlan() {
    if (!plan.items.length) {
      $('shareInfo').textContent = 'Your crates are empty. Add tracks in Local radio or choose the original demo station.';
      return;
    }
    $('shareCount').textContent = 'Running order · ' + plan.items.length + ' items';
    for (const item of plan.items) nodes($('shareItems'), 'li', item.title);
    $('shareOrder').hidden = false;
    if (plan.items.every(item => item.demo)) {
      const link = new URL(listener);
      if ($('shareSource').value !== 'demo') link.searchParams.set('order', plan.items.map(item => item.demo).join(','));
      $('shareInfo').textContent = 'Four original cuts. Anyone with this link can press play.';
      showLink(link.href);
      return;
    }
    $('shareInfo').textContent = plan.note + ' Create a link to publish these tracks and finished mic breaks for anyone who has it. You can also send a station file.';
    $('sharePublish').hidden = !window.JuiceStationPublisher?.publish;
    $('sharePrepare').hidden = false;
  }

  async function open(button) {
    originButton = button;
    reset();
    const current = generation;
    panel.hidden = false;
    $('shareHeading').focus();
    panel.scrollIntoView({block:'start'});
    $('shareInfo').textContent = 'Loading your station…';
    $('shareSource').disabled = true;
    await boothReady;
    if (generation !== current) return;
    $('shareSource').disabled = false;
    $('shareSource').value = button.dataset.shareStation === 'air' && boothEdition.selected() ? 'spotify' : 'local';
    draw();
  }
  function close(restoreFocus) {
    if (panel.hidden) return;
    reset();
    panel.hidden = true;
    if (restoreFocus) originButton?.focus();
  }
  document.querySelectorAll('[data-share-station]').forEach(button => {
    button.addEventListener('click', () => open(button));
  });
  document.querySelectorAll('[data-tab]').forEach(button => button.addEventListener('click', () => close(false)));
  $('shareClose').onclick = () => close(true);
  $('shareSource').onchange = draw;

  $('sharePublish').onclick = async () => {
    const current = generation;
    const controller = new AbortController();
    upload = controller;
    $('sharePublish').disabled = true;
    $('shareProgress').textContent = 'Preparing station audio…';
    try {
      const station = await mix();
      if (current !== generation) return;
      const result = await window.JuiceStationPublisher.publish(station, (message, authUrl) => {
        if (current !== generation) return;
        $('shareProgress').textContent = message;
        $('shareApprove').hidden = true;
        if (authUrl) {
          const url = new URL(authUrl);
          if (url.protocol === 'https:') {
            $('shareApprove').href = url.href;
            $('shareApprove').hidden = false;
          }
        }
      }, controller.signal);
      if (current !== generation) return;
      showLink(result);
      publishedURL = result;
      $('sharePublish').hidden = true;
      $('shareProgress').textContent = 'Your station is ready to send.';
    } catch (err) {
      if (current !== generation) return;
      $('shareProgress').textContent = (err.message || 'Publishing failed.') + ' You can also send the station file.';
      $('sharePublish').disabled = false;
    } finally {
      if (current === generation) { upload = null; $('shareApprove').hidden = true; }
    }
  };

  $('sharePrepare').onclick = async () => {
    const current = generation;
    $('sharePrepare').disabled = true;
    $('shareFileStatus').textContent = 'Preparing station file…';
    try {
      const station = await mix();
      if (current !== generation) return;
      const prepared = await window.JuiceStationPackage.pack(station);
      if (current !== generation) return;
      file = prepared;
      downloadURL = URL.createObjectURL(file);
      $('shareSave').href = downloadURL;
      $('shareSave').download = file.name;
      $('shareFile').hidden = true;
      try { $('shareFile').hidden = !navigator.canShare?.({files:[file]}); } catch { /* Download stays available. */ }
      $('shareFileActions').hidden = false;
      $('sharePrepare').hidden = true;
      $('shareFileStatus').textContent = '';
      if (!publishedURL) showLink(listener);
    } catch (err) {
      if (current !== generation) return;
      $('shareFileStatus').textContent = err.message || 'Could not prepare the station file.';
      $('sharePrepare').disabled = false;
    }
  };

  $('shareFile').onclick = async () => {
    try { await navigator.share({files:[file], title:plan.title, text:'Open this station file in ' + listener}); }
    catch (err) { if (err.name !== 'AbortError') $('shareFileStatus').textContent = 'Use Download station file, then attach it to your message.'; }
  };
  $('shareCopy').onclick = async () => {
    try { await navigator.clipboard.writeText($('shareUrl').value); $('shareFileStatus').textContent = 'Listener link copied.'; }
    catch { $('shareUrl').focus(); $('shareUrl').select(); $('shareFileStatus').textContent = 'The link is selected. Copy it from the field.'; }
  };
  $('shareSend').onclick = async () => {
    try { await navigator.share({title:'Juice J FM', url:$('shareUrl').value}); }
    catch (err) { if (err.name !== 'AbortError') $('shareFileStatus').textContent = 'Use Copy link to send the station.'; }
  };
})();
