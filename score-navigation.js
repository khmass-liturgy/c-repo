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
    const ink = new Uint8Array(w * h);
    const lines = [];
    let last = -2;
    for (let y = 0; y < h; y++) {
      let count = 0;
      for (let i = y*w; i < (y+1)*w; i++) {
        const gray = rgba[i*4+1];
        if (gray < 206) count++;
        if (gray < 152) ink[i] = 1;
      }
      if (count < w * .32) continue;
      if (y > last+1) lines.push({top:y});
      lines.at(-1).y = (lines.at(-1).top+y)/2;
      last = y;
    }

    const staff = [], marks = [];
    for (let i = 0; i+4 < lines.length; i++) {
      const top = lines[i].y, gap = (lines[i+4].y-top)/4;
      const aligned = n => Math.abs(lines[i+n]?.y - top - n*gap) <= Math.max(1.2,gap*.11);
      if (gap < 4 || gap > w/26 || ![1,2,3].every(aligned)) continue;
      if (aligned(5)) { i += 5; continue; } // Six-line tablature duplicates the music.
      i += 4;
      const y = (top + 2*gap)/h;
      staff.push(y);
      const at = (x, offset) => ink[Math.round(top + offset*gap)*w+x];
      const bar = x => [0.3,0.6,1.3,1.6,2.3,2.6,3.3,3.6].every(t => at(x,t));
      const dots = x => [1.5,2.5].every(t =>
        (at(x,t) || at(x,t-.09) || at(x,t+.09)) &&
        (!at(x,t-.33) || !at(x,t-.37)) && (!at(x,t+.33) || !at(x,t+.37)));
      // Paired dots in the two middle spaces, a thin rule, then a heavier bar.
      for (let x = Math.ceil(2*gap); x < w-2*gap; x++) {
        if (!dots(x) || at(x,.5) || at(x,3.5)) continue;
        const start = x;
        while (x+1 < w && dots(x+1)) x++;
        if (x-start+1 < gap*.15 || x-start+1 > gap*.62) continue;
        const center = Math.round((x+start)/2);
        for (const dir of [-1,1]) {
          const pos = d => center+dir*d;
          if (at(pos(-Math.round(.45*gap)),1.5) || at(pos(-Math.round(.45*gap)),2.5)) continue;
          let d = Math.round(gap*.32);
          while (d < gap*.92 && !bar(pos(d))) d++;
          if (d >= gap*.92) continue;
          while (d < gap*1.2 && bar(pos(d))) d++;
          while (d < gap*1.65 && !bar(pos(d))) d++;
          const heavy = d;
          while (d < gap*2 && bar(pos(d))) d++;
          if (d-heavy >= gap*.23) marks.push({type:dir===1?'end':'start', x:center/w, y});
        }
      }
    }
    return {staff, marks};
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
      if (!type) continue;
      const nearest = staff.reduce((a,b) => Math.abs(b-y)<Math.abs(a-y)?b:a, Infinity);
      marks.push({type,x,y:Math.abs(nearest-y)<.08?nearest:y,
        until:/^(dc|ds)$/.test(type) ? (key.includes('coda')?'coda':key.includes('fine')?'fine':'') : ''});
    }
    return marks;
  }

  // Repeat endings take precedence over a D.C./D.S. printed at the same bar.
  function routes(marks) {
    const result = [], starts = [];
    const codas = marks.filter(m=>m.type==='coda');
    let segno, lastEnd;
    for (const m of marks) {
      let target;
      switch (m.type) {
        case 'start': starts.push(m); break;
        case 'segno': segno=m; break;
        case 'end': target=starts.pop() || lastEnd || {p:0,y:0}; lastEnd=m; break;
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
    return result.sort((a,b)=>a.m.p-b.m.p || a.m.y-b.m.y || (a.m.type==='end'?-1:0)-(b.m.type==='end'?-1:0));
  }

  function create(stage, stop, refresh) {
    const el = name => document.getElementById('scoreRepeat'+name);
    const panel=el('Panel'), button=el('Toggle'), auto=el('Auto'), type=el('Type');
    const workspace = stage.parentElement;
    for (const [key,label] of Object.entries(labels)) type.add(new Option(label,key));
    let pages=[], detected=[], marks=[], plan=[], key, pending, noticeTimer, job;
    let used = new Set(), returning = null, scanning = false, incomplete = false;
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
      pages=[]; detected=[]; marks=[]; plan=[];
      key=null;
      button.disabled=true;
      button.textContent='반복 기호';
      stage.style.removeProperty('--score-tail');
      el('List').replaceChildren();
    }
    // In portrait a whole page can fit on screen. Keep even the first system
    // below the trigger until the player has scrolled to it.
    const cue = () => Math.min(stage.clientHeight*.33, (pages[0]?.clientHeight || 0)*.27);
    function layout() {
      const last=plan.at(-1)?.m;
      const tail=auto.checked && last && last.p===pages.length-1 ?
        Math.max(0, Math.ceil(stage.clientHeight-cue()-(1-last.y)*pages[last.p].clientHeight)+4) : 0;
      stage.style.setProperty('--score-tail',tail+'px');
      refresh();
    }
    new ResizeObserver(layout).observe(stage);
    function position(m) {
      const page=pages[m.p].getBoundingClientRect();
      return page.top-stage.getBoundingClientRect().top+stage.scrollTop+page.height*m.y;
    }
    function go(m, backward=false) {
      // Keep the new system at the reading line, even for short repeats in portrait.
      stage.scrollTop=Math.max(0,position(m)-cue()*(backward?1:.52));
    }
    function advance(before) {
      if (!auto.checked || !plan.length) return;
      const top=stage.scrollTop;
      for (const r of plan) {
        const {m,target}=r;
        if (used.has(r) && returning!==m) continue;
        const at=Math.max(1,Math.round(position(m)-cue()));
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
      try { localStorage.setItem(key,JSON.stringify({marks,auto:auto.checked})); }
      catch { notice('이 기기에 변경 사항을 저장하지 못했습니다.'); }
    }
    function render() {
      marks.sort((a,b)=>a.p-b.p || a.y-b.y || a.x-b.x);
      plan=routes(marks);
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
        jump.textContent=(m.p+1)+'쪽 '+Math.round(m.y*100)+'% · '+labels[m.type]+(m.until==='fine'?' al Fine':m.until==='coda'?' al Coda':'');
        jump.onclick=()=>{ hide(); go(m); reset(); };
        del.textContent='삭제';
        del.setAttribute('aria-label',jump.textContent+' 삭제');
        del.onclick=()=>{ marks=marks.filter(v=>v!==m); render(); save(); };
        row.append(jump,del);
        list.append(row);
      }
    }

    button.onclick=()=>panel.hidden?show():hide();
    el('Close').onclick=hide;
    el('Reset').onclick=()=>{ hide(); reset(); stage.scrollTop=0; document.getElementById('scoreScrollToggle').click(); };
    el('Restore').onclick=()=>{ marks=detected.slice(); render(); save(); };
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
      marks.push({p,type:pending,x:(e.clientX-rect.left)/rect.width,y:(e.clientY-rect.top)/rect.height});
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
    function finish(id) {
      scanning=false;
      auto.disabled=false;
      key=id && 'score-routes-v1:'+id;
      marks=detected.slice();
      try {
        const saved=key && JSON.parse(localStorage.getItem(key));
        if (saved && Array.isArray(saved.marks) && saved.marks.every(m=>pages[m.p] &&
            Object.hasOwn(labels,m.type) && m.y>=0 && m.y<=1 && m.x>=0 && m.x<=1)) {
          marks=saved.marks;
          auto.checked=saved.auto!==false;
        }
      } catch {}
      render();
    }
    async function scanPdf(pdf) {
      const current=begin();
      for (let p=0;p<pages.length;p++) {
        await new Promise(resolve=>setTimeout(resolve,30));
        if (job!==current) return;
        const canvas=document.createElement('canvas');
        try {
          const page=await pdf.getPage(p+1);
          if (job!==current) return;
          const size=page.getViewport({scale:1});
          const viewport=page.getViewport({scale:Math.min(1280/size.width,2200/size.height)});
          canvas.width=Math.ceil(viewport.width);
          canvas.height=Math.ceil(viewport.height);
          current.task=page.render({canvasContext:canvas.getContext('2d',{willReadFrequently:true}),viewport});
          await current.task.promise;
          current.task=null;
          if (job!==current) return;
          const {marks,staff}=readStaff(canvas);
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
      finish(pdf.fingerprints[0]);
    }
    function scanImage(image) {
      begin();
      let id;
      try {
        const canvas=document.createElement('canvas');
        const scale=Math.min(1280/image.naturalWidth,2200/image.naturalHeight);
        canvas.width=image.naturalWidth*scale;
        canvas.height=image.naturalHeight*scale;
        const ctx=canvas.getContext('2d');
        ctx.fillStyle='white'; ctx.fillRect(0,0,canvas.width,canvas.height);
        ctx.drawImage(image,0,0,canvas.width,canvas.height);
        const result=readStaff(canvas);
        detected=result.marks.map(m=>({...m,p:0}));
        const data=ctx.getImageData(0,0,canvas.width,canvas.height).data;
        let hash=2166136261;
        for (let i=1;i<data.length;i+=4) hash=Math.imul(hash^data[i],16777619);
        id='image-'+hash;
      } catch { incomplete=true; }
      finish(id);
    }
    return {clear,hide,reset,advance,scanPdf,scanImage};
  }
  return {create};
})();
