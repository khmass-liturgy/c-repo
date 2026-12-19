import { createRemoteJWKSet, jwtVerify } from 'npm:jose@5.10.0';

const keys = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));
const project = 'khmasscg';
const origin = 'https://khmass-liturgy.github.io';
const headers = {
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff'
};
const status = (code: number) => new Response(null, { status:code, headers });
const base = Deno.env.get('SUPABASE_URL');
const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const service = { apikey:key, Authorization:'Bearer '+key };

async function one(query: string) {
  const response = await fetch(base+'/rest/v1/'+query, { headers:service });
  if (!response.ok) throw new Error('Access check failed');
  const rows = await response.json();
  return rows.length===1 ? rows[0] : null;
}

// Supabase gateway JWT checks are replaced here by verification of KHCG Firebase IDs.
Deno.serve(async req => {
  if (req.method==='OPTIONS') return status(204);
  if (req.method!=='GET' && req.method!=='POST') return status(405);
  const id = new URL(req.url).searchParams.get('share') || '';
  if (!/^[a-f0-9-]{36}$/.test(id)) return status(404);
  const token = req.headers.get('Authorization')?.match(/^Bearer (\S+)$/)?.[1];
  if (!token) return status(401);
  let claims;
  try {
    const result = await jwtVerify(token,keys,{
      algorithms:['RS256'], issuer:'https://securetoken.google.com/'+project, audience:project,
      requiredClaims:['sub','iat','exp','auth_time','email']
    });
    claims = result.payload;
  } catch { return status(401); }
  const uid = claims.sub || '';
  const email = claims.email;
  const provider = (claims.firebase as {sign_in_provider?:string})?.sign_in_provider;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(uid) || typeof email!=='string' || !email ||
      !['password','google.com'].includes(provider || '') || (claims.iat || 0)>Date.now()/1000+60) return status(401);
  try {
    const grant = await one('khcg_score_grants?select=owner_id,score_path&id=eq.'+id);
    if (!grant) return status(404);
    const path = grant.score_path;
    if (!path.startsWith(grant.owner_id+'/library/') ||
        !/^[0-9a-f-]{36}\/library\/[0-9a-f-]{36}\/[^\/%?#\\\x00-\x1f\x7f]+\.(pdf|png|jpg|webp)$/.test(path)) return status(404);
    const member = await one('khcg_studio_members?select=approved,email&member_uid=eq.'+uid+'&owner_id=eq.'+grant.owner_id);
    if (member && member.email!==email) return status(403);
    if (req.method==='POST') {
      if (!member) {
        const created = await fetch(base+'/rest/v1/khcg_studio_members',{
          method:'POST',headers:{...service,'Content-Type':'application/json'},
          body:JSON.stringify({owner_id:grant.owner_id,member_uid:uid,email,verified:claims.email_verified===true})
        });
        if (!created.ok && created.status!==409) return status(503);
      }
      return status(202);
    }
    if (!member?.approved) return status(403);
    const file = await fetch(base+'/storage/v1/object/authenticated/scores/'+path.split('/').map(encodeURIComponent).join('/'),{headers:service});
    if (!file.ok) return status(404);
    const type = file.headers.get('Content-Type')?.split(';')[0] || '';
    if (!['application/pdf','image/png','image/jpeg','image/webp'].includes(type)) return status(415);
    return new Response(file.body,{headers:{...headers,'Content-Type':type,'Content-Disposition':'inline'}});
  } catch { return status(503); }
});
