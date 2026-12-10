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

  async function listActiveScoreShares(paths) {
    if (!currentUser) throw new Error('Supabase 계정에 로그인한 뒤 링크를 관리해주세요.');
    if (!Array.isArray(paths) || paths.length === 0) return [];
    const { data, error } = await getClient().from('score_shares')
      .select('id,score_path,created_at')
      .in('score_path', paths)
      .is('revoked_at', null);
    if (error) throw error;
    return data || [];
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

  function dispose() {
    authSubscription?.unsubscribe();
    authSubscription = null;
  }

  root.CRepoSupabase = Object.freeze({
    configured, init, user, signInWithPassword, resetPassword, updatePassword, signOut, load, save,
    uploadScore, createScoreUrl, deleteScore, listActiveScoreShares, replaceScoreShare, revokeScoreShare, dispose
  });
})(window);

