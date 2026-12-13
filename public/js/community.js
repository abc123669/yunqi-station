(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const authDialog = window.yqAuthDialog($('authModal'));
  const params = new URLSearchParams(location.search);
  const postId = params.get('post');
  const detailMode = params.has('post');
  let currentUser = null;
  let page = 1;
  let hasMore = true;
  let loading = false;
  let feedRequest = 0;
  let loadedPages = 0;

  const feed = $('feedList');
  const composer = $('postInput');
  const morePosts = $('morePosts');
  const authButton = $('authBtn');
  const postButton = $('postBtn');

  function postURL(id) { return '/community?post=' + encodeURIComponent(id); }

  async function api(path, options) {
    const response = await fetch(path, options);
    if (response.status >= 500) throw new Error('HTTP ' + response.status);
    return response.json();
  }

  function send(path, data) {
    return api(path, {
      method: 'POST',
      ...(data ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) } : {})
    });
  }

  function updateIdentity(username) {
    currentUser = username || null;
    authButton.textContent = currentUser ? currentUser + ' 退出' : '登录';
  }

  function bindAuth(formName, userId, passwordId) {
    const form = $(formName + 'Form');
    const error = $(formName + 'Err');
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const username = $(userId).value.trim();
      const password = $(passwordId).value;
      error.textContent = '';
      if (!username || !password) {
        error.textContent = '请填写完整';
        return;
      }
      const submit = form.querySelector('button[type="submit"]');
      submit.disabled = true;
      try {
        const result = await send('/api/auth/' + formName, { username, password });
        if (!result.ok) {
          error.textContent = result.error;
          return;
        }
        updateIdentity(result.username);
        authDialog.close();
        form.reset();
        const message = formName === 'login' ? '登录成功' : '注册成功';
        window.toast(message);
      } catch {
        error.textContent = '网络错误';
      } finally {
        submit.disabled = false;
      }
    });
  }
  bindAuth('login', 'loginUser', 'loginPass');
  bindAuth('register', 'regUser', 'regPass');

  function needLogin() {
    updateIdentity(null);
    authDialog.show();
  }

  authButton.addEventListener('click', async () => {
    if (!currentUser) {
      authDialog.show();
      return;
    }
    try {
      await send('/api/auth/logout');
      updateIdentity(null);
      document.querySelectorAll('.like-btn[aria-pressed="true"]').forEach(button => button.setAttribute('aria-pressed', 'false'));
      window.toast('已退出');
    } catch {
      window.toast('操作失败');
    }
  });

  composer.addEventListener('input', () => { $('charCount').textContent = composer.value.length + '/500'; });
  composer.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    postButton.click();
  });
  postButton.addEventListener('click', async () => {
    if (!currentUser) {
      authDialog.show();
      return;
    }
    const content = composer.value.trim();
    if (!content) {
      window.toast('说点什么吧');
      return;
    }
    if (content.length > 500) {
      window.toast('内容太长了');
      return;
    }
    postButton.disabled = true;
    postButton.textContent = '发布中…';
    try {
      const result = await send('/api/community/post', { content });
      if (!result.ok) {
        if (result.needLogin) needLogin();
        else window.toast(result.error || '发布失败');
        return;
      }
      if (composer.value.trim() === content) {
        composer.value = '';
        $('charCount').textContent = '0/500';
      }
      feed.replaceChildren();
      page = 1;
      hasMore = true;
      loadPosts(true);
      window.toast('发布成功');
    } catch {
      window.toast('网络错误');
    } finally {
      postButton.disabled = false;
      postButton.textContent = '发布';
    }
  });

  function makePost(post, detail = false) {
    const article = document.createElement('article');
    const date = new Date(post.time);
    const label = Number.isNaN(+date) ? '' : new Intl.DateTimeFormat('zh-CN', {
      month: 'long', day: 'numeric', ...(detail ? { year: 'numeric', hour: '2-digit', minute: '2-digit' } : {})
    }).format(date);
    article.className = 'post-item';
    article.dataset.id = post.id;
    article.innerHTML = `
      <div class="avatar" aria-hidden="true"></div>
      <div class="post-body">
        <div class="post-head"><strong class="post-nick"></strong><time class="post-time"></time></div>
        <p class="post-text"></p>
        <div class="post-actions">
          <button class="button button-sm button-ghost like-btn" type="button" aria-label="点赞" aria-pressed="${Boolean(post.liked)}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" aria-hidden="true"><path d="M20.8 8.5c0 4.7-8.8 9.5-8.8 9.5s-8.8-4.8-8.8-9.5a4.7 4.7 0 0 1 8.8-2.1 4.7 4.7 0 0 1 8.8 2.1Z"/></svg>
            <span></span>
          </button>
        </div>
      </div>`;
    article.querySelector('.avatar').textContent = Array.from(post.nickname || '?')[0];
    article.querySelector('.post-nick').textContent = post.nickname;
    const time = article.querySelector('time');
    time.textContent = label;
    if (label) time.dateTime = date.toISOString();
    article.querySelector('.post-text').textContent = post.content;
    const like = article.querySelector('.like-btn');
    const count = like.querySelector('span');
    count.textContent = post.likes || 0;
    like.addEventListener('click', async () => {
      if (!currentUser) {
        authDialog.show();
        return;
      }
      like.disabled = true;
      try {
        const result = await send('/api/community/like/' + encodeURIComponent(post.id));
        if (result.ok) {
          like.setAttribute('aria-pressed', 'true');
          count.textContent = result.likes;
        } else if (result.needLogin) {
          needLogin();
        } else {
          window.toast(result.error || '已点过赞');
        }
      } catch {
        window.toast('网络错误');
      } finally {
        like.disabled = false;
      }
    });
    if (!detail) {
      const link = document.createElement('a');
      link.className = 'post-detail-link q-link';
      link.href = postURL(post.id);
      link.textContent = '查看详情 →';
      link.setAttribute('aria-label', '查看 ' + post.nickname + ' 的留言');
      article.querySelector('.post-actions').append(link);
    }
    return article;
  }

  async function loadPosts(reset = false) {
    if (!reset && (loading || !hasMore)) return;
    const request = ++feedRequest;
    loading = true;
    const loader = $('feedLoading');
    loader.hidden = false;
    morePosts.disabled = true;
    $('feedError').hidden = true;
    try {
      const data = await api('/api/community/posts?page=' + page);
      if (request !== feedRequest) return;
      if (!data.ok) throw new Error('Cannot load posts');
      if (reset) feed.replaceChildren();
      const added = [];
      for (const post of data.list) { const node = makePost(post); added.push(node); feed.append(node); }
      if (window.qgReveal && added.length) window.qgReveal(added);
      $('feedEmpty').hidden = page !== 1 || data.list.length > 0;
      loadedPages = page;
      hasMore = data.hasMore;
      if (hasMore) page++;
      morePosts.textContent = '加载更多';
      morePosts.hidden = !hasMore;
    } catch {
      if (request !== feedRequest) return;
      $('feedError').hidden = false;
      morePosts.textContent = '重试加载';
      morePosts.hidden = false;
    } finally {
      if (request === feedRequest) {
        loader.hidden = true;
        morePosts.disabled = false;
        loading = false;
      }
    }
  }

  function rememberFeed() {
    if (detailMode || !loadedPages) return;
    try {
      history.replaceState({ ...history.state, yunqiFeed: { scroll: scrollY, pages: loadedPages } }, '');
    } catch {
      // Browser history is still available if state storage is restricted.
    }
  }

  async function loadFeedEntry() {
    const navigation = performance.getEntriesByType('navigation')[0];
    const saved = navigation?.type === 'back_forward' ? history.state?.yunqiFeed : null;
    await loadPosts();
    if (!saved) return;
    // A restored document may need its asynchronous rows before it has enough scroll height.
    for (let index = 1; index < Math.min(saved.pages, 10) && hasMore && $('feedError').hidden; index++) {
      await loadPosts();
    }
    if ($('feedError').hidden) requestAnimationFrame(() => {
      if (Math.abs(scrollY - saved.scroll) > 2) scrollTo({ top: saved.scroll, behavior: 'instant' });
    });
  }

  window.addEventListener('pagehide', rememberFeed);
  $('communityIndex').addEventListener('click', event => {
    if (event.target.closest('.post-detail-link, .community-top a')) rememberFeed();
  });

  morePosts.addEventListener('click', () => loadPosts());
  let scrollTimer;
  window.addEventListener('scroll', () => {
    if (detailMode || $('feedError').hidden === false) return;
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      if (window.innerHeight + window.scrollY >= document.body.offsetHeight - 480) loadPosts();
    }, 180);
  }, { passive: true });

  async function loadTop() {
    const message = $('topState');
    try {
      const data = await api('/api/community/top');
      if (!data.ok) throw new Error('Cannot load trending posts');
      if (!data.list.length) {
        message.textContent = '暂无热门留言';
        return;
      }
      for (const post of data.list) {
        const row = document.createElement('li');
        const link = document.createElement('a');
        link.href = postURL(post.id);
        const author = document.createElement('strong');
        author.textContent = post.nickname;
        const excerpt = document.createElement('span');
        excerpt.textContent = post.content;
        link.append(author, excerpt);
        const count = document.createElement('span');
        count.className = 'top-likes';
        count.textContent = (post.likes || 0) + ' 赞';
        row.append(link, count);
        $('topList').append(row);
      }
      message.hidden = true;
    } catch {
      message.textContent = '热门留言暂时无法加载';
    }
  }

  async function loadDetail() {
    const loader = $('detailLoading');
    const message = $('detailError');
    loader.hidden = false;
    try {
      const result = await api('/api/community/posts/' + encodeURIComponent(postId || '_'));
      if (!result.ok) {
        message.textContent = '这条留言不存在或已被删除。';
        message.hidden = false;
        return;
      }
      $('detailPost').replaceChildren(makePost(result.post, true));
    } catch {
      message.textContent = '留言加载失败，请刷新页面重试。';
      message.hidden = false;
    } finally {
      loader.hidden = true;
    }
  }

  $('communityIndex').hidden = detailMode;
  $('communityDetail').hidden = !detailMode;
  if (detailMode) document.title = '留言详情 — 云栖小站';
  api('/api/auth/me').then(result => {
    if (result.ok) updateIdentity(result.username);
  }).catch(() => {}).finally(() => {
    if (detailMode) loadDetail();
    else {
      loadFeedEntry();
      loadTop();
    }
  });
})();
