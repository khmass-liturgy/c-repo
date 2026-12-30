// Browser regression test with local assets and a simulated cloud document.
const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright');

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.EDGE_PATH,headless:true});
  try {
    const page=await browser.newPage({viewport:{width:820,height:940}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(4000);
    const assets=['index.html','studio-notes.js','vendor/quill-2.0.3/quill.js','vendor/quill-2.0.3/quill.core.css'];
    await page.route('**/*',route=>{
      const path=new URL(route.request().url()).pathname.slice(1);
      if(!assets.includes(path))return route.abort();
      return route.fulfill({path});
    });
    await page.goto('https://studio.invalid/index.html');
    const legacy='첫 문장입니다.\n다음 줄 <b>문자</b>\n';
    await page.evaluate(memo=>{
      document.documentElement.classList.remove('studio-locked');
      cloudUser={id:'demo'};
      window.CRepoSupabase={user:()=>cloudUser,save:async doc=>{
        window.testDocument=JSON.stringify(doc);
        return {updated_at:new Date().toISOString()};
      }};
      categories=[{id:'cat',name:'연습',pieces:[{title:'첫 곡'},{title:'둘째 곡'}]}];
      state={pieces:{'첫 곡':{memo,performances:[]},'둘째 곡':{memo:'둘째 설명',performances:[]}},
        concertPlans:[{...newConcertPlan(),id:'demo',pieces:[
          {title:'첫 곡',comment:'첫 멘트'},{title:'둘째 곡',comment:'둘째 멘트'}]}],concertArchives:[]};
      ensureScoreLibrary();
      scoreLibraryShareStatusKey=currentScoreShareStatusKey();
      render=()=>{renderConcertPlans();renderPracticePlan()};
      switchTab('concerts');
    },legacy);
    const intro=page.locator('.concert-piece-ment .studio-note').first();
    const note=page.locator('#modal .studio-note');
    async function selectStart(widget,n) {
      await widget.locator('.ql-editor').click();
      await page.keyboard.press('Control+Home');
      for(let i=0;i<n;i++)await page.keyboard.press('Shift+ArrowRight');
    }
    async function format(widget) {
      await selectStart(widget,2);
      await widget.getByLabel('글자 크기').selectOption('24px');
      const palette=widget.getByRole('group',{name:'글자 색상'});
      assert.equal(await palette.locator('button').count(),10);
      assert.equal(await palette.innerText(),'');
      const red=palette.getByRole('button',{name:'빨강'});
      assert.equal(await red.evaluate(el=>getComputedStyle(el,'::before').backgroundColor),'rgb(255, 128, 121)');
      await red.click();
      assert.equal(await red.getAttribute('aria-pressed'),'true');
      await widget.getByRole('button',{name:'굵게'}).click();
      await widget.getByRole('button',{name:'밑줄'}).click();
    }
    async function check(widget) {
      const styled=await widget.locator('.ql-editor').evaluate(el=>{
        const first=el.querySelector('p').firstChild;
        const fmt=getComputedStyle(first);
        return [first.textContent,fmt.fontSize,fmt.color,!!el.querySelector('strong'),!!el.querySelector('u')];
      });
      assert.deepEqual(styled,['첫 ','24px','rgb(255, 128, 121)',true,true]);
    }
    await format(intro);
    await check(intro);
    await page.locator('.concert-piece-edit').first().click();
    assert.equal(await page.locator('#memoInput').inputValue(),legacy);
    await format(note);
    await check(note);
    await page.locator('#modal .btn-primary').click();
    await page.evaluate(async()=>{
      if(!await flushChanges())throw Error('save failed');
      applyCloudPayload(JSON.parse(window.testDocument));
    });
    await check(intro);
    await page.locator('.concert-piece-edit').first().click();
    await check(note);
    assert.equal(await page.locator('#memoInput').inputValue(),legacy);
    await selectStart(note,2);
    await note.getByRole('button',{name:'기본색'}).click();
    assert.equal(await note.locator('.ql-editor [style*="color"]').count(),0);
    assert.equal(await note.locator('strong').count(),1);
    await note.getByText('서식 지우기').click();
    assert.equal(await note.locator('strong').count(),0);
    await page.locator('#modal .btn-ghost').click();
    await page.locator('.concert-piece-edit').last().click();
    await note.locator('.ql-editor').click();
    await page.keyboard.press('Control+z');
    assert.equal(await page.locator('#memoInput').inputValue(),'둘째 설명');
    await page.keyboard.press('Control+End');
    await note.getByLabel('글자 크기').selectOption('32px');
    await note.getByRole('button',{name:'초록'}).click();
    await page.keyboard.insertText(' 강조');
    assert.equal(await page.locator('#memoInput').inputValue(),'둘째 설명 강조');
    assert.equal(await note.locator('.ql-editor span[style*="32px"]').textContent(),' 강조');
    for(const width of [320,390,600,768,1024,1440]) {
      await page.setViewportSize({width,height:900});
      for(const widget of [intro,note]) {
        assert(await widget.evaluate(el=>el.scrollWidth<=el.clientWidth+1),String(width));
        assert(await widget.locator('.note-colors button').evaluateAll(nodes=>
          nodes.every(el=>el.offsetWidth>=30&&el.offsetHeight>=34)),String(width));
      }
    }
    await page.locator('#modal .btn-ghost').click();
    await page.evaluate(()=>archiveConcertPlan('demo'));
    const archive=page.locator('.concert-archive-step').first();
    assert.equal(await archive.locator('span[style*="24px"]').count(),2);
    assert.equal(await archive.locator(':scope > p').textContent(),'첫 멘트');
    assert.equal(await archive.locator(':scope > details p').textContent(),legacy);
    assert.equal(await archive.locator('b').count(),0);
    await page.evaluate(()=>copyArchivedConcert(0));
    await check(intro);
    await page.evaluate(()=>{window.Quill=undefined;renderConcertPlans()});
    assert(await page.locator('.concert-piece-ment textarea').first().isVisible());
    assert.equal(await page.locator('.concert-piece-ment textarea').first().inputValue(),'첫 멘트');
    assert.deepEqual(errors,[]);
    console.log('STUDIO_NOTES_OK');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
