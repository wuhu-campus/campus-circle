// 圈主管理：查看 / 创建 / 注销账号，设置管理员（仅圈主可进入）

import { icon, escapeHtml, avatarHtml, fmtRelative, toast, confirmDialog, roleOf, canModerate } from '../ui.js';
import { api } from '../api.js';
import { ctx } from '../context.js';
import { mobileHeader, emptyState } from '../components.js';

function reloadHash(q) {
  return '#/admin' + (q ? '?q=' + encodeURIComponent(q) + '&t=' + Date.now() : '?t=' + Date.now());
}

// 复制「账号 + 注册键」：剪贴板 API 不可用（非 HTTPS / 旧浏览器）时退回 execCommand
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
  toast(ok ? '账号 + 注册键已复制' : '复制失败，请手动抄写', ok ? 'success' : 'error');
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
      actions.push(`<button class="btn btn-ghost btn-sm" data-register-key-user="${escapeHtml(u.id)}" data-register-key-name="${escapeHtml(u.nickname)}">
        ${icon('link')}<span>注册键</span>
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
        <div class="admin-row-meta dim">${u.hasPassword ? '已设密码' : (u.hasRegisterKey ? '待激活 · 用注册键进入' : '待激活 · 还没有注册键')}${u.registerKeyUsedAt ? ' · 注册键已用过' : ''} · 注册 ${u.createdAt ? fmtRelative(u.createdAt) : '—'} · 最近登录 ${u.lastLoginAt ? fmtRelative(u.lastLoginAt) : '从未'}</div>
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
        <h3>${icon('plus')} 给同学开账号</h3>
        <p class="admin-hint">只填昵称就行：系统顺次发账号编号，并生成一枚<strong>注册键</strong>（形如 ABCD-2345）。把「账号 + 注册键」转给本人，他首次进入后可自己决定要不要设置密码、绑定邮箱。</p>
        <form id="admin-create-form" class="admin-form">
          <label>昵称<input id="admin-nickname" maxlength="16" placeholder="如：高一(3)班 小周" required></label>
          <label>手机号<input id="admin-phone" inputmode="numeric" maxlength="11" placeholder="选填，11 位手机号"></label>
          <label class="admin-form-check"><input type="checkbox" id="admin-as-admin"> 同时设为管理员</label>
          <button class="btn btn-primary" type="submit" id="admin-create-submit">${icon('plus')}<span>创建账号</span></button>
        </form>
        <div class="admin-create-result" id="admin-create-result" hidden></div>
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

      const form = page.querySelector('#admin-create-form');
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const submit = page.querySelector('#admin-create-submit');
        const nickname = page.querySelector('#admin-nickname').value.trim();
        const phone = page.querySelector('#admin-phone').value.trim();
        const asAdmin = page.querySelector('#admin-as-admin').checked;
        submit.disabled = true;
        try {
          const res = await api('/api/admin/users', {
            method: 'POST',
            body: { nickname, phone, role: asAdmin ? 'admin' : 'member' },
          });
          const box = page.querySelector('#admin-create-result');
          box.hidden = false;
          box.innerHTML = `${icon('check')}<span>已开好 <b>${escapeHtml(res.user.nickname)}</b>：
            账号 <code class="admin-key">${escapeHtml(String(res.user.accountNo || ''))}</code>
            注册键 <code class="admin-key">${escapeHtml(res.registerKey || '')}</code>
            <button class="btn btn-ghost btn-sm" id="admin-copy-cred">${icon('link')}<span>复制账号 + 注册键</span></button>
            <br><small class="dim">把这两样转给本人；他首次进入后可自选设置密码、绑定邮箱。注册键显示这一次，丢了就点他那一行的「注册键」重新生成。</small></span>`;
          const copyBtn = box.querySelector('#admin-copy-cred');
          if (copyBtn) {
            copyBtn.addEventListener('click', () => {
              const text = `账号 ${res.user.accountNo}　注册键 ${res.registerKey}`;
              copyText(text, copyBtn);
            });
          }
          toast('账号已创建', 'success');
          form.reset();
          setTimeout(() => ctx.navigate(reloadHash('')), 2600);
        } catch (err) {
          toast(err.message, 'error');
        } finally {
          submit.disabled = false;
        }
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
        const keyBtn = e.target.closest('[data-register-key-user]');
        if (keyBtn) {
          const id = keyBtn.dataset.registerKeyUser;
          const name = keyBtn.dataset.registerKeyName || '该账号';
          const ok = await confirmDialog({
            title: '生成注册键',
            text: `给「${name}」生成一枚新的注册键。旧注册键立即作废，新的只显示这一次。确定吗？`,
            confirmText: '生成',
          });
          if (!ok) return;
          keyBtn.disabled = true;
          try {
            const res = await api(`/api/admin/users/${id}/register-key`, { method: 'POST', body: {} });
            const line = keyBtn.closest('.admin-row-actions');
            if (line) {
              let out = line.querySelector('.admin-key-out');
              if (!out) {
                out = document.createElement('div');
                out.className = 'admin-key-out';
                line.appendChild(out);
              }
              out.innerHTML = `<span>账号 <code class="admin-key">${escapeHtml(String(res.user.accountNo || ''))}</code> 注册键 <code class="admin-key">${escapeHtml(res.registerKey || '')}</code></span>`;
              const copy = document.createElement('button');
              copy.className = 'btn btn-ghost btn-sm';
              copy.innerHTML = `${icon('link')}<span>复制</span>`;
              copy.addEventListener('click', () => copyText(`账号 ${res.user.accountNo}　注册键 ${res.registerKey}`, copy));
              out.appendChild(copy);
            }
            toast('注册键已生成，只显示这一次', 'success');
          } catch (err) {
            toast(err.message, 'error');
          } finally {
            keyBtn.disabled = false;
          }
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
