// 圈主管理：查看 / 创建 / 注销账号，设置管理员（仅圈主可进入）

import { icon, escapeHtml, avatarHtml, fmtRelative, toast, confirmDialog, roleOf, canModerate } from '../ui.js';
import { api } from '../api.js';
import { ctx } from '../context.js';
import { mobileHeader, emptyState } from '../components.js';

function reloadHash(q) {
  return '#/admin' + (q ? '?q=' + encodeURIComponent(q) + '&t=' + Date.now() : '?t=' + Date.now());
}

// 复制账号编号：剪贴板 API 不可用（非 HTTPS / 旧浏览器）时退回 execCommand
async function copyText(text, btn) {
  let ok = false;
  try {
    await navigator.clipboard.writeText(text);
    ok = true;
  } catch (_) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      ok = document.execCommand('copy');
      document.body.removeChild(ta);
    } catch (_) { ok = false; }
  }
  toast(ok ? '账号编号已复制' : '复制失败，请手动抄写', ok ? 'success' : 'error');
  if (ok && btn) {
    const old = btn.innerHTML;
    btn.innerHTML = `${icon('check')}<span>已复制</span>`;
    setTimeout(() => { btn.innerHTML = old; }, 1600);
  }
}

function roleTag(role) {
  if (role === 'owner') return `<span class="role-badge role-owner role-badge-sm">${icon('crown')}<span>圈主</span></span>`;
  if (role === 'admin') return `<span class="role-badge role-admin role-badge-sm">${icon('shield')}<span>管理员</span></span>`;
  return '<span class="role-plain">成员</span>';
}

function userRowHtml(u, meId) {
  const isSelf = u.id === meId;
  const isOwner = u.role === 'owner';
  const actions = [];
  if (!isOwner) {
    actions.push(`<button class="btn btn-ghost btn-sm" data-role-user="${escapeHtml(u.id)}" data-role="${u.role === 'admin' ? 'member' : 'admin'}">
      ${icon('shield')}<span>${u.role === 'admin' ? '取消管理员' : '设为管理员'}</span>
    </button>`);
    if (!isSelf) {
      actions.push(`<button class="btn btn-ghost btn-sm ${u.disabled ? '' : 'danger-text'}" data-disable-user="${escapeHtml(u.id)}" data-disabled="${u.disabled ? '1' : '0'}">
        ${icon(u.disabled ? 'refresh' : 'lock')}<span>${u.disabled ? '恢复账号' : '注销账号'}</span>
      </button>`);
    }
    if (!isSelf && !u.disabled) {
      actions.push(`<button class="btn btn-ghost btn-sm" data-copy-account="${escapeHtml(String(u.accountNo || ''))}" data-copy-name="${escapeHtml(u.nickname)}">
        ${icon('link')}<span>复制编号</span>
      </button>`);
    }
    if (!isSelf && !u.disabled) {
      actions.push(`<button class="btn btn-ghost btn-sm" data-owner-user="${escapeHtml(u.id)}" data-owner-name="${escapeHtml(u.nickname)}">
        ${icon('crown')}<span>转让圈主</span>
      </button>`);
    }
  }
  return `<article class="admin-row${u.disabled ? ' is-disabled' : ''}" data-user-id="${escapeHtml(u.id)}">
    <a class="admin-row-head admin-row-link" href="#/user/${escapeHtml(u.id)}" title="查看 ${escapeHtml(u.nickname)} 的个人主页">
      ${avatarHtml({ id: u.id, nickname: u.nickname, avatar: u.avatar, color: u.color, role: u.role, prefs: null }, 'md')}
      <div class="admin-row-info">
        <div class="admin-row-name">${escapeHtml(u.nickname)}${roleTag(u.role)}${u.isTest ? '<span class="admin-test-tag" title="这是用来测试的账号，普通用户看不到这个标识">测试号</span>' : ''}${u.disabled ? '<span class="admin-disabled-tag">已停用</span>' : ''}</div>
        <div class="admin-row-meta">${escapeHtml(u.accountLabel || '')}${u.email ? ' · ' + escapeHtml(u.email) : ''}${u.phone ? ' · ' + escapeHtml(u.phone) : ''} · Lv.${u.level || 1} · ${u.postCount || 0} 篇内容</div>
        <div class="admin-row-meta dim">${u.hasPassword ? '已设密码 · 用「账号 + 密码」登录' : '未设密码（旧版预发号，激活通道已停用，请他走「首次进入」自助注册）'} · 注册 ${u.createdAt ? fmtRelative(u.createdAt) : '—'} · 最近登录 ${u.lastLoginAt ? fmtRelative(u.lastLoginAt) : '从未'}</div>
      </div>
      <span class="admin-row-go">${icon('next')}<span>主页</span></span>
    </a>
    ${actions.length ? `<div class="admin-row-actions">${actions.join('')}</div>` : ''}
  </article>`;
}

