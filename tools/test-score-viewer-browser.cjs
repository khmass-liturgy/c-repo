// Run with Playwright and a Chromium browser. Only PDF.js assets use the network.
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright');
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.EDGE_PATH,headless:true});
  try {
    const p=await browser.newPage({viewport:{width:820,height:1000},deviceScaleFactor:2});
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.setDefaultTimeout(15000);
    const image=await p.evaluate(()=>{
      const c=document.createElement('canvas');
      c.width=1280; c.height=1720;
      const ctx=c.getContext('2d');
      ctx.fillStyle='#eee9df'; ctx.fillRect(0,0,c.width,c.height);
      ctx.fillStyle='#595959';
      for(let y=90;y<1700;y+=200){
        for(let i=0;i<5;i++)ctx.fillRect(75,y+i*16,1130,2);
        for(let i=0;i<5;i++)ctx.fillRect(75+282*i,y,3,66);
        for(let i=0;i<16;i++){
          const x=110+i*70,h=y+8*(i%6);
          ctx.beginPath();ctx.ellipse(x,h+8,11,7,-.3,0,2*Math.PI);ctx.fill();
          ctx.fillRect(x+9,h-42,2,49);
        }
      }
      return c.toDataURL();
    });
    await p.setContent('<style>@page{margin:0;size:640px 860px}body{margin:0}img{display:block;width:100%;break-after:page}</style>'+('<img src="'+image+'">').repeat(8));
    const pdf=await p.pdf({preferCSSPageSize:true,printBackground:true});
    await p.route('**/*',r=>{
      const u=new URL(r.request().url()),file=u.pathname.slice(1)||'index.html';
      if(u.hostname==='cdn.jsdelivr.net'&&u.pathname.startsWith('/npm/pdfjs-dist@'))return r.continue();
      if(u.hostname!=='test.invalid')return r.abort();
      if(file==='test.pdf')return r.fulfill({body:pdf,contentType:'application/pdf'});
      if(!['index.html','score-navigation.js','score-reader.js'].includes(file))return r.abort();
      return r.fulfill({body:fs.readFileSync(file),contentType:file==='index.html'?'text/html; charset=utf-8':'text/javascript; charset=utf-8'});
    });
    const records=new Map();
    await p.exposeFunction('mockPrefs',async (key,patch)=>{
      if (patch) {
        await new Promise(resolve=>setTimeout(resolve,40));
        records.set(key,{...records.get(key),...patch});
      }
      return records.get(key)||null;
    });
    await p.goto('https://test.invalid/');
    await p.evaluate(()=>{
      window.CRepoSupabase={user:()=>({id:'fixture'}),scorePreferences:(_,key,patch)=>mockPrefs(key,patch)};
      document.documentElement.classList.remove('studio-locked');
      window.openPdf=(pieceKey='piece:A')=>ScoreReader.open({title:'Score test',pieceKey,imageKey:'test.pdf',
        fileName:'test.pdf',mimeType:'application/pdf',getUrl:()=>location.origin+'/test.pdf'});
    });
    await p.evaluate(()=>openPdf());
    await p.waitForFunction(()=>!scoreViewToggle.disabled && scorePages.textContent==='1/8');
    const first=await p.evaluate(()=>document.querySelector('.score-page canvas').width);
    assert.ok(first>=1500);
    await p.click('#scoreViewToggle');
    await p.click('#scoreContrast');
    await p.click('#scoreZoomIn');
    await p.waitForFunction(w=>document.querySelector('.score-page canvas')?.width>w,first);
    assert.match(await p.evaluate(()=>getComputedStyle(document.querySelector('.score-page canvas')).filter),/contrast/);
    await p.click('#scoreZoomReset');
    await p.fill('#scorePageNumber','6');
    await p.click('#scorePageForm button');
    await p.waitForFunction(()=>scorePages.textContent==='6/8' && document.querySelector('[data-page="6"] canvas'));
    await p.waitForFunction(()=>!scoreRepeatAdd.disabled);
    assert.ok(await p.evaluate(()=>!scoreRepeatStatus.textContent.includes('마치지 못')));
    assert.ok(await p.locator('.score-page canvas').count()<6);
    await p.setViewportSize({width:390,height:720});
    await p.waitForFunction(()=>[...document.querySelectorAll('.score-page canvas')].some(c=>c.width<=800));
    assert.equal(await p.textContent('#scorePages'),'6/8');
    await p.click('#scoreViewToggle');
    await p.evaluate(()=>{
      scoreZoomIn.click();
      scoreZoomIn.click();
      ScoreReader.close();
    });
    await p.evaluate(()=>openPdf('file:test.pdf'));
    await p.waitForFunction(()=>!scoreViewToggle.disabled);
    assert.equal(await p.textContent('#scoreZoomReset'),'150%');
    assert.equal(await p.getAttribute('#scoreContrast','aria-pressed'),'true');
    assert.equal(records.get('file:test.pdf').zoom_percent,150);
    assert.equal(records.get('file:test.pdf').high_contrast,true);
    assert.equal(records.get('piece:A').zoom_percent,undefined);
    assert.equal(await p.evaluate(()=>scoreRepeatAdd.disabled),false,'Repeat analysis reused on reopening');
    await p.evaluate(()=>ScoreReader.close());
    await p.evaluate(src=>{
      window.openScan=()=>ScoreReader.open({title:'Scan test',pieceKey:'piece:A',imageKey:'scan.png',fileName:'scan.png',getUrl:()=>src});
      return openScan();
    },image);
    await p.click('#scoreViewToggle');
    assert.equal(await p.textContent('#scoreZoomReset'),'너비 맞춤');
    assert.equal(await p.getAttribute('#scoreContrast','aria-pressed'),'false');
    await p.click('#scoreZoomIn');
    await p.click('#scoreContrast');
    assert.ok(await p.evaluate(()=>scorePageForm.hidden && scoreViewerStage.scrollWidth>scoreViewerStage.clientWidth &&
      scoreViewer.scrollWidth<=innerWidth && getComputedStyle(scoreViewerStage.querySelector('img')).filter.includes('contrast')));
    await p.waitForFunction(()=>scoreSyncStatus.textContent.includes('저장됨'));
    await p.evaluate(()=>{ScoreReader.close();localStorage.clear();});
    await p.evaluate(()=>openScan());
    await p.click('#scoreViewToggle');
    assert.equal(await p.textContent('#scoreZoomReset'),'125%');
    assert.equal(await p.getAttribute('#scoreContrast','aria-pressed'),'true');
    await p.click('#scoreZoomReset');
    await p.click('#scoreContrast');
    await p.waitForFunction(()=>scoreSyncStatus.textContent.includes('저장됨'));
    assert.equal(records.get('file:scan.png').zoom_percent,100);
    assert.equal(records.get('file:scan.png').high_contrast,false);
    await p.evaluate(()=>{ScoreReader.close();localStorage.clear();});
    await p.evaluate(()=>openPdf());
    await p.waitForFunction(()=>!scoreViewToggle.disabled);
    assert.equal(await p.textContent('#scoreZoomReset'),'150%');
    assert.equal(await p.getAttribute('#scoreContrast','aria-pressed'),'true');
    await p.evaluate(()=>ScoreReader.close());
    assert.deepEqual(errors,[]);
    console.log('PDF_JS_AND_SCAN_OK');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
