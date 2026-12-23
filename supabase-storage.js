(function (root) {
  'use strict';

  const config = root.C_REPO_SUPABASE || {};
  let client = null;
  let currentUser = null;
  let authSubscription = null;

  function configured() {
    return /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(String(config.url || '').trim())
      && /^(?:sb_publishable_|eyJ)/.test(String(config.publishableKey || '').trim())
      && typeof root.supabase?.createClient === 'function';
  }

  function getClient() {
    if (!configured()) return null;
    if (!client) {
      client = root.supabase.createClient(config.url, config.publishableKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
      });
    }
    return client;
  }

  function user() {
    return currentUser;
  }

  async function init(onChange) {
    const supabaseClient = getClient();
    if (!supabaseClient) {
      onChange?.({ event: 'UNCONFIGURED', user: null });
      return { configured: false, user: null };
    }

    const { data, error } = await supabaseClient.auth.getSession();
    if (error) throw error;
    currentUser = data.session?.user || null;
    onChange?.({ event: 'INITIAL_SESSION', user: currentUser });

    const result = supabaseClient.auth.onAuthStateChange((event, session) => {
      currentUser = session?.user || null;
      onChange?.({ event, user: currentUser });
    });
    authSubscription = result.data.subscription;
    return { configured: true, user: currentUser };
  }

  async function signInWithPassword(email, password) {
    const supabaseClient = getClient();
    if (!supabaseClient) throw new Error('Supabase 프로젝트 설정이 필요합니다.');
    const { error } = await supabaseClient.auth.signInWithPassword({ email, password });
    if (error) throw error;
  }

  async function resetPassword(email) {
    const supabaseClient = getClient();
    if (!supabaseClient) throw new Error('Supabase 프로젝트 설정이 필요합니다.');
    const redirectTo = root.location.origin + root.location.pathname;
    const { error } = await supabaseClient.auth.resetPasswordForEmail(email, { redirectTo });
    if (error) throw error;
  }

  async function updatePassword(password) {
    const supabaseClient = getClient();
    if (!supabaseClient) throw new Error('Supabase 프로젝트 설정이 필요합니다.');
    const { error } = await supabaseClient.auth.updateUser({ password });
    if (error) throw error;
  }

  async function signOut() {
    const supabaseClient = getClient();
    if (!supabaseClient) return;
    const { error } = await supabaseClient.auth.signOut({ scope: 'local' });
    if (error) throw error;
  }

  async function studioResources(id) {
    const api = getClient();
    if (!api || !id || currentUser?.id !== id) throw new Error('로그인이 필요합니다.');
    const verified = await api.auth.getUser();
    if (verified.error || verified.data.user?.id !== id) throw new Error('계정을 확인할 수 없습니다.');
    const { data, error } = await api.from('studio_access')
      .select('resources').eq('user_id', id).maybeSingle();
    if (error) throw error;
    return data?.resources || null;
  }

  async function load() {
    const supabaseClient = getClient();
    if (!supabaseClient || !currentUser) return null;
    const { data, error } = await supabaseClient
      .from(config.table || 'practice_documents')
      .select('payload, updated_at')
      .eq('user_id', currentUser.id)
      .maybeSingle();
    if (error) throw error;
    return data || null;
  }

  async function save(payload) {
    const supabaseClient = getClient();
    if (!supabaseClient || !currentUser) return null;
    const { data, error } = await supabaseClient
      .from(config.table || 'practice_documents')
      .upsert({ user_id: currentUser.id, payload }, { onConflict: 'user_id' })
      .select('updated_at')
      .single();
    if (error) throw error;
    return data;
  }

  async function scorePreferences(owner, pieceKey, changes) {
    const api = getClient();
    if (!api || !owner || currentUser?.id !== owner) throw new Error('계정 연결을 확인해주세요.');
    const table = api.from('score_preferences');
    const columns = 'speed,bpm,beats_per_page,navigation,zoom_percent,high_contrast';
    const query = changes
      ? table.upsert({ ...changes, owner_id:owner, piece_key:pieceKey }, { onConflict:'owner_id,piece_key' })
          .select(columns).single()
      : table.select(columns).eq('owner_id',owner).eq('piece_key',pieceKey).maybeSingle();
    const {data,error} = await query;
    if (error) throw error;
    if (currentUser?.id !== owner) throw new Error('계정이 변경되었습니다.');
    return data;
  }

  function getScoreStorage() {
    const supabaseClient = getClient();
    if (!supabaseClient) throw new Error('Supabase 프로젝트 설정이 필요합니다.');
    if (!currentUser) throw new Error('Supabase 계정에 로그인한 뒤 악보를 저장해주세요.');
    return supabaseClient.storage.from(config.scoreBucket || 'scores');
  }

  async function uploadScore(path, file) {
    const { data, error } = await getScoreStorage().upload(path, file, {
      cacheControl: '3600',
      contentType: file.type,
      upsert: false
    });
    if (error) throw error;
    return data;
  }

  async function createScoreUrl(path, expiresIn = 3600) {
    const { data, error } = await getScoreStorage().createSignedUrl(path, expiresIn);
    if (error) throw error;
    return data.signedUrl;
  }

  async function deleteScore(path) {
    const { error } = await getScoreStorage().remove([path]);
    if (error) throw error;
  }

  async function readRecoveredScore(id, size, expectedHash) {
    const api = getClient();
    if (!api || !currentUser) throw new Error('악보를 열려면 로그인해주세요.');
    const owner = currentUser.id;
    const chunks = [];
    const count = Math.ceil(size / 294912);
    for (let part = 0; part < count; part++) {
      const { data, error } = await api.from('repertoire_score_imports').select('data')
        .eq('owner_id', owner).eq('file_id', id).eq('part', part).single();
      if (error) throw error;
      chunks.push(Uint8Array.from(atob(data.data), ch => ch.charCodeAt(0)));
    }
    const file = new Blob(chunks, { type: 'application/pdf' });
    const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()));
    const hash = Array.from(bytes, n => n.toString(16).padStart(2,'0')).join('');
    if (file.size !== size || hash !== expectedHash) throw new Error('악보 파일을 다시 불러와 주세요.');
    return file;
  }

  async function listActiveScoreShares(paths) {
    if (!currentUser) throw new Error('Supabase 계정에 로그인한 뒤 링크를 관리해주세요.');
    if (!Array.isArray(paths) || paths.length === 0) return [];
    const { data, error } = await getClient().from('score_shares')
      .select('id,score_path,created_at')
      .eq('owner_id', currentUser.id)
      .is('revoked_at', null);
    if (error) throw error;
    const allowed = new Set(paths);
    return (data || []).filter(row => allowed.has(row.score_path));
  }

  async function replaceScoreShare(path) {
    if (!currentUser) throw new Error('Supabase 계정에 로그인한 뒤 링크를 만들어주세요.');
    const { data, error } = await getClient().functions.invoke('shared-score', {
      body: { action: 'create', scorePath: path }
    });
    if (error) throw error;
    if (!data?.id || !data?.token) throw new Error('공유 링크를 저장하지 못했습니다.');
    return { ...data, score_path: path };
  }

  async function revokeScoreShare(id) {
    if (!currentUser) throw new Error('Supabase 계정에 로그인한 뒤 링크를 폐기해주세요.');
    const { error } = await getClient().from('score_shares')
      .update({ revoked_at: new Date().toISOString() })
      .eq('id', id)
      .eq('owner_id', currentUser.id)
      .is('revoked_at', null);
    if (error) throw error;
  }

  async function khcgAccess() {
    const owner = currentUser.id;
    const [scores, members] = await Promise.all([
      getClient().from('khcg_score_grants').select('id,score_path').eq('owner_id',owner),
      getClient().from('khcg_studio_members').select('member_uid,email,verified,approved').eq('owner_id',owner)
    ]);
    if (scores.error || members.error) throw scores.error || members.error;
    return {scores:scores.data, members:members.data};
  }

  async function shareWithKhcg(path) {
    const { data, error } = await getClient().from('khcg_score_grants')
      .insert({owner_id:currentUser.id,score_path:path}).select('id,score_path').single();
    if (error) throw error;
    return data;
  }

  async function revokeKhcg(path) {
    const { error } = await getClient().from('khcg_score_grants')
      .delete().eq('owner_id',currentUser.id).eq('score_path',path);
    if (error) throw error;
  }

  async function approveKhcg(uid, approved) {
    const { error } = await getClient().from('khcg_studio_members')
      .update({approved}).eq('owner_id',currentUser.id).eq('member_uid',uid).select('approved').single();
    if (error) throw error;
  }

  function dispose() {
    authSubscription?.unsubscribe();
    authSubscription = null;
  }

  root.CRepoSupabase = Object.freeze({
    studioResources, khcgAccess, shareWithKhcg, revokeKhcg, approveKhcg,
    configured, init, user, signInWithPassword, resetPassword, updatePassword, signOut, load, save,
    scorePreferences, uploadScore, createScoreUrl, deleteScore, readRecoveredScore, listActiveScoreShares, replaceScoreShare, revokeScoreShare, dispose
  });
})(window);
