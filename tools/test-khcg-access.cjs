// Run against mocked Firebase rules and private storage. No credentials or network.
const fs=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const {stripTypeScriptTypes}=require('node:module');
let handle,approved=false,shared=true,downloads=0,checks=0;
const share='00000000-0000-4000-a000-000000000001';
const path=share+'/library/'+share+'/old file.pdf';
const mock={
  URL,Response,AbortSignal,encodeURIComponent,
  Deno:{env:{get:()=> 'https://mock.test'},serve:fn=>handle=fn},
  createRemoteJWKSet:()=>({}),
  jwtVerify:async (token,keys,options)=>{
    assert.equal(options.audience,'khmasscg');
    assert.equal(options.issuer,'https://securetoken.google.com/khmasscg');
    assert.deepEqual([...options.algorithms],['RS256']);
    if(token==='unknown')throw Error();
    return {payload:{sub:token,email:'qa@example.invalid',email_verified:token!=='unverified',
      firebase:{sign_in_provider:token==='password'?'password':'google.com'}}};
  },
  fetch:async (url,options)=>{
    const u=new URL(url);
    if(u.hostname==='khmasscg-default-rtdb.firebaseio.com'){
      checks++;
      assert.equal(u.protocol,'https:');
      assert.equal(u.pathname,'/gyoha-guitar/scoreAccessCheck.json');
      assert.equal(options.redirect,'error');
      assert.equal(options.headers.Authorization,undefined);
      const token=u.searchParams.get('auth');
      if(token==='error')return new Response(null,{status:503});
      if(token==='invalid')return Response.json({error:'invalid'});
      if(token==='admin'||(token==='member'&&approved))return Response.json(null);
      return Response.json({error:'Permission denied'},{status:401});
    }
    assert.equal(u.hostname,'mock.test');
    if(url.includes('/khcg_score_grants?'))return Response.json(shared&&url.endsWith('eq.'+share)?[{owner_id:share,score_path:path}]:[]);
    assert.ok(url.endsWith('/scores/'+path.replace(' ','%20')));
    downloads++;
    return new Response('test',{headers:{'Content-Type':'application/pdf'}});
  }
};
const code=fs.readFileSync('supabase/functions/khcg-score/index.ts','utf8').replace(/^import .*$/m,'');
vm.runInNewContext(stripTypeScriptTypes(code),mock);
const call=(token,method='GET',id=share)=>handle(new Request('https://mock.test/function?share='+id,{
  method,headers:token?{Authorization:'Bearer '+token}:{}
}));
(async()=>{
  assert.equal((await call()).status,401);
  assert.equal((await call('unknown')).status,401);
  assert.equal((await call('password')).status,401);
  assert.equal((await call('unverified')).status,401);
  assert.equal((await call('member','POST')).status,405);
  assert.equal((await call('member','OPTIONS')).status,204);
  assert.equal(checks,0);
  assert.equal((await call('member')).status,403);
  assert.equal((await call('error')).status,503);
  assert.equal((await call('invalid')).status,503);
  assert.equal(downloads,0);
  const admin=await call('admin');
  assert.equal(admin.status,200);
  assert.match(admin.headers.get('Cache-Control'),/no-store/);
  approved=true;
  assert.equal((await call('member')).status,200);
  assert.equal((await call('member','GET',share.replace(/1$/,'2'))).status,404);
  approved=false;
  assert.equal((await call('member')).status,403);
  shared=false;
  assert.equal((await call('admin')).status,404);
  assert.equal(downloads,2);
  console.log('KHCG_SCORE_ACCESS_OK');
})().catch(e=>{console.error(e);process.exitCode=1;});
