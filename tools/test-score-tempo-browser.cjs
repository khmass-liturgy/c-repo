const fs=require('node:fs');
const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright');
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.EDGE_PATH,headless:true});
  try {
    const records=new Map([['A',{speed:12,navigation:{auto:true,marks:[]}}]]);
    for(const width of [820,390]) {
      const p=await browser.newPage({viewport:{width,height:800}});
      const errors=[];
      p.on('pageerror',e=>errors.push(e.message));
      await p.exposeFunction('prefs',async(key,changes)=>{
        if(changes) records.set(key,{...records.get(key),...changes});
        return records.get(key)||null;
      });
      await p.route('**/*',r=>{
        const u=new URL(r.request().url()),file=u.pathname.slice(1)||'index.html';
        if(u.hostname!=='test.invalid'||!['index.html','score-navigation.js','score-reader.js'].includes(file))return r.abort();
        return r.fulfill({body:fs.readFileSync(file),contentType:file==='index.html'?'text/html; charset=utf-8':'text/javascript; charset=utf-8'});
      });
      await p.goto('https://test.invalid/');
      await p.evaluate(()=>{
        // Local fixture with no credentials or network access.
        window.CRepoSupabase={user:()=>({id:'fixture'}),scorePreferences:(_,key,patch)=>window.prefs(key,patch)};
        document.documentElement.classList.remove('studio-locked');
        const canvas=document.createElement('canvas');
        canvas.width=500; canvas.height=2000;
        const src=canvas.toDataURL();
        window.openTest=key=>ScoreReader.open({title:'Test',pieceKey:key,fileName:'test.png',mimeType:'image/png',getUrl:()=>src});
        window.measure=()=>{
          let step;
          const original=window.requestAnimationFrame;
          window.requestAnimationFrame=fn=>{step=fn;return 123456;};
          scoreViewerStage.scrollTop=0;
          scoreScrollTouch.click();
          const now=performance.now();
          for(let n=0;n<=100;n++)step(now+n*20);
          scoreScrollToggle.click();
          window.requestAnimationFrame=original;
          return scoreViewerStage.scrollTop;
        };
      });
      async function open(key) {
        await p.evaluate(k=>openTest(k),key);
        await p.waitForFunction(()=>!scoreScrollSpeed.disabled,null,{timeout:4500});
      }
      await open('A');
      const tempo=()=>p.evaluate(()=>Number(scoreScrollSpeed.value));
      const measure=()=>p.evaluate(()=>measure());
      const layout=await p.evaluate(()=>[scoreViewer.scrollWidth<=innerWidth,scoreScrollSpeed.max,scoreScrollSpeed.min]);
      assert.deepEqual(layout,[true,'240','30']);
      if(width===820) {
        assert.equal(await tempo(),60);
        const slow=await measure();
        await p.evaluate(()=>{scoreScrollSpeed.value=120; scoreScrollSpeed.dispatchEvent(new Event('input'));});
        assert.equal(await p.evaluate(()=>Number(metronomeSlider.value)),120);
        const fast=await measure();
        assert.ok(Math.abs(slow-24)<=1 && Math.abs(fast-48)<=1);
        console.log({slow,fast});
        await p.click('#scoreTempoDown');
        assert.equal(await tempo(),119);
        await p.click('#scoreTempoUp');
        await p.click('#scoreTempoToggle');
        await p.fill('#scoreBpmInput','90');
        await p.fill('#scorePageBeats','96');
        await p.click('#scoreTempoForm button[type=submit]');
        assert.equal(await tempo(),90);
        await p.evaluate(()=>ScoreReader.close());
        await p.evaluate(()=>setMetronomeBpm(72));
        await open('B');
        assert.equal(await tempo(),72);
        await open('A');
      }
      assert.equal(await tempo(),90);
      const moved=await measure();
      assert.ok(Math.abs(moved-width*4*3/96)<2);
      await p.click('#scoreTempoToggle');
      assert.equal(await p.inputValue('#scorePageBeats'),'96');
      await p.click('#scoreMetroSound');
      await p.waitForFunction(()=>metronomeRunning);
      await p.click('#scoreMetroSound');
      assert.equal(await p.evaluate(()=>metronomeRunning),false);
      await p.evaluate(()=>ScoreReader.close());
      assert.deepEqual(errors,[]);
      console.log({width,moved});
      await p.close();
    }
    assert.equal(records.get('B').bpm,72);
    assert.equal(records.get('A').speed,12);
    assert.equal(records.get('A').navigation.auto,true);
    console.log('SCORE_TEMPO_BROWSER_OK');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
