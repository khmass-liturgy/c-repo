// Playwright, Chromium and synthetic fixture pages only. No external requests.
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_PATH || 'playwright');
(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.EDGE_PATH});
  try{
    const fixture=await browser.newPage();
    await fixture.setContent('<style>@page{margin:0;size:A4}div{break-after:page;height:100mm;background:#442211}</style>'+'<div>Test page</div>'.repeat(9));
    const file=await fixture.pdf({preferCSSPageSize:true,printBackground:true});
    await fixture.close();
    const page=await browser.newPage({viewport:{width:360,height:720},deviceScaleFactor:3,isMobile:true,hasTouch:true});
    const errors=[];
    page.on('download',()=>errors.push('Unexpected download'));
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(8000);
    let status=200;
    await page.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(url.host==='example.test' && url.pathname.startsWith('/functions/v1/khcg-score')){
        assert.equal(route.request().headers().authorization,'Bearer fixture');
        return route.fulfill({status,contentType:'application/pdf',body:status===200?file:Buffer.alloc(0)});
      }
      if(url.host==='example.test' && url.pathname==='/khcg.html')
        return route.fulfill({path:'khcg.html',contentType:'text/html'});
      if(url.host==='example.test' && url.pathname.startsWith('/vendor/')){
        const path=url.pathname.slice(1);
        if(fs.existsSync(path))return route.fulfill({path,contentType:path.endsWith('.js')?'text/javascript':'application/octet-stream'});
      }
      return route.fulfill({contentType:'text/javascript',body:''});
    });
    await page.addInitScript(()=>{
      window.C_REPO_SUPABASE={url:location.origin};
      window.member={getIdToken:async()=>'fixture'};
      window.firebase={initializeApp(){},auth:()=>({onAuthStateChanged(fn){window.changeUser=fn;fn(member);}})};
    });
    await page.goto('https://example.test/khcg.html?share=00000000-0000-4000-a000-000000000001');
    await page.waitForSelector('[data-page="1"] canvas');
    assert.equal(await page.locator('iframe').count(),0);
    assert.equal(await page.locator('.sheet').count(),9);
    assert(await page.locator('[data-page="1"] canvas').evaluate(c=>c.width>=1100&&c.getContext('2d').getImageData(100,100,1,1).data[0]<150));
    await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));
    await page.waitForSelector('[data-page="9"] canvas');
    assert(await page.locator('canvas').count()<=4);
    await page.evaluate(()=>window.scrollTo(0,0));
    await page.waitForSelector('[data-page="1"] canvas');
    await page.evaluate(()=>changeUser(null));
    assert.equal(await page.locator('canvas').count(),0);
    assert(await page.isVisible('#login'));
    status=403;
    await page.evaluate(()=>changeUser(member));
    assert.match(await page.innerText('#status'),/승인된 단원/);
    assert.equal(await page.locator('canvas').count(),0);
    assert.deepEqual(errors,[]);
    console.log('KHCG_PHONE_PDF_OK');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