function summaryHtml(users) {
  const ownerN = users.filter((u) => u.role === 'owner').length;
  const adminN = users.filter((u) => u.role === 'admin').length;
  const disabledN = users.filter((u) => u.disabled).length;
  const testN = users.filter((u) => u.isTest).length;
  return `<div class="admin-stats">
    <div class="admin-stat"><b>${users.length}</b><span>账号总数</span></div>
    <div class="admin-stat"><b>${ownerN}</b><span>圈主</span></div>
    <div class="admin-stat"><b>${adminN}</b><span>管理员</span></div>
    <div class="admin-stat"><b>${testN}</b><span>测试号</span></div>
    <div class="admin-stat"><b>${disabledN}</b><span>已停用</span></div>
  </div>`;
}

export async function renderAdmin(ctxArg, query = {}) {
  const user = ctxArg.state.user;
  if (!user) {
    ctxArg.navigate('#/login');
    return { html: '' };
  }
  if (roleOf(user) !== 'owner') {
    return {
      html: `${mobileHeader('圈主管理', `<a class="icon-btn" href="#/me" aria-label="返回">${icon('back')}</a>`)}
        <div class="card">${emptyState('crown', '这里是圈主专属', '当前账号不是圈主，无法查看账号管理。内容管理（置顶 / 删除）由圈主或管理员在帖子上直接操作。', `<a class="btn btn-primary" href="#/home">返回首页</a>`)}</div>`,
    };
  }

  const q = String(query.q || '');
  let data;
  try {
    data = await api('/api/admin/users' + (q ? '?q=' + encodeURIComponent(q) : ''), { cacheMs: 0 });
  } catch (err) {
    return {
      html: `${mobileHeader('圈主管理', `<a class="icon-btn" href="#/me" aria-label="返回">${icon('back')}</a>`)}
        <div class="card">${emptyState('info', '账号列表加载失败', err.message, `<button class="btn btn-primary" id="admin-retry">重试</button>`)}</div>`,
      mount(page) {
        const btn = page.querySelector('#admin-retry');
        if (btn) btn.addEventListener('click', () => ctx.navigate('#/admin?t=' + Date.now()));
      },
    };
  }

  const users = data.users || [];
  const listHtml = users.length
    ? users.map((u) => userRowHtml(u, user.id)).join('')
    : emptyState('users', '没有匹配的账号', q ? '换个昵称、账号编号或邮箱试试' : '还没有其他账号');

  const html = `${mobileHeader('圈主管理', `<a class="icon-btn" href="#/me" aria-label="返回我的">${icon('back')}</a>`, '账号 · 管理员 · 置顶')}
    <div class="admin-page">
      <section class="card admin-hero">
        <div class="admin-hero-text">
          <span class="eyebrow">${icon('crown')} 圈主专属</span>
          <h3>你拥有这个圈子的最高权限</h3>
          <p>可删除任意内容、设置置顶、创建与注销账号、任命管理员，也可以把圈主转让给别人。</p>
        </div>
        ${summaryHtml(users)}
      </section>

      <section class="card admin-create">
        <h3>${icon('info')} 账号怎么开</h3>
        <p class="admin-hint">注册已改成<strong>自助发号</strong>：同学自己打开网页 →「首次进入」→ 设个密码，系统当场按顺序发一个账号编号给他，<strong>不需要圈主先发编号</strong>，也不需要注册键。</p>
        <p class="admin-hint">要给人管理员权限，就在下面的账号列表里找到这位同学（他已经自己注册好），点「设为管理员」。</p>
      </section>

      <section class="card admin-list-card">
        <div class="admin-list-head">
          <h3>${icon('users')} 账号列表</h3>
          <form id="admin-search" class="admin-search">
            ${icon('search')}
            <input id="admin-q" placeholder="搜索昵称、账号编号或邮箱" value="${escapeHtml(q)}">
          </form>
        </div>
        <div id="admin-list" class="admin-list">${listHtml}</div>
      </section>
    </div>`;

  return {
    html,
    mount(page) {
      const search = page.querySelector('#admin-search');
      search.addEventListener('submit', (e) => {
        e.preventDefault();
        const value = page.querySelector('#admin-q').value.trim();
        ctx.navigate('#/admin' + (value ? '?q=' + encodeURIComponent(value) : '') + '&t=' + Date.now());
      });

      const list = page.querySelector('#admin-list');
      list.addEventListener('click', async (e) => {
        const roleBtn = e.target.closest('[data-role-user]');
        if (roleBtn) {
          const id = roleBtn.dataset.roleUser;
          const role = roleBtn.dataset.role;
          roleBtn.disabled = true;
          try {
            await api(`/api/admin/users/${id}/role`, { method: 'POST', body: { role } });
            toast(role === 'admin' ? '已设为管理员' : '已取消管理员', 'success');
            ctx.navigate(reloadHash(q));
          } catch (err) {
            toast(err.message, 'error');
            roleBtn.disabled = false;
          }
          return;
        }
        const copyAccBtn = e.target.closest('[data-copy-account]');
        if (copyAccBtn) {
          const no = copyAccBtn.dataset.copyAccount || '';
          if (!no) {
            toast('这个账号还没有编号', 'error');
            return;
          }
          copyText(no, copyAccBtn);
          return;
        }
        const ownerBtn = e.target.closest('[data-owner-user]');
        if (ownerBtn) {
          const id = ownerBtn.dataset.ownerUser;
          const name = ownerBtn.dataset.ownerName || '该账号';
          const ok = await confirmDialog({
            title: '转让圈主',
            text: `转让后「${name}」成为圈主，你的账号自动变为管理员（仍可置顶与删帖，但不能再管理账号）。确定转让吗？`,
            confirmText: '转让',
            danger: true,
          });
          if (!ok) return;
          ownerBtn.disabled = true;
          try {
            await api(`/api/admin/users/${id}/owner`, { method: 'POST', body: {} });
            toast(`圈主已转让给 ${name}`, 'success');
            ctx.navigate(reloadHash(q));
          } catch (err) {
            toast(err.message, 'error');
            ownerBtn.disabled = false;
          }
          return;
        }
        const disBtn = e.target.closest('[data-disable-user]');
        if (disBtn) {
          const id = disBtn.dataset.disableUser;
          const disabled = disBtn.dataset.disabled === '1';
          const ok = await confirmDialog({
            title: disabled ? '恢复账号' : '注销账号',
            text: disabled
              ? '恢复后该账号可以重新登录。确定恢复吗？'
              : '注销后该账号立即掉线且无法再登录，内容与好友关系保留。确定注销吗？',
            confirmText: disabled ? '恢复' : '注销',
            danger: !disabled,
          });
          if (!ok) return;
          disBtn.disabled = true;
          try {
            await api(`/api/admin/users/${id}/disabled`, { method: 'POST', body: { disabled: !disabled } });
            toast(disabled ? '账号已恢复' : '账号已注销', 'success');
            ctx.navigate(reloadHash(q));
          } catch (err) {
            toast(err.message, 'error');
            disBtn.disabled = false;
          }
        }
      });
    },
  };
}