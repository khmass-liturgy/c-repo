// Node 22.13+. Run the handler against a fake verifier and in-memory data only.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const {stripTypeScriptTypes} = require('node:module');
let handle, approved=false, requested=false, shared=true, downloads=0;
const share='00000000-0000-4000-a000-000000000001';
const path=share+'/library/'+share+'/old file.pdf';
const mock={
  URL,Response,encodeURIComponent,
  Deno:{env:{get:()=> 'https://mock.test'},serve:fn=>handle=fn},
  createRemoteJWKSet:()=>({}),
  jwtVerify:async (token,keys,options)=>{
    assert.equal(options.audience,'khmasscg');
    assert.equal(options.issuer,'https://securetoken.google.com/khmasscg');
    assert.deepEqual([...options.algorithms],['RS256']);
    if(token!=='member')throw Error();
    return {payload:{sub:'member',email:'qa@example.invalid',firebase:{sign_in_provider:'password'}}};
  },
  fetch:async (url,options)=>{
    if(url.includes('/khcg_score_grants?'))return Response.json(shared&&url.endsWith('eq.'+share)?[{owner_id:share,score_path:path}]:[]);
    if(url.endsWith('/khcg_studio_members')&&options.method==='POST'){
      const row=JSON.parse(options.body);
      assert.equal(row.approved,undefined);
      assert.equal(row.member_uid,'member');
      requested=true;
      return new Response(null,{status:201});
    }
    if(url.includes('/khcg_studio_members?'))return Response.json(requested?[{email:'qa@example.invalid',approved}]:[]);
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
  assert.equal((await call('member')).status,403);
  assert.equal((await call('member','POST')).status,202);
  assert.equal((await call('member')).status,403);
  approved=true;
  assert.equal((await call('member','GET',share.replace(/1$/,'2'))).status,404);
  assert.equal(downloads,0);
  const file=await call('member');
  assert.equal(file.status,200);
  assert.match(file.headers.get('Cache-Control'),/no-store/);
  approved=false;
  assert.equal((await call('member')).status,403);
  approved=true;
  shared=false;
  assert.equal((await call('member')).status,404);
  assert.equal(downloads,1);
  console.log('KHCG_SCORE_ACCESS_OK');
})().catch(e=>{console.error(e);process.exitCode=1;});
