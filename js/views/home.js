// 首页：7 大栏目 + 帖子/文件库筛选 + 搜索 + 最新 / 最热 + 校园热议侧栏

import { icon, escapeHtml, toast, canModerate } from '../ui.js';
import { api } from '../api.js';
import { ctx } from '../context.js';
import { postCardHtml, bindPostActions, emptyState, mobileHeader } from '../components.js';

const VALID_CATS = ['study', 'resource', 'help', 'lost', 'trade', 'confession', 'other'];
const LEGACY_CATEGORY_MAP = {
  campus: 'other', club: 'other', treehole: 'confession', sports: 'other',
  food: 'other', game: 'other', market: 'trade',
};

function normalizeCategory(raw) {
  const key = String(raw || '').trim();
  if (VALID_CATS.includes(key)) return key;
  if (LEGACY_CATEGORY_MAP[key]) return LEGACY_CATEGORY_MAP[key];
  return '';
}

function normalizeKind(raw) {
  return raw === 'post' || raw === 'file' ? raw : '';
}

function buildHomeHash({ tab = 'latest', q = '', category = '', kind = '' } = {}) {
  const p = new URLSearchParams();
  p.set('tab', tab === 'hot' ? 'hot' : 'latest');
  if (q) p.set('q', q);
  if (category) p.set('category', normalizeCategory(category));
  if (kind === 'post' || kind === 'file') p.set('kind', kind);
  return '#/home?' + p.toString();
}

