/* Continuous score reader for the repertoire and score library. */
window.ScoreReader = (() => {
  'use strict';
  const viewer = document.getElementById('scoreViewer');
  const stage = document.getElementById('scoreViewerStage');
  const toggle = document.getElementById('scoreScrollToggle');
  const touch = document.getElementById('scoreScrollTouch');
  const speed = document.getElementById('scoreScrollSpeed');
  const rate = document.getElementById('scoreScrollRate');
  const minus = document.getElementById('scoreTempoDown');
  const plus = document.getElementById('scoreTempoUp');
  const tempoButton = document.getElementById('scoreTempoToggle');
  const tempoPanel = document.getElementById('scoreTempoPanel');
  const bpmInput = document.getElementById('scoreBpmInput');
  const beatsInput = document.getElementById('scorePageBeats');
  let nextTempo, pixelsPerBeat=12, beatsPerPage=null;
  const speedKey = 'guitar_score_scroll_px_per_second';
  const pdfBase = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/';
  const loadPdfEngine = () => import(pdfBase + 'legacy/build/pdf.min.mjs');
  const viewToggle = document.getElementById('scoreViewToggle');
  const options = document.getElementById('scoreViewOptions');
  const pageNumber = document.getElementById('scorePageNumber');
  const pageForm = document.getElementById('scorePageForm');
  const pageCount = document.getElementById('scorePages');
  const zoomOut = document.getElementById('scoreZoomOut');
  const zoomIn = document.getElementById('scoreZoomIn');
  const resetZoom = document.getElementById('scoreZoomReset');
  const contrast = document.getElementById('scoreContrast');
  let session = null;
  let frame = 0;
  let ready = false;
  const navigation = window.ScoreNavigation?.create(stage, stop, updateControls);

  const syncStatus = document.getElementById('scoreSyncStatus');
  const writes = new Map();
  function stored(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
  }
  const validSpeed = value => Number.isInteger(value) && value>=1 && value<=60;
  const validTempo = value => Number.isInteger(value) && value>=30 && value<=240;

  function preferences(current, pieceKey, viewOnly=false) {
    const account = window.CRepoSupabase;
    const owner = account?.user()?.id;
    const key = 'reader-v1:'+JSON.stringify([owner||null,pieceKey]);
    const cache = stored(key) || {};
    const values = cache.values || {};
    const pending = cache.pending || {};
    let timer, loading = !!owner, online = false, inFlight;
    const active = () => session===current && owner===account?.user()?.id;
    const status = text => {
      if (!active()) return;
      current.status.set(pieceKey,text);
      const messages=[...current.status.values()];
      syncStatus.textContent=['저장 실패','동기화 대기','기기 설정 사용','저장 중…','설정 불러오는 중…']
        .find(message=>messages.includes(message)) || text;
    };
    function persist() {
      if (owner !== account?.user()?.id) return false;
      try { localStorage.setItem(key,JSON.stringify({values,pending})); return true; }
      catch { return false; }
    }
    function applySpeed(final=false) {
      const legacy = stored(speedKey);
      pixelsPerBeat=validSpeed(values.speed)?values.speed:validSpeed(legacy)?legacy:12;
      beatsPerPage=Number.isInteger(values.beats_per_page) && values.beats_per_page>0 ? values.beats_per_page : null;
      // An explicit practice tempo takes precedence over the last tempo for this piece.
      const bpm=nextTempo ?? (metronomeRunning || !validTempo(values.bpm) ? metronomeBpm : values.bpm);
      speed.value=String(bpm);
      displaySpeed();
      if (!final) return;
      nextTempo=undefined;
      if (metronomeBpm!==bpm) setMetronomeBpm(bpm,true);
      if (online) {
        const initial={};
        if (!validSpeed(values.speed)) initial.speed=pixelsPerBeat;
        if (values.bpm!==bpm) initial.bpm=bpm;
        if (Object.keys(initial).length) change(initial);
      }
    }
    function flush() {
      clearTimeout(timer);
      if (!owner || owner!==account.user()?.id || !Object.keys(pending).length) return;
      if (inFlight) return inFlight;
      const patch = {...pending};
      status('저장 중…');
      // Serialize writes across close/reopen. Only upsert fields actually changed.
      const task = (writes.get(key)||Promise.resolve()).then(async ()=>{
        try {
          await account.scorePreferences(owner,pieceKey,patch);
          for (const field of Object.keys(patch)) {
            if (pending[field]===patch[field]) delete pending[field];
          }
          online=true;
          if (!Object.keys(pending).length) status('☁ 저장됨');
          persist();
        } catch {
          online=false;
          status(persist()?'동기화 대기':'저장 실패');
        }
      }).finally(()=>{
        inFlight=null;
        if (writes.get(key)===task) writes.delete(key);
        if (Object.keys(pending).some(field=>pending[field]!==patch[field])) flush();
      });
      inFlight=task;
      writes.set(key,task);
      return task;
    }
    function change(patch,delay=0) {
      if (!active()) return;
      Object.assign(values,patch);
      if (owner) Object.assign(pending,patch);
      const cached=persist();
      if (!owner) { status(cached?'기기에 저장됨':'저장 실패'); return; }
      clearTimeout(timer);
      status('저장 중…');
      if (delay) timer=setTimeout(flush,delay);
      else flush();
    }
    async function load() {
      if (!viewOnly) applySpeed();
      if (!owner) { if (!viewOnly) applySpeed(true); status('기기에 저장'); return; }
      status('설정 불러오는 중…');
      try {
        while (writes.has(key)) await writes.get(key);
        if (!active()) return;
        // A previous viewer may have finished saving after this viewer opened.
        const latest=stored(key);
        if (latest) {
          for (const field of Object.keys(pending)) delete pending[field];
          Object.assign(pending,latest.pending);
        }
        const remote=await account.scorePreferences(owner,pieceKey);
        if (!active()) return;
        online=true;
        Object.assign(values,remote||{},pending);
        persist();
        status(remote?'☁ 동기화됨':'☁ 자동 저장');
      } catch { status('기기 설정 사용'); }
      finally { loading=false; }
      if (active()) {
        if (!viewOnly) applySpeed(true);
        if (Object.keys(pending).length) flush();
      }
    }
    function readNavigation(id,legacyId,detected) {
      const legacy=legacyId && stored('score-routes-v1:'+legacyId);
      const saved=values.navigation;
      const matching=saved && saved.id===id;
      const migrate=legacy && (!saved || (matching && saved.automatic && !saved.edited));
      const config=migrate ? legacy : matching ? saved : null;
      const initial={};
      if (online && id && (migrate || (!saved && detected))) {
        initial.navigation={id,auto:config?.auto!==false,marks:config?.marks||detected,
          automatic:!config?.marks,edited:!!migrate};
      }
      if (Object.keys(initial).length) change(initial);
      return config || (saved?{auto:saved.auto}:null);
    }
    const loaded=load();
    return {loaded,flush,readNavigation,
      restoreView:()=>{
        if (!active()) return;
        const percent=values.zoom_percent;
        if (Number.isInteger(percent) && percent>=75 && percent<=250 && percent%25===0 && percent!==current.zoom)
          zoom(percent,false);
        setContrast(values.high_contrast===true);
      },
      saveZoom:percent=>change({zoom_percent:percent},250),
      saveContrast:enabled=>change({high_contrast:enabled},250),
      saveNavigation:(id,settings)=>change({navigation:{...settings,id,edited:true}}),
      tempoChanged:(bpm,beats)=>{
        const patch={};
        if (values.bpm!==bpm) patch.bpm=bpm;
        if ((values.beats_per_page??null)!==beats) patch.beats_per_page=beats;
        if (Object.keys(patch).length) change(patch,300);
      },
      retry:()=>{ if (!loading) flush(); }
    };
  }

  function displaySpeed() {
    rate.textContent = speed.value + ' BPM';
    speed.setAttribute('aria-valuetext', rate.textContent);
    bpmInput.value=speed.value;
    minus.disabled=!ready || Number(speed.value)<=30;
    plus.disabled=!ready || Number(speed.value)>=240;
  }
  function changeTempo(bpm,beats=beatsPerPage) {
    if (!ready || !validTempo(bpm)) return;
    speed.value=String(bpm);
    beatsPerPage=beats;
    displaySpeed();
    if (metronomeBpm!==bpm) setMetronomeBpm(bpm,true);
    session.prefs.tempoChanged(bpm,beats);
  }
  function useMetronome(bpm) {
    if (ready) changeTempo(bpm);
    else nextTempo=bpm;
  }
  function showTempo(open) {
    if (open) showOptions(false);
    tempoPanel.hidden=!open;
    tempoButton.setAttribute('aria-expanded',String(open));
    if (open) {
      bpmInput.value=speed.value;
      beatsInput.value=beatsPerPage??'';
    }
  }
  tempoButton.onclick=()=>showTempo(tempoPanel.hidden);
  minus.onclick=()=>changeTempo(Number(speed.value)-1);
  plus.onclick=()=>changeTempo(Number(speed.value)+1);
  document.getElementById('scoreTempoForm').onsubmit=event=>{
    event.preventDefault();
    changeTempo(bpmInput.valueAsNumber,beatsInput.value===''?null:beatsInput.valueAsNumber);
    session?.prefs.flush();
    showTempo(false);
  };
  displaySpeed();
  speed.addEventListener('input', () => changeTempo(Number(speed.value)));
  speed.addEventListener('change', () => { changeTempo(Number(speed.value)); session?.prefs.flush(); });
  function flushSettings(current=session) {
    current?.prefs.flush();
    if (current && current.view!==current.prefs) current.view.flush();
  }
  window.addEventListener('online', () => {
    session?.prefs.retry();
    if (session && session.view!==session.prefs) session.view.retry();
  });
  window.addEventListener('pagehide', () => flushSettings());

  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
    toggle.textContent = '▶ 자동 스크롤';
    toggle.setAttribute('aria-pressed', 'false');
    touch.setAttribute('aria-pressed', 'false');
    touch.setAttribute('aria-label', '자동 스크롤 시작');
    touch.firstElementChild.textContent = '▶';
  }

  function updateControls() {
    viewToggle.disabled=!ready;
    toggle.disabled = touch.disabled = !ready || stage.scrollHeight <= stage.clientHeight + 1;
    speed.disabled=tempoButton.disabled=!ready;
    minus.disabled=!ready || Number(speed.value)<=30;
    plus.disabled=!ready || Number(speed.value)>=240;
    if (toggle.disabled && frame) stop();
  }

  function showOptions(open) {
    options.hidden=!open;
    viewToggle.setAttribute('aria-expanded',String(open));
    if (open) {
      stop();
      showTempo(false);
      navigation?.hide();
      pageNumber.value=String(currentPage()+1);
    }
  }
  function currentPage() {
    const pages=session.sheets;
    let index=session.index;
    const top=stage.scrollTop+stage.clientHeight*.25;
    while(index>0 && pages[index].offsetTop>top) index--;
    while(index+1<pages.length && pages[index+1].offsetTop<=top) index++;
    return index;
  }
  function updatePage() {
    if (!session?.sheets) return;
    // A resize can emit a scroll event before the resize observer runs.
    if (session.stageWidth!==stage.clientWidth) return;
    const index=currentPage();
    const total=session.sheets.length;
    const page=session.sheets[index];
    session.topFraction=(stage.scrollTop-page.offsetTop)/Math.max(1,page.clientHeight);
    if (index===session.index && (pageCount.textContent || total===1)) return;
    session.index=index;
    pageCount.textContent=total>1?(index+1)+'/'+total:'';
    if (document.activeElement!==pageNumber) pageNumber.value=String(index+1);
  }
  function attachSheets(sheets) {
    session.sheets=sheets;
    session.index=0;
    session.stageWidth=stage.clientWidth;
    pageForm.hidden=sheets.length<2;
    pageNumber.max=String(sheets.length);
    updatePage();
  }
  function zoom(percent,save=true) {
    if (!session?.sheets) return;
    stop();
    const page=session.sheets[currentPage()];
    const y=(stage.scrollTop-page.offsetTop)/page.clientHeight;
    const x=(stage.scrollLeft+stage.clientWidth/2)/stage.scrollWidth;
    session.zoom=percent;
    stage.style.setProperty('--score-width',percent+'%');
    stage.scrollLeft=x*stage.scrollWidth-stage.clientWidth/2;
    stage.scrollTop=page.offsetTop+y*page.clientHeight;
    zoomOut.disabled=percent<=75;
    zoomIn.disabled=percent>=250;
    resetZoom.textContent=percent===100?'너비 맞춤':percent+'%';
    if (save) session.view.saveZoom(percent);
    session.redraw?.();
    updateControls();
    updatePage();
  }
  viewToggle.onclick=()=>showOptions(options.hidden);
  zoomOut.onclick=()=>zoom(session.zoom-25);
  zoomIn.onclick=()=>zoom(session.zoom+25);
  resetZoom.onclick=()=>zoom(100);
  function setContrast(enabled) {
    stage.classList.toggle('ink-boost',enabled);
    contrast.setAttribute('aria-pressed',String(enabled));
  }
  contrast.onclick=()=>{
    const enabled=!stage.classList.contains('ink-boost');
    setContrast(enabled);
    session.view.saveContrast(enabled);
  };
  pageForm.onsubmit=event=>{
    event.preventDefault();
    const page=session.sheets[pageNumber.valueAsNumber-1];
    if (!page) return;
    showOptions(false);
    stage.scrollTop=page.offsetTop;
    navigation?.reset();
    updatePage();
  };
  stage.addEventListener('scroll',updatePage,{passive:true});

  function distancePerBeat() {
    if (!beatsPerPage) return pixelsPerBeat;
    // The reading position can jump backwards on repeats or forwards at a coda.
    let page=session.page || stage.firstElementChild;
    while (page.previousElementSibling && stage.scrollTop<page.offsetTop) page=page.previousElementSibling;
    // Navigation can append a temporary highlight after the final page.
    while (page.nextElementSibling?.matches('.score-page') && stage.scrollTop>=page.nextElementSibling.offsetTop) page=page.nextElementSibling;
    session.page=page;
    const height=page.nextElementSibling?.matches('.score-page') ? page.nextElementSibling.offsetTop-page.offsetTop : page.clientHeight;
    return height/beatsPerPage;
  }

  function toggleScroll() {
    if (frame) { stop(); return; }
    if (!ready || toggle.disabled) return;
    showOptions(false);
    showTempo(false);
    navigation?.hide();
    if (stage.scrollTop >= stage.scrollHeight - stage.clientHeight - 1) {
      stage.scrollTop = 0;
      navigation?.reset();
    }
    let previous = performance.now();
    let target = stage.scrollTop;
    function advance(now) {
      const beats=Number(speed.value) * Math.max(0,now-previous) / 60000;
      target += distancePerBeat() * beats;
      previous = now;
      const before = stage.scrollTop;
      // Keep fractional positions across frames, including at non-integer display scales.
      if (target-before >= .5) {
        stage.scrollTop = target;
        if (navigation?.advance(before) === 'fine') { stop(); return; }
        if (Math.abs(stage.scrollTop-target)>1) target=stage.scrollTop;
      }
      if (stage.scrollTop >= stage.scrollHeight - stage.clientHeight - 1) { stop(); return; }
      frame = requestAnimationFrame(advance);
    }
    toggle.textContent = 'Ⅱ 일시정지';
    toggle.setAttribute('aria-pressed', 'true');
    touch.setAttribute('aria-pressed', 'true');
    touch.setAttribute('aria-label', '자동 스크롤 일시정지');
    touch.firstElementChild.textContent = 'Ⅱ';
    frame = requestAnimationFrame(advance);
  }
  toggle.addEventListener('click', toggleScroll);
  touch.addEventListener('click', toggleScroll);
  stage.addEventListener('pointerdown', stop);
  stage.addEventListener('wheel', stop, {passive:true});
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { stop(); flushSettings(); }
  });
  new ResizeObserver(()=>{
    if (session?.sheets && stage.clientWidth && session.stageWidth!==stage.clientWidth) {
      const page=session.sheets[session.index];
      session.stageWidth=stage.clientWidth;
      stop();
      stage.scrollTop=page.offsetTop+session.topFraction*page.clientHeight;
    }
    updateControls();
    updatePage();
    session?.redraw?.();
  }).observe(stage);

  function dispose() {
    stop();
    showOptions(false);
    showTempo(false);
    ready = false;
    navigation?.clear();
    updateControls();
    const old = session;
    flushSettings(old);
    syncStatus.textContent='';
    session = null;
    old?.controller.abort();
    old?.observer?.disconnect();
    clearTimeout(old?.redrawTimer);
    old?.renderTask?.cancel();
    old?.loadingTask?.destroy().catch(() => {});
    old?.wakeLock?.release().catch(() => {});
    for (const canvas of stage.querySelectorAll('canvas')) canvas.width=0;
    stage.replaceChildren();
    stage.style.removeProperty('--score-width');
    setContrast(false);
    resetZoom.textContent='너비 맞춤';
    zoomOut.disabled=zoomIn.disabled=false;
    pageCount.textContent='';
    if (old?.blobUrl) URL.revokeObjectURL(old.blobUrl);
  }

  function close() {
    dispose();
    viewer.classList.remove('open');
    document.body.classList.remove('score-viewer-open');
    if (document.fullscreenElement === viewer) document.exitFullscreen().catch(() => {});
  }

  function message(text) {
    const box = document.createElement('div');
    box.className = 'score-message';
    box.setAttribute('role', 'status');
    box.textContent = text;
    stage.replaceChildren(box);
    return box;
  }

  function showFallback(current) {
    if (session !== current) return;
    stop();
    ready = false;
    showOptions(false);
    current.sheets=null;
    current.redraw=null;
    clearTimeout(current.redrawTimer);
    navigation?.clear();
    updateControls();
    current.observer?.disconnect();
    const box = message(current.external
      ? '외부 링크에서 악보 파일을 불러오지 못했습니다.'
      : '악보 파일을 불러오지 못했습니다. 계정 연결과 파일을 확인해 주세요.');
    if (current.libraryChoices?.length) {
      const select = document.createElement('select');
      select.className = 'form-select';
      select.setAttribute('aria-label', '이 곡에 연결할 자료실 악보');
      select.add(new Option('자료실에서 악보 선택', ''));
      for (const file of current.libraryChoices) select.add(new Option(file.label, file.id));
      const connect = document.createElement('button');
      connect.className = 'score-viewer-button';
      connect.textContent = '이 곡에 연결하고 열기';
      connect.disabled = true;
      select.onchange = () => { connect.disabled = !select.value; };
      connect.onclick = () => current.onSelectLibrary(select.value);
      box.append(document.createElement('br'), select, ' ', connect);
    }
    if (current.url) {
      const original = document.createElement('a');
      original.href = current.url;
      original.target = '_blank';
      original.rel = 'noopener noreferrer';
      original.textContent = '원본 열기';
      box.append(document.createElement('br'), original, '　');
      const picker = document.createElement('input');
      picker.type = 'file';
      picker.accept = 'application/pdf,image/jpeg,image/png,image/webp';
      picker.hidden = true;
      const choose = document.createElement('button');
      choose.className = 'score-viewer-button';
      choose.textContent = '기기에서 악보 선택';
      choose.onclick = () => picker.click();
      picker.onchange = () => {
        const file = picker.files[0];
        if (file) open({title:current.title, pieceKey:current.pieceKey, fileName:file.name, mimeType:file.type, file});
      };
      box.append(choose, picker);
    }
  }

  async function displayPdf(current, source) {
    const pdfjs = await loadPdfEngine();
    if (session !== current) return;
    pdfjs.GlobalWorkerOptions.workerSrc = pdfBase + 'legacy/build/pdf.worker.min.mjs';
    current.loadingTask = pdfjs.getDocument({
      ...source, cMapUrl:pdfBase + 'cmaps/', cMapPacked:true,
      standardFontDataUrl:pdfBase + 'standard_fonts/', wasmUrl:pdfBase+'wasm/', iccUrl:pdfBase+'iccs/'
    });
    const pdf = await current.loadingTask.promise;
    if (session !== current) return;
    const first = await pdf.getPage(1);
    if (session !== current) return;
    const size = first.getViewport({scale:1});
    const pages = document.createDocumentFragment();
    const near = new Set();
    let rendering;
    const active=()=>session===current && current.sheets;
    const resolution = () => Math.min(2.5,Math.max(1.5,window.devicePixelRatio || 1));
    const desired = slot => Math.round(slot.clientWidth*resolution());
    function release(slot) {
      const canvas=slot.querySelector('canvas');
      if (canvas) { canvas.remove(); canvas.width=0; }
      delete slot.dataset.resolution;
    }
    function nextSlot() {
      const center=stage.scrollTop+stage.clientHeight/2;
      return Array.from(near)
        .filter(slot=>slot.clientWidth && Number(slot.dataset.resolution)!==desired(slot))
        .sort((a,b)=>Math.abs(a.offsetTop+a.clientHeight/2-center)-Math.abs(b.offsetTop+b.clientHeight/2-center))[0];
    }

    // Reserve every page's space, but only keep canvases around the viewport.
    async function drawQueue() {
        while (active()) {
          const slot=nextSlot();
          if (!slot) return;
          const page = await pdf.getPage(Number(slot.dataset.page));
          if (!active()) return;
          if (!near.has(slot)) continue;
          const natural = page.getViewport({scale:1});
          slot.style.aspectRatio = natural.width + ' / ' + natural.height;
          const width=desired(slot);
          // Bound the backing store even at maximum zoom on a high-DPI tablet.
          const scale = Math.min(width / natural.width,
            4096 / Math.max(natural.width, natural.height),
            Math.sqrt(6000000 / (natural.width * natural.height)));
          const viewport = page.getViewport({scale});
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.ceil(viewport.width));
          canvas.height = Math.max(1, Math.ceil(viewport.height));
          current.renderTask = page.render({canvas, viewport});
          await current.renderTask.promise;
          current.renderTask = null;
          page.cleanup();
          if (!active()) return;
          if (!near.has(slot)) { canvas.width=0; continue; }
          // Swap only when the new resolution is ready, keeping the old page visible.
          release(slot);
          slot.append(canvas);
          slot.dataset.resolution=String(width);
          if (!current.started) {
            current.started=true;
            current.settingsLoaded.then(()=>{
              if (!active()) return;
              current.view.restoreView();
              ready=true;
              updateControls();
              navigation?.scanPdf(pdf,current.prefs,()=>rendering);
            });
          }
          updateControls();
        }
    }
    function drawNearby() {
      if (rendering || !active()) return;
      rendering=drawQueue().catch(()=>showFallback(current)).finally(()=>{rendering=null;});
    }
    current.redraw=()=>{
      clearTimeout(current.redrawTimer);
      current.redrawTimer=setTimeout(drawNearby,120);
    };

    current.observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const slot = entry.target;
        if (entry.isIntersecting) near.add(slot);
        else { near.delete(slot); release(slot); }
      }
      void drawNearby();
    }, {root:stage, rootMargin:'60% 0px 100% 0px'});
    for (let n = 1; n <= pdf.numPages; n++) {
      const slot = document.createElement('div');
      slot.className = 'score-page';
      slot.style.aspectRatio = size.width + ' / ' + size.height;
      slot.dataset.page = n;
      slot.setAttribute('role', 'img');
      slot.setAttribute('aria-label', n + '쪽');
      pages.append(slot);
      current.observer.observe(slot);
    }
    stage.replaceChildren(pages);
    attachSheets(Array.from(stage.children));
    near.add(stage.firstElementChild);
    drawNearby();
  }

  async function open({title, pieceKey, imageKey, viewKey, fileName = '', mimeType = '', getUrl, getFile, file, external = false, libraryChoices, onSelectLibrary}) {
    dispose();
    const current = {title:title || '악보', controller:new AbortController(), external, libraryChoices, onSelectLibrary,zoom:100};
    session = current;
    current.status=new Map();
    current.pieceKey=pieceKey||'piece:'+(title||fileName);
    current.prefs=preferences(current,current.pieceKey);
    // A library file keeps its display settings when linked to a different piece.
    // Musical settings stay with the repertoire entry.
    const fileKey=viewKey || (imageKey ? 'file:'+imageKey : current.pieceKey);
    current.view=fileKey===current.pieceKey ? current.prefs : preferences(current,fileKey,true);
    current.settingsLoaded=Promise.all([current.prefs.loaded,current.view.loaded]);
    document.getElementById('scoreViewerTitle').textContent = current.title;
    viewer.classList.add('open');
    document.body.classList.add('score-viewer-open');
    document.documentElement.classList.remove('score-request-loading');
    message('악보를 여는 중…');
    stage.scrollTop = 0;
    if (mimeType==='application/pdf' || /\.pdf$/i.test(fileName)) {
      // Overlap loading PDF.js with the signed URL request. Never prefetch private scores.
      void loadPdfEngine().catch(()=>{});
    }
    navigator.wakeLock?.request('screen').then(lock => {
      if (session === current) current.wakeLock = lock;
      else lock.release().catch(() => {});
    }).catch(() => {});
    try {
      let blob = file || (getFile && await getFile());
      if (!blob) current.url = await getUrl();
      if (session !== current) return;
      const path = current.url ? new URL(current.url, location.href).pathname : fileName;
      if (external && !/\.(pdf|jpe?g|png|webp)$/i.test(path)) {
        const response = await fetch(current.url, {signal:current.controller.signal, credentials:'omit', referrerPolicy:'no-referrer'});
        mimeType = (response.headers.get('Content-Type') || '').split(';')[0].trim();
        if (!response.ok || !/^(application\/pdf|image\/(jpeg|png|webp))$/i.test(mimeType)) throw Error();
        blob = await response.blob();
        if (session !== current) return;
      }
      if (mimeType === 'application/pdf' || /\.pdf$/i.test(fileName || path)) {
        const source = blob ? {data:await blob.arrayBuffer()} : {url:current.url};
        if (session === current) await displayPdf(current, source);
      } else {
        const image = document.createElement('img');
        image.alt = current.title;
        image.decoding='async';
        image.onload = async () => {
          await current.settingsLoaded;
          if (session !== current) return;
          attachSheets([image]);
          current.view.restoreView();
          ready = true;
          updateControls();
          navigation?.scanImage(image,current.prefs,imageKey);
        };
        image.onerror = () => showFallback(current);
        if (!blob && !external) image.crossOrigin = 'anonymous';
        if (blob) current.blobUrl = URL.createObjectURL(blob);
        image.src = current.blobUrl || current.url;
        stage.replaceChildren(image);
      }
    } catch { showFallback(current); }
  }
  return {open, close, useMetronome};
})();
