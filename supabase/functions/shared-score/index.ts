const appOrigin = 'https://khmass-liturgy.github.io';

function corsHeaders(origin: string | null) {
  if (origin !== appOrigin) return { 'Vary': 'Origin' };
  return {
    'Access-Control-Allow-Origin': appOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin'
  };
}

function textResponse(message: string, status: number, origin: string | null, contentType = 'text/plain; charset=utf-8') {
  return new Response(message, {
    status,
    headers: {
      ...corsHeaders(origin),
      'Cache-Control': 'private, no-store, max-age=0',
      'Content-Type': contentType,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer'
    }
  });
}

function notFound(origin: string | null) {
  return textResponse('공유 링크가 없거나 폐기되었습니다.', 404, origin);
}

const hex = (buffer: ArrayBuffer) => Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, '0')).join('');
const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

function isScorePath(value: unknown) {
  if (typeof value !== 'string') return false;
  const parts = value.split('/');
  return parts.length === 4 && isUuid(parts[0]) && parts[1] === 'library'
    && isUuid(parts[2]) && /^[^\/%?#\\\x00-\x1f\x7f]+\.(pdf|jpg|png|webp)$/i.test(parts[3]);
}

async function serveSharedScore(req: Request, origin: string | null) {
  const token = new URL(req.url).searchParams.get('token') || '';
  if (!/^[0-9a-f]{64}$/.test(token)) return notFound(origin);
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) return textResponse('서비스를 사용할 수 없습니다.', 503, origin);

  try {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
    const tokenHash = hex(digest);
    const shareResponse = await fetch(
      `${supabaseUrl}/rest/v1/score_shares?select=score_path&token_hash=eq.${tokenHash}&revoked_at=is.null`,
      { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }, cache: 'no-store' }
    );
    if (!shareResponse.ok) return notFound(origin);
    const rows = await shareResponse.json();
    const scorePath = Array.isArray(rows) && rows.length === 1 ? rows[0]?.score_path : '';
    if (!isScorePath(scorePath)) return notFound(origin);

    const segments = scorePath.split('/');
    const extension = segments[3].split('.').pop()!.toLowerCase();
    const mimeTypes: Record<string, string> = {
      pdf: 'application/pdf', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp'
    };
    const storageResponse = await fetch(
      `${supabaseUrl}/storage/v1/object/authenticated/scores/${segments.map(encodeURIComponent).join('/')}`,
      { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }, cache: 'no-store' }
    );
    if (!storageResponse.ok || !storageResponse.body) return notFound(origin);

    return new Response(storageResponse.body, {
      headers: {
        ...corsHeaders(origin),
        'Content-Type': mimeTypes[extension],
        'Content-Disposition': 'inline',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
        'Referrer-Policy': 'no-referrer',
        'X-Robots-Tag': 'noindex, nofollow, noarchive',
        'Cache-Control': 'private, no-store, max-age=0'
      }
    });
  } catch (_) {
    return notFound(origin);
  }
}

async function createSharedScore(req: Request, origin: string | null) {
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const publicKey = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_PUBLISHABLE_KEY');
  const authorization = req.headers.get('Authorization') || '';
  if (!supabaseUrl || !serviceKey || !publicKey) return textResponse('서비스를 사용할 수 없습니다.', 503, origin);
  if (!/^Bearer\s+\S+$/.test(authorization)) return textResponse('로그인이 필요합니다.', 401, origin);

  try {
    const authResponse = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { apikey: publicKey, Authorization: authorization },
      cache: 'no-store'
    });
    if (!authResponse.ok) return textResponse('로그인이 필요합니다.', 401, origin);
    const user = await authResponse.json();
    const body = await req.json();
    const scorePath = body?.scorePath;
    if (!isScorePath(scorePath) || !isUuid(user?.id) || scorePath.split('/')[0] !== user.id) {
      return textResponse('본인 계정의 악보만 공유할 수 있습니다.', 403, origin);
    }

    const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
    const tokenHash = hex(digest);
    const issueResponse = await fetch(`${supabaseUrl}/rest/v1/rpc/issue_private_score_share`, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ p_owner_id: user.id, p_score_path: scorePath, p_token_hash: tokenHash }),
      cache: 'no-store'
    });
    if (!issueResponse.ok) return textResponse('공유 링크를 만들지 못했습니다.', 500, origin);
    const rows = await issueResponse.json();
    const share = Array.isArray(rows) ? rows[0] : rows;
    if (!share?.id) return textResponse('공유 링크를 만들지 못했습니다.', 500, origin);

    return new Response(JSON.stringify({ id: share.id, created_at: share.created_at, token }), {
      headers: {
        ...corsHeaders(origin),
        'Cache-Control': 'private, no-store, max-age=0',
        'Content-Type': 'application/json; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer'
      }
    });
  } catch (_) {
    return textResponse('공유 링크를 만들지 못했습니다.', 500, origin);
  }
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('Origin');
  if (origin && origin !== appOrigin) return textResponse('허용되지 않은 요청입니다.', 403, origin);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(origin) });
  if (req.method === 'GET') return serveSharedScore(req, origin);
  if (req.method === 'POST') return createSharedScore(req, origin);
  return notFound(origin);
});
