import { createRemoteJWKSet, jwtVerify } from 'npm:jose@5.10.0';

const keys = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));
const project = 'khmasscg';
const origin = 'https://khmass-liturgy.github.io';
const headers = {
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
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

// Ask the KHCG database rules for the same access as the homepage. The reserved
// leaf inherits /gyoha-guitar/.read and returns JSON null without reading member data.
// Firebase REST takes an ID token in auth. Never log the URL or follow redirects.
async function canReadKhcg(token: string) {
  const url = new URL('https://khmasscg-default-rtdb.firebaseio.com/gyoha-guitar/scoreAccessCheck.json');
  url.searchParams.set('auth',token);
  const response = await fetch(url.href,{
    method:'GET', redirect:'error', headers:{'Cache-Control':'no-store'},
    signal:AbortSignal.timeout(6000)
  });
  if (response.status===401 || response.status===403) return false;
  if (response.status!==200 || await response.json()!==null) throw new Error('Membership check unavailable');
  return true;
}

// Supabase gateway JWT checks are replaced here by verification of KHCG Firebase IDs.
Deno.serve(async req => {
  if (req.method==='OPTIONS') return status(204);
  if (req.method!=='GET') return status(405);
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
      provider!=='google.com' || claims.email_verified!==true || (claims.iat || 0)>Date.now()/1000+60) return status(401);
  try {
    if (!await canReadKhcg(token)) return status(403);
    const grant = await one('khcg_score_grants?select=owner_id,score_path&id=eq.'+id);
    if (!grant) return status(404);
    const path = grant.score_path;
    if (!path.startsWith(grant.owner_id+'/library/') ||
        !/^[0-9a-f-]{36}\/library\/[0-9a-f-]{36}\/[^\/%?#\\\x00-\x1f\x7f]+\.(pdf|png|jpg|webp)$/.test(path)) return status(404);
    const file = await fetch(base+'/storage/v1/object/authenticated/scores/'+path.split('/').map(encodeURIComponent).join('/'),{headers:service});
    if (!file.ok) return status(404);
    const type = file.headers.get('Content-Type')?.split(';')[0] || '';
    if (!['application/pdf','image/png','image/jpeg','image/webp'].includes(type)) return status(415);
    return new Response(file.body,{headers:{...headers,'Content-Type':type,'Content-Disposition':'inline'}});
  } catch { return status(503); }
});
