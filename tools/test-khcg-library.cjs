// Exercise the members-only catalog with mock Firebase snapshots. No external requests.
const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright');
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.EDGE_PATH,headless:true});
  try{
    const p=await browser.newPage({viewport:{width:360,height:740},isMobile:true,hasTouch:true});
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.route('**/*',route=>{
      if(new URL(route.request().url()).pathname==='/c-repo/khcg.html')
        return route.fulfill({path:'khcg.html',contentType:'text/html'});
      return route.fulfill({body:'',contentType:'text/javascript'});
    });
    await p.addInitScript(()=>{
      window.firebase={initializeApp(){},auth:()=>({onAuthStateChanged(fn){window.changeUser=fn;fn(null);}}),
        database:()=>({ref(path){
          if(path!=='gyoha-guitar/scores')throw Error('Unexpected database access');
          return {on(event,cb,denied){window.emit=data=>cb({val:()=>data});window.deny=denied;return cb;},off(){}};
        }})};
    });
    await p.goto('https://khmass-liturgy.github.io/c-repo/khcg.html?library=1');
    await p.waitForSelector('#login');
    assert(await p.isHidden('#library'));
    await p.evaluate(()=>{
      changeUser({uid:'mock'});
      window.data={
        a:{title:'단원 시험',scoreLink:location.origin+'/c-repo/khcg.html?share=00000000-0000-4000-a000-000000000001'},
        b:{title:'악보 <b>',scoreLink:'https://drive.google.com/file/d/example/view',parts:[{name:'1st',link:'https://drive.google.com/file/d/part/view'}]},
        c:{title:'공지',type:'공지',scoreLink:'https://example.test/'},
        d:{title:'차단',scoreLink:'javascript:alert(1)'}
      };
      emit(data);
    });
    assert.equal(await p.locator('article').count(),2);
    assert.equal(await p.locator('article a').count(),3);
    assert.equal(await p.locator('article b').count(),0);
    assert.equal(await p.evaluate(()=>document.body.scrollWidth),360);
    await p.fill('#search','단원시험');
    assert.equal(await p.locator('article').count(),1);
    assert.match(await p.locator('article a').getAttribute('href'),/khcg\.html\?share=/);
    await p.evaluate(()=>{delete data.a;emit(data)});
    assert.equal(await p.locator('article').count(),0);
    await p.fill('#search','');
    assert.equal(await p.locator('article').count(),1);
    await p.evaluate(()=>{deny();emit(data)});
    assert.equal(await p.locator('article').count(),0);
    assert(await p.isHidden('#library'));
    await p.evaluate(()=>{changeUser({uid:'mock'});emit(data);changeUser(null);});
    assert.equal(await p.locator('article a').count(),0);
    assert.deepEqual(errors,[]);
    console.log('KHCG_SHARED_LIBRARY_OK');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
