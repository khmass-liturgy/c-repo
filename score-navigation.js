/* Local score analysis. Coordinates are fractions of each page, independent of zoom. */
window.ScoreNavigation = (() => {
  'use strict';
  const labels = {
    start:'𝄆 되돌이 시작', end:'𝄇 되돌이 끝', dc:'D.C. 다 카포', ds:'D.S. 달 세뇨',
    segno:'𝄋 세뇨', toCoda:'To Coda', coda:'𝄌 코다', fine:'Fine 끝'
  };

  function readStaff(canvas) {
    const {width:w, height:h} = canvas;
    const rgba = canvas.getContext('2d').getImageData(0, 0, w, h).data;
    const gray = new Uint8Array(w*h);
    for (let i=0;i<gray.length;i++) gray[i]=rgba[4*i+1];

    const groups = [];
    // Local projections recover staves that tilt or fade across a scanned page.
    const step=Math.max(1,Math.floor(w/8));
    for (let k=-1;k<7;k++) {
      const left=k<0?0:k*step, right=k<0||k===6?w:left+2*step;
      const lines=[];
      let last=-2;
      for (let y=0;y<h;y++) {
        let count=0;
        for (let x=left;x<right;x++) if (gray[y*w+x]<207) count++;
        if (count<(right-left)*(k<0 ? .32 : .54)) continue;
        if (y>last+1) lines.push({top:y});
        lines.at(-1).y=(lines.at(-1).top+y)/2;
        last=y;
      }
      for (let i=0;i+4<lines.length;i++) {
        const top=lines[i].y, gap=(lines[i+4].y-top)/4;
        const aligned=n=>Math.abs(lines[i+n]?.y-top-n*gap)<=Math.max(1.2,gap*.13);
        if (gap<4 || gap>w/26 || ![1,2,3].every(aligned)) continue;
        if (aligned(5)) { i+=5; continue; } // Six-line tablature
        i+=4;
        const mid=top+2*gap;
        let group=groups.find(g=>Math.abs(g.mid-mid)<gap*1.2);
        if (!group) {
          group={mid,marks:[]};
          groups.push(group);
        }
        const add=(type,x)=>{
          if (!group.marks.some(m=>m.type===type && Math.abs(m.x*w-x)<gap*1.5))
            group.marks.push({type,x:x/w,y:group.mid/h});
        };
        scanBars(gray,w,left,right,top,gap,add);
      }
    }
    groups.sort((a,b)=>a.mid-b.mid);
    return {staff:groups.map(g=>g.mid/h),marks:groups.flatMap(g=>g.marks.sort((a,b)=>a.x-b.x))};
  }

  function scanBars(gray,w,left,right,top,gap,add) {
    const at=(x,t)=>gray[Math.round(top+t*gap)*w+x];
    // A bar crosses all four spaces. Allow a few faint pixels in a scanned rule.
    const columns=new Uint8Array(w);
    const samples=[.28,.5,.72,1.28,1.5,1.72,2.28,2.5,2.72,3.28,3.5,3.72];
    for (let x=left;x<right;x++) {
      let dark=0, sum=0;
      for (const t of samples) {
        const v=at(x,t);
        if (v<198) dark++;
        sum+=v;
      }
      if (dark>=10) columns[x]=sum<12*160?2:1;
    }

    // Search outwards from each heavy rule, independently on both sides.
    // Dot centres can be offset from the staff by the thickness of a scan line.
    function findPair(edge,dir) {
      let thin=0;
      for (let d=1;d<=gap*2.1;d++) {
        const x=edge+dir*d;
        if (x<left || x>=right) break;
        if (columns[x]) { thin=d; continue; }
        if (d<gap*.45 || !thin) continue;
        const dot=(x,t)=>{
          const center=Math.min(at(x,t),at(x,t-.10),at(x,t+.10));
          const above=Math.max(at(x,t-.29),at(x,t-.36));
          const below=Math.max(at(x,t+.29),at(x,t+.36));
          return center<169 && Math.min(above,below)-center>46;
        };
        const pair=x=>!columns[x] && at(x,.5)>160 && at(x,3.5)>160 &&
          [0,-.13,.13].some(dy=>dot(x,1.5+dy) && dot(x,2.5+dy));
        if (!pair(x)) continue;
        let width=1;
        while (width<=gap*.65 && pair(x+dir*width)) width++;
        if (width<Math.max(2,gap*.14) || width>gap*.65) continue;
        const center=x+dir*Math.floor(width/2);
        const outside=center+dir*Math.round(gap*.48);
        if (at(outside,1.5)<163 || at(outside,2.5)<163) continue;
        const distance=Math.abs(center-edge);
        if (distance>gap*1.52 || distance-thin<gap*.29 || distance-thin>gap*.9) continue;
        if (at(center,-.28)<155 && at(center,4.28)<155) continue;
        add(dir<0?'end':'start',center);
        break;
      }
    }
    for (let x=left;x<right;x++) {
      if (columns[x]!==2) continue;
      const start=x;
      while (columns[x+1]===2) x++;
      const width=x-start+1;
      if (width<Math.max(2,gap*.28) || width>gap*.95) continue;
      const mid=Math.round((x+start)/2);
      if (at(mid,-.28)<160 || at(mid,4.28)<160) continue;
      findPair(start,-1);
      findPair(x,1);
    }
  }

  function readText(items, viewport, staff) {
    const marks = [], rows = [];
    for (const item of items) {
      if (!item.str?.trim()) continue;
      const [left,base] = viewport.convertToViewportPoint(item.transform[4],item.transform[5]);
      const x = left/viewport.width, y = base/viewport.height;
      const str = item.str.normalize('NFKC').trim();
      const previous = rows.at(-1);
      if (previous && Math.abs(previous.y-y)<.003 && x >= previous.right-.004 && x-previous.right<.022 &&
          /^[A-Za-z.\s]+$/.test(str) && /^[A-Za-z.\s]+$/.test(previous.str)) {
        previous.str += ' '+str;
        previous.right = x + item.width/viewport.width;
      } else rows.push({str,x,y,right:x+item.width/viewport.width});
    }
    for (const {str,x,y} of rows) {
      const key = str.toLowerCase().replace(/[\s.,:()-]/g,'');
      let type;
      if (/^(dc|dacapo)(al|a|con|senza|$)/.test(key)) type = 'dc';
      else if (/^(ds|dalsegno)(al|a|con|senza|$)/.test(key)) type = 'ds';
      else if (/^(to|al|alla)cod[ae]$/.test(key)) type = 'toCoda';
      else if (key === 'fine') type = 'fine';
      else if (/^(segno|𝄋|\ue047|\ue048|\$)$/.test(key)) type = 'segno';
      else if (/^(coda|𝄌|\ue049|\ue04a|ø|þ)$/.test(key)) type = 'coda';
      else if (/^(𝄆|\ue040)$/.test(key)) type = 'start';
      else if (/^(𝄇|\ue041)$/.test(key)) type = 'end';
      else if (/^(𝄇𝄆|\ue042)$/.test(key)) type = 'both';
      if (!type) continue;
      const nearest = staff.reduce((a,b) => Math.abs(b-y)<Math.abs(a-y)?b:a, Infinity);
      for (const kind of type==='both'?['end','start']:[type]) {
        marks.push({type:kind,x,y:Math.abs(nearest-y)<.08?nearest:y,
          until:/^(dc|ds)$/.test(type) ? (key.includes('coda')?'coda':key.includes('fine')?'fine':'') : ''});
      }
    }
    return marks;
  }

  // Repeat endings take precedence over a D.C./D.S. printed at the same bar.
  function routes(marks,systems) {
    const result = [], starts = [];
    const codas = marks.filter(m=>m.type==='coda');
    let segno, lastEnd;
    for (const m of marks) {
      let target;
      switch (m.type) {
        case 'start': starts.push(m); break;
        case 'segno': segno=m; break;
        case 'end': {
          const first=systems[m.p]?.[0];
          // In a collection an implicit repeat can open a new movement.
          // Never skip back across unrelated pages from its first system.
          const opening=m.p>0 && first!==undefined && Math.abs(first-m.y)<.025;
          target=starts.pop() || (opening ? {p:m.p,y:first,x:.06,type:'start'} : lastEnd) || {p:0,y:0};
          lastEnd=m;
          break;
        }
        case 'ds': target=segno; break;
        case 'dc': target={p:0,y:0}; break;
        case 'toCoda': target=codas.find(c=>marks.indexOf(c)>marks.indexOf(m)); break;
        case 'coda': if (codas.length===2 && codas[0]===m && !marks.some(a=>a.type==='toCoda')) {
          result.push({m:{...m,type:'toCoda'},target:codas[1]});
        } break;
        case 'fine': result.push({m}); break;
      }
      if (target) result.push({m,target});
    }
    return result.sort((a,b)=>a.m.p-b.m.p || a.m.y-b.m.y ||
      (a.m.type==='end' ? -1 : 0)-(b.m.type==='end' ? -1 : 0) || a.m.x-b.m.x);
  }

  // Approximate progress across a system from its spacing to the next system.
  // Two repeats on one staff must have distinct trigger and return positions.
  function progress(m,staff) {
    if (!['start','end'].includes(m.type)) return 0;
    const next=staff?.find(y=>y>m.y+.035);
    const span=Math.min(.14,next ? next-m.y : .11);
    return span*(Math.min(1,Math.max(0,(m.x-.06)/.88))-.5);
  }

  function create(stage, stop, refresh) {
    const el = name => document.getElementById('scoreRepeat'+name);
    const panel=el('Panel'), button=el('Toggle'), auto=el('Auto'), type=el('Type');
    const workspace = stage.parentElement;
    for (const [key,label] of Object.entries(labels)) type.add(new Option(label,key));
    let pages=[], systems=[], detected=[], marks=[], plan=[], key, pending, noticeTimer, job;
    let highlight, highlightTimer;
    function removeHighlight() {
      clearTimeout(highlightTimer);
      highlight?.remove();
      highlight=null;
    }
    function pointTo(m) {
      removeHighlight();
      if (!m.type || !pages[m.p]) return;
      highlight=document.createElement('div');
      highlight.className='score-repeat-point';
      highlight.setAttribute('aria-hidden','true');
      highlight.style.left=(pages[m.p].offsetLeft+pages[m.p].clientWidth*m.x)+'px';
      highlight.style.top=position(m)+'px';
      stage.append(highlight);
      highlightTimer=setTimeout(removeHighlight,2900);
    }
    let used = new Set(), returning = null, scanning = false, incomplete = false;
    let automatic = true;
    // Keep only detected geometry, never PDFs, score images or manual edits.
    // The owner's session is torn down with the page on sign-out.
    const analysisCache=new Map();
    const reset = () => { used.clear(); returning=null; };
    function notice(text, permanent=false) {
      clearTimeout(noticeTimer);
      el('Notice').textContent=text;
      if (!permanent) noticeTimer=setTimeout(()=>el('Notice').textContent='',2300);
    }
    function hide() {
      panel.hidden=true;
      button.setAttribute('aria-expanded','false');
      pending=null;
      workspace.classList.remove('marking');
      notice('');
    }
    function show() {
      stop();
      hide();
      panel.hidden=false;
      button.setAttribute('aria-expanded','true');
    }
    function clear() {
      hide();
      reset();
      job?.task?.cancel();
      job=null;
      removeHighlight();
      pages=[]; systems=[]; detected=[]; marks=[]; plan=[];
      key=null;
      button.disabled=true;
      button.textContent='반복 기호';
      stage.style.removeProperty('--score-tail');
      el('List').replaceChildren();
    }
    // In portrait a whole page can fit on screen. Keep even the first system
    // below the trigger until the player has scrolled to it.
    const cue = () => Math.min(stage.clientHeight*.33, (pages[0]?.clientHeight || 0)*
      Math.min(.27,Math.max(.06,(systems[0]?.[0] ?? .35)-.075)));
    const offset = m => progress(m,systems[m.p]);
    function trigger(m) {
      // D.C. and D.S. printed above the same final bar follow the repeat.
      if (!['dc','ds'].includes(m.type)) return m.y+offset(m);
      const end=plan.findLast(r=>r.m.type==='end' && r.m.p===m.p && r.m.y===m.y);
      return m.y+(end ? Math.max(0,offset(end.m)) : 0);
    }
    function layout() {
      const last=pages.at(-1);
      const end=plan.filter(r=>r.m.p===pages.length-1).reduce((max,r)=>Math.max(max,r.trigger),0);
      const tail=auto.checked && end ?
        Math.max(0, Math.ceil(stage.clientHeight-cue()-(1-end)*last.clientHeight)+6) : 0;
      stage.style.setProperty('--score-tail',tail+'px');
      refresh();
    }
    new ResizeObserver(layout).observe(stage);
    function position(m,y=m.y) {
      const page=pages[m.p].getBoundingClientRect();
      return page.top-stage.getBoundingClientRect().top+stage.scrollTop+page.height*y;
    }
    function go(m, backward=false) {
      // Keep the new system at the reading line, even for short repeats in portrait.
      stage.scrollTop=Math.max(0,position(m,backward ? m.y+offset(m) : m.y)-cue()*(backward?1:.52));
      pointTo(m);
    }
    function advance(before) {
      if (!auto.checked || !plan.length) return;
      const top=stage.scrollTop;
      for (const r of plan) {
        const {m,target}=r;
        if (used.has(r) && returning!==m) continue;
        const at=Math.max(1,Math.round(position(m,r.trigger)-cue()));
        if (at<=before || at>top) continue;
        if (m.type==='fine' || returning===m) {
          if (m.type==='fine' && (!returning || returning.until==='coda')) continue;
          used.add(r);
          notice(m.type==='fine'?'Fine · 연주 끝':'반복 종료');
          returning=null;
          return 'fine';
        }
        if (m.type==='toCoda') {
          if (!returning || returning.until==='fine') continue;
          returning=null;
        } else if (returning) continue;
        else if (m.type==='ds' || m.type==='dc') returning=m;
        used.add(r);
        go(target,m.type!=='toCoda');
        notice(labels[m.type]+' → '+(target.type==='segno'?'세뇨':target.type==='coda'?'코다':target.y===0?'처음':(target.p+1)+'쪽'));
        return;
      }
    }
    function save() {
      if (!key) return;
      job.prefs.saveNavigation(key,{marks,automatic,auto:auto.checked});
    }
    function render() {
      marks.sort((a,b)=>a.p-b.p || a.y-b.y || a.x-b.x);
      plan=routes(marks,systems);
      for (const r of plan) r.trigger=trigger(r.m);
      reset();
      layout();
      button.textContent=scanning?'분석 중…':'반복 기호'+(marks.length?' '+marks.length:'');
      const list=el('List');
      list.replaceChildren();
      const missing=marks.some(m=>['ds','toCoda'].includes(m.type) && !plan.some(r=>r.m===m)) ||
        (marks.some(m=>m.until==='coda') && !plan.some(r=>r.m.type==='toCoda'));
      el('Status').textContent=(scanning?'악보 분석 중…':incomplete?'일부 기호 분석을 마치지 못했습니다. ':
        marks.length?'기호 '+marks.length+'개 · 해당 줄이 화면 상단에 가까워지면 이동합니다.':'인식된 기호가 없습니다. 위치를 직접 지정하세요.')+
        (missing?' 세뇨 또는 코다 도착점을 확인하세요.':'');
      for (const name of ['Add','Restore']) el(name).disabled=scanning;
      for (const m of marks) {
        const row=document.createElement('div');
        row.className='score-repeat-row';
        const jump=document.createElement('button'), del=document.createElement('button');
        jump.type=del.type='button';
        jump.className=del.className='score-viewer-button';
        const line=systems[m.p]?.findIndex(y=>Math.abs(m.y-y)<.025) ?? -1;
        const location=line<0 ? Math.round(m.y*100)+'%' : (line+1)+'줄';
        jump.textContent=(m.p+1)+'쪽 '+location+' · '+labels[m.type]+(m.until==='fine'?' al Fine':m.until==='coda'?' al Coda':'')+
          (['start','end'].includes(m.type)?' ('+Math.round(m.x*100)+'%)':'');
        jump.onclick=()=>{ hide(); go(m); reset(); };
        del.textContent='삭제';
        del.setAttribute('aria-label',jump.textContent+' 삭제');
        del.onclick=()=>{ automatic=false; marks=marks.filter(v=>v!==m); render(); save(); };
        row.append(jump,del);
        list.append(row);
      }
    }

    button.onclick=()=>panel.hidden?show():hide();
    el('Close').onclick=hide;
    el('Reset').onclick=()=>{ hide(); reset(); stage.scrollTop=0; document.getElementById('scoreScrollToggle').click(); };
    el('Restore').onclick=()=>{ automatic=true; marks=detected.slice(); render(); save(); };
    auto.onchange=()=>{ reset(); layout(); if (!scanning) save(); };
    el('Add').onclick=()=>{
      hide();
      pending=type.value;
      workspace.classList.add('marking');
      notice(labels[pending]+' 위치를 누르세요 · 반복 기호로 취소',true);
    };
    stage.addEventListener('click', e=>{
      if (!pending) return;
      const p=pages.findIndex(page=>page.contains(e.target));
      if (p<0) return;
      const rect=pages[p].getBoundingClientRect();
      const y=(e.clientY-rect.top)/rect.height;
      const line=systems[p]?.find(v=>Math.abs(v-y)<.025);
      automatic=false;
      marks.push({p,type:pending,x:(e.clientX-rect.left)/rect.width,y:line ?? y});
      show(); render(); save();
    });
    function begin() {
      pages=Array.from(stage.children);
      job={};
      scanning=true;
      incomplete=false;
      button.disabled=false;
      auto.checked=true;
      auto.disabled=true;
      render();
      return job;
    }
    function finish(id,legacyId=id) {
      scanning=false;
      auto.disabled=false;
      key=id;
      marks=detected.slice();
      automatic=true;
      try {
        const saved=job.prefs.readNavigation(key,legacyId,incomplete?null:detected);
        if (saved) auto.checked=saved.auto!==false;
        if (saved && (!saved.automatic || incomplete || !marks.length) && Array.isArray(saved.marks) &&
            saved.marks.every(m=>m && Number.isInteger(m.p) && pages[m.p] && Number.isFinite(m.x) && Number.isFinite(m.y) &&
            Object.hasOwn(labels,m.type) && m.y>=0 && m.y<=1 && m.x>=0 && m.x<=1)) {
          marks=saved.marks;
          automatic=!!saved.automatic;
        }
      } catch {}
      render();
    }
    async function scanPdf(pdf,prefs,displayWork) {
      const current=begin();
      current.prefs=prefs;
      const id=pdf.fingerprints[0];
      const cacheKey=id && JSON.stringify([pdf.fingerprints,pdf.numPages]);
      const cached=cacheKey && analysisCache.get(cacheKey);
      if (cached) {
        systems=cached.systems;
        detected=cached.detected;
        finish(id);
        return;
      }
      for (let p=0;p<pages.length;p++) {
        // Defer recognition until the visible page and its neighbours are painted.
        await new Promise(resolve=>setTimeout(resolve,30));
        await displayWork?.();
        if (job!==current) return;
        const canvas=document.createElement('canvas');
        try {
          const page=await pdf.getPage(p+1);
          if (job!==current) return;
          const size=page.getViewport({scale:1});
          const viewport=page.getViewport({scale:Math.min(1280/size.width,2200/size.height)});
          canvas.width=Math.ceil(viewport.width);
          canvas.height=Math.ceil(viewport.height);
          const visible=pages[p].querySelector('canvas');
          const ctx=canvas.getContext('2d',{willReadFrequently:true});
          if (visible && visible.width>=canvas.width && visible.height>=canvas.height) {
            ctx.drawImage(visible,0,0,canvas.width,canvas.height);
          } else {
            current.task=page.render({canvasContext:ctx,viewport});
            await current.task.promise;
            current.task=null;
          }
          if (job!==current) return;
          const {marks,staff}=readStaff(canvas);
          systems[p]=staff;
          const content=await page.getTextContent();
          if (job!==current) return;
          for (const m of readText(content.items,size,staff)) {
            if (!marks.some(a=>m.type===a.type && Math.abs(a.y-m.y)<.015 && Math.abs(a.x-m.x)<.035)) marks.push(m);
          }
          detected.push(...marks.map(m=>({...m,p})));
          page.cleanup();
        } catch { if (job!==current) return; incomplete=true; }
        finally { canvas.width=0; }
      }
      if (!incomplete && cacheKey) {
        if (analysisCache.size>=12) analysisCache.delete(analysisCache.keys().next().value);
        analysisCache.set(cacheKey,{systems,detected});
      }
      finish(id);
    }
    function scanImage(image,prefs,imageKey) {
      begin().prefs=prefs;
      let id=imageKey;
      try {
        const canvas=document.createElement('canvas');
        const scale=Math.min(1280/image.naturalWidth,2200/image.naturalHeight);
        canvas.width=image.naturalWidth*scale;
        canvas.height=image.naturalHeight*scale;
        const ctx=canvas.getContext('2d');
        ctx.fillStyle='white'; ctx.fillRect(0,0,canvas.width,canvas.height);
        ctx.drawImage(image,0,0,canvas.width,canvas.height);
        const result=readStaff(canvas);
        systems[0]=result.staff;
        detected=result.marks.map(m=>({...m,p:0}));
        const data=ctx.getImageData(0,0,canvas.width,canvas.height).data;
        let hash=2166136261;
        for (let i=1;i<data.length;i+=4) hash=Math.imul(hash^data[i],16777619);
        id='image-'+hash;
      } catch { incomplete=true; }
      finish(imageKey || id,id);
    }
    return {clear,hide,reset,advance,scanPdf,scanImage};
  }
  return {create};
})();