export async function renderHome(ctxArg, query = {}) {
  const tab = query.tab === 'hot' ? 'hot' : 'latest';
  const q = (query.q || '').trim();
  const category = normalizeCategory(query.category);
  const kind = normalizeKind(query.kind);

  const params = new URLSearchParams({ tab, limit: '20', offset: '0' });
  if (q) params.set('q', q);
  if (category) params.set('category', category);
  if (kind) params.set('kind', kind);

  let feed = { posts: [], total: 0, hasMore: false };
  let hotList = [];
  let categories = [];
  let pinnedPosts = [];
  try {
    const [cats, feedRes, hotRes, pinRes] = await Promise.all([
      ctxArg.refreshCategories(),
      // 首页四个请求都走缓存：1 分钟内重进首页直接命中，重开浏览器时先用上次的数据秒开
      api('/api/posts?' + params.toString(), { cacheMs: 60000, persist: true, retries: 2 }),
      api('/api/posts?tab=hot&limit=5', { cacheMs: 120000, persist: true, retries: 1 }),
      api('/api/posts?pinned=1&limit=3', { cacheMs: 30000, persist: true, retries: 1 }).catch(() => ({ posts: [] })),
    ]);
    categories = (cats && cats.length ? cats : (ctxArg.state.categories || []));
    feed = feedRes;
    hotList = hotRes.posts || [];
    pinnedPosts = (pinRes.posts || []).filter((p) => p.pinned !== false);
  } catch (err) {
    return {
      html: `${mobileHeader('芜湖一中校园圈')}<div class="card">${emptyState('info', '加载失败', err.message, `<button class="btn btn-primary" id="home-retry">重试</button>`)}</div>`,
      mount(page) {
        const btn = page.querySelector('#home-retry');
        if (btn) btn.addEventListener('click', () => ctx.navigate(buildHomeHash({ tab, q, category, kind })));
      },
    };
  }

  const allCategories = categories.slice(0, 7);
  const activeCat = allCategories.find((c) => c.id === category) || null;
  const moderator = canModerate(ctxArg.state.user);
  const listHtml = feed.posts.length
    ? feed.posts.map((p) => postCardHtml(p, { query: q, allowDelete: true, canModerate: moderator })).join('')
    : '';

  const totalPosts = allCategories.reduce((sum, c) => sum + (Number(c.postCount) || 0), 0);
  const totalFiles = allCategories.reduce((sum, c) => sum + (Number(c.fileCount) || 0), 0);

  // 热门话题（取热议帖子的标签，最多 6 个）
  const hotTags = [];
  for (const p of hotList) {
    for (const t of (p.tags || [])) {
      if (t && !hotTags.includes(t)) hotTags.push(t);
      if (hotTags.length >= 6) break;
    }
    if (hotTags.length >= 6) break;
  }

  const hasFilter = !!(q || category || kind);
  const kindLabel = kind === 'file' ? '文件库' : kind === 'post' ? '帖子' : '';

  const allActive = !category;
  const allCard = `<a class="card cat-card home-cat-card home-cat-all ${allActive ? 'active' : ''}" href="${buildHomeHash({ tab, q, kind })}" style="--chip:var(--primary)" aria-pressed="${allActive ? 'true' : 'false'}">
    <span class="cat-emoji">${icon('grid')}</span>
    <span class="cat-info">
      <h3>全部</h3>
      <span class="cat-count">${totalPosts} 篇${totalFiles ? ` · ${totalFiles} 资料` : ''}</span>
    </span>
    <span class="cat-arrow">${icon(allActive ? 'check' : 'next')}</span>
  </a>`;
  const catCards = allCard + allCategories.map((c) => {
    const active = category === c.id;
    const targetCat = active ? '' : c.id;
    const fileCount = Number(c.fileCount) || 0;
    const metaText = `${Number(c.postCount) || 0} 篇${fileCount ? ` · ${fileCount} 资料` : ''}`;
    return `<a class="card cat-card home-cat-card ${active ? 'active' : ''}" href="${buildHomeHash({ tab, q, category: targetCat, kind })}" style="--chip:${escapeHtml(c.color)}" aria-pressed="${active ? 'true' : 'false'}">
      <span class="cat-emoji">${c.emoji || '📁'}</span>
      <span class="cat-info">
        <h3>${escapeHtml(c.name)}</h3>
        <p>${escapeHtml(c.desc || '')}</p>
        <span class="cat-count">${metaText}</span>
      </span>
      <span class="cat-arrow">${icon(active ? 'check' : 'next')}</span>
    </a>`;
  }).join('');

  const pinnedList = Array.isArray(pinnedPosts) ? pinnedPosts.filter(Boolean).slice(0, 3) : [];
  const pinnedHtml = pinnedList.length ? `<section class="card pinned-box" aria-label="置顶内容">
    ${pinnedList.map((p, i) => {
      const pa = p.author || { nickname: '校园小助手' };
      return `<a class="pinned-link" href="#/post/${escapeHtml(p.id)}">
      <span class="pinned-flag">${icon('pin')}<span>${pinnedList.length > 1 ? `置顶 ${i + 1}` : '置顶'}</span></span>
      <span class="pinned-body">
        <span class="pinned-title">${escapeHtml(p.title)}</span>
        <span class="pinned-excerpt">${escapeHtml(p.excerpt || '')}</span>
        <span class="pinned-meta">
          <span>${escapeHtml(pa.nickname)}</span>
          <span>${icon('heart')} ${Number(p.likeCount) || 0}</span>
          <span>${icon('comment')} ${Number(p.commentCount) || 0}</span>
        </span>
      </span>
      <span class="pinned-arrow">${icon('next')}</span>
    </a>`;
    }).join('')}
  </section>` : '';

  const kindPills = [
    { id: '', label: '全部', ic: 'grid' },
    { id: 'post', label: '帖子', ic: 'compose' },
    { id: 'file', label: '文件库', ic: 'folder' },
  ].map((k) => `<a class="kind-pill ${kind === k.id ? 'active' : ''}" href="${buildHomeHash({ tab, q, category, kind: k.id })}">${icon(k.ic)}<span>${k.label}</span></a>`).join('');

  const filterParts = [];
  if (activeCat) filterParts.push(`<span class="filter-tag" style="--chip:${escapeHtml(activeCat.color)}">${activeCat.emoji || ''} ${escapeHtml(activeCat.name)}</span>`);
  if (kindLabel) filterParts.push(`<span class="filter-tag">${kind === 'file' ? icon('folder') : icon('compose')} ${kindLabel}</span>`);
  if (q) filterParts.push(`<span class="filter-tag">${icon('search')} “${escapeHtml(q)}”</span>`);

  const filterBanner = hasFilter ? `<div class="search-banner filter-banner">
      ${icon('search')}<span class="filter-banner-text">当前筛选：${filterParts.join('')}</span>
      <a href="${buildHomeHash({ tab: 'latest' })}" class="search-banner-clear">清除全部</a>
    </div>` : '';

  const sidebarHtml = `<aside class="home-aside">
    <section class="card aside-card">
      <div class="aside-title">${icon('sparkles')} 校园热议</div>
      <div class="hot-list">
        ${hotList.map((p, i) => `<a class="hot-item" href="#/post/${escapeHtml(p.id)}">
          <span class="hot-rank r${i + 1}">${i + 1}</span>
          <span class="hot-body">
            <span class="hot-title">${escapeHtml(p.title)}</span>
            <span class="hot-meta">${icon('heart')} ${p.likeCount} · ${icon('comment')} ${p.commentCount}</span>
          </span>
        </a>`).join('') || '<div class="aside-empty">暂时还没有热门帖子</div>'}
      </div>
    </section>
    <section class="card aside-card">
      <div class="aside-title">${icon('grid')} 热门栏目</div>
      <div class="aside-cats">
        ${allCategories.map((c) => `<a class="aside-cat ${category === c.id ? 'active' : ''}" href="${buildHomeHash({ tab, q, category: category === c.id ? '' : c.id, kind })}" style="--chip:${escapeHtml(c.color)}">
          <span class="aside-cat-emoji">${c.emoji || '📁'}</span><span>${escapeHtml(c.name)}</span>
        </a>`).join('')}
      </div>
    </section>
    <section class="card aside-card aside-welcome">
      <div class="aside-title">${icon('bell')} 校园公告</div>
      <p>友善发言、文明交流，不发布广告与不实信息。发帖或分享文件库时选择合适栏目，更容易被同学看到哦～</p>
      <div class="aside-compose-actions">
        <button class="btn btn-primary btn-block" id="side-compose" type="button">${icon('plus')}<span>发布内容</span></button>
      </div>
    </section>
  </aside>`;

  const emptyAction = hasFilter
    ? `<a class="btn btn-primary" href="${buildHomeHash({ tab: 'latest' })}">清除筛选</a>`
    : `<button class="btn btn-primary" id="home-empty-compose" type="button">${icon('plus')}<span>发布内容</span></button>`;

  const html = `${mobileHeader('芜湖一中校园圈', `<a class="icon-btn" href="#/games" aria-label="桌游中心" title="桌游中心">${icon('dice')}</a><a class="icon-btn" href="#/me" aria-label="我的">${icon('user')}</a>`, '芜湖一中 · 始于 1765')}
  <div class="home-layout">
    <div class="home-main">
      <section class="home-hero">
        <img class="home-hero-emblem" src="./icons/school-emblem.png" alt="" aria-hidden="true">
        <span class="home-hero-orb orb-1" aria-hidden="true"></span>
        <span class="home-hero-orb orb-2" aria-hidden="true"></span>
        <span class="home-hero-emoji he-1" aria-hidden="true">📚</span>
        <span class="home-hero-emoji he-2" aria-hidden="true">🎲</span>
        <span class="home-hero-emoji he-3" aria-hidden="true">📦</span>
        <div class="home-hero-top">
          <div class="home-hero-text">
            <span class="eyebrow">芜湖一中 · CAMPUS CIRCLE</span>
            <h1>发现校园里的<span>新鲜事</span></h1>
            <p>发帖分享、上传文件库资料、搜索话题，看看大家最近都在聊什么</p>
          </div>
          <div class="home-hero-stats" aria-label="芜湖一中校园圈数据">
            <div class="hero-stat"><b>${totalPosts}</b><span>篇内容</span></div>
            <div class="hero-stat"><b>${totalFiles}</b><span>个文件库</span></div>
            <div class="hero-stat"><b>${allCategories.length || 7}</b><span>个栏目</span></div>
          </div>
        </div>
        <form class="home-search" id="home-search" role="search">
          ${icon('search')}
          <input id="home-q" name="q" placeholder="搜索帖子、文件库资料、话题或作者…" value="${escapeHtml(q)}" maxlength="40" autocomplete="off">
          <button class="btn btn-primary btn-sm" type="submit">搜索</button>
        </form>
        ${hotTags.length ? `<div class="home-hot-tags" aria-label="热门话题">
          <span class="hot-tags-label">${icon('sparkles')} 热门话题</span>
          ${hotTags.map((t) => `<a class="hot-tag" href="${buildHomeHash({ tab: 'latest', q: t })}">#${escapeHtml(t)}</a>`).join('')}
        </div>` : ''}
      </section>

      <section class="card home-cats-panel" aria-label="校园栏目">
        <div class="home-cats-head">
          <div>
            <h2>${icon('grid')} 校园栏目</h2>
            <p>学习、资源、求助、挂失、交易、表白、其他，点栏目卡片直接筛选</p>
          </div>
          ${category ? `<a class="home-cats-clear" href="${buildHomeHash({ tab, q, kind })}">查看全部</a>` : ''}
        </div>
        <div class="cat-grid home-cat-grid">${catCards}</div>
      </section>

      ${pinnedHtml}

      <div class="kind-filter" aria-label="内容类型">
        <span class="kind-filter-label">${icon('book')} 内容类型</span>
        <div class="kind-pills">${kindPills}</div>
      </div>

      <div class="feed-head">
        <div class="feed-tabs">
          <a class="feed-tab ${tab === 'latest' ? 'active' : ''}" href="${buildHomeHash({ tab: 'latest', q, category, kind })}">${icon('sparkles')} 最新</a>
          <a class="feed-tab ${tab === 'hot' ? 'active' : ''}" href="${buildHomeHash({ tab: 'hot', q, category, kind })}">${icon('bell')} 最热</a>
        </div>
        <span class="feed-count">${hasFilter ? `找到 <b>${feed.total}</b> 条相关内容` : `共 <b>${feed.total}</b> 篇内容`}</span>
      </div>

      ${filterBanner}

      <div id="feed-list" class="post-list">
        ${listHtml || emptyState(q ? 'search' : 'compose', hasFilter ? '没有找到相关内容' : '还没有内容', hasFilter ? '换个栏目、内容类型或关键词试试吧～' : '来发布第一条帖子或文件库资料，开启校园话题吧！', emptyAction)}
      </div>
      <div class="load-more-wrap">
        <button class="btn btn-ghost btn-block" id="load-more" ${feed.hasMore ? '' : 'hidden'}>加载更多</button>
        <div class="list-end" id="list-end" ${feed.hasMore ? 'hidden' : ''}>— 已经到底啦 —</div>
      </div>
    </div>
    ${sidebarHtml}
  </div>
  <button class="fab" id="home-fab" type="button" aria-label="发布内容" title="发布内容">${icon('plus')}</button>`;

  return {
    html,
    mount(page) {
      const searchForm = page.querySelector('#home-search');
      const qInput = page.querySelector('#home-q');
      searchForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const value = qInput.value.trim();
        ctx.navigate(buildHomeHash({ tab, q: value, category, kind }));
      });

      const feedList = page.querySelector('#feed-list');
      bindPostActions(feedList, {
        allowDelete: true,
        canModerate: moderator,
        onDeleted() {
          const totalEl = page.querySelector('.feed-count b');
          if (totalEl) totalEl.textContent = String(Math.max(0, Number(totalEl.textContent) - 1));
          ctx.refreshCategories();
          ctx.refreshMe();
        },
        onPinned() {
          ctx.refreshCategories();
        },
      });

      const loadMore = page.querySelector('#load-more');
      const listEnd = page.querySelector('#list-end');
      let offset = feed.posts.length;
      let loading = false;
      if (loadMore) {
        loadMore.addEventListener('click', async () => {
          if (loading) return;
          loading = true;
          loadMore.disabled = true;
          const original = loadMore.innerHTML;
          loadMore.innerHTML = '<span class="spinner"></span><span>加载中…</span>';
          try {
            const p = new URLSearchParams({ tab, limit: '20', offset: String(offset) });
            if (q) p.set('q', q);
            if (category) p.set('category', category);
            if (kind) p.set('kind', kind);
            const res = await api('/api/posts?' + p.toString());
            if (res.posts.length) {
              feedList.insertAdjacentHTML('beforeend', res.posts.map((post) => postCardHtml(post, { query: q, allowDelete: true, canModerate: moderator })).join(''));
              offset += res.posts.length;
            }
            if (!res.hasMore) {
              loadMore.hidden = true;
              listEnd.hidden = false;
            } else {
              loadMore.disabled = false;
              loadMore.innerHTML = original;
            }
          } catch (err) {
            toast(err.message, 'error');
            loadMore.disabled = false;
            loadMore.innerHTML = original;
          } finally {
            loading = false;
          }
        });
      }

      const openCompose = (k) => ctx.openComposer({
        kind: k === 'file' ? 'file' : 'post',
        categoryId: category || undefined,
        onCreated: (post) => ctx.navigate('#/post/' + post.id),
      });
      const fab = page.querySelector('#home-fab');
      if (fab) fab.addEventListener('click', () => openCompose(kind === 'file' ? 'file' : 'post'));
      const sideCompose = page.querySelector('#side-compose');
      if (sideCompose) sideCompose.addEventListener('click', () => openCompose(kind === 'file' ? 'file' : 'post'));
      const emptyCompose = page.querySelector('#home-empty-compose');
      if (emptyCompose) emptyCompose.addEventListener('click', () => openCompose(kind === 'file' ? 'file' : 'post'));
    },
  };
}
