// 登录页：QQ 号 + 密码登录 / 注册（自建账号，无需 QQ 互联开发者）
// 同时兼容：真实 QQ 互联 OAuth、演示模式免密登录（由后端 auth/config 开关控制）

import { icon, qqLogo, escapeHtml, openModal, closeModal, toast, brandMarkHtml } from '../ui.js';
import { api } from '../api.js';
import { ctx } from '../context.js';
import { LOCAL_PACKAGE_URL } from '../download-info.js';

export function renderLogin(errorMsg) {
  const cfg = ctx.state.authConfig || { demo: true };
  const qqConfigured = !!cfg.qqConfigured;
  const demoLogin = cfg.demoLogin !== undefined
    ? !!cfg.demoLogin
    : (!!cfg.demo && !qqConfigured);
  const passwordLogin = !!cfg.passwordLogin;
  const showQqButton = qqConfigured || demoLogin;

  return `<div class="login-page">
    <section class="login-hero">
      <img class="login-hero-emblem" src="./icons/school-emblem.png" alt="" aria-hidden="true">
      <div class="login-hero-deco d1">📚</div>
      <div class="login-hero-deco d2">🏀</div>
      <div class="login-hero-deco d3">🍜</div>
      <div class="login-hero-deco d4">🎭</div>
      <div class="login-brand">
        ${brandMarkHtml('lg')}
        <span class="login-brand-text">芜湖一中校园圈<small>WUHU NO.1 HIGH SCHOOL · EST. 1765</small></span>
      </div>
      <span class="school-chip">${icon('sparkles')} 芜湖一中 · 始于 1765</span>
      <h1>记录芜湖一中的<br><em>每一个精彩瞬间</em></h1>
      <p class="login-sub">发帖与文件库 · 校园栏目 · 桌游中心 · 签到升级</p>
      <div class="login-features">
        <div class="lf-item"><span>${icon('compose')}</span><div><b>帖子与文件库</b><small>分享日常动态，或上传课件资料供同学下载</small></div></div>
        <div class="lf-item"><span>${icon('grid')}</span><div><b>校园栏目</b><small>学习、资源、求助、挂失、交易、表白、其他</small></div></div>
        <div class="lf-item"><span>${icon('dice')}</span><div><b>桌游中心</b><small>象棋、五子棋直接开局，狼人杀等聚会发牌工具</small></div></div>
        <div class="lf-item"><span>${icon('trophy')}</span><div><b>签到与我的库</b><small>每日签到升级，收藏、下载、历史统一收进我的库</small></div></div>
      </div>
    </section>
    <section class="login-panel">
      <div class="login-card">
        <div class="login-card-head">
          <h2>欢迎来到芜湖一中校园圈</h2>
          <p>${passwordLogin ? '使用 QQ 号 + 密码登录 / 注册' : '使用 QQ 账号一键登录 / 注册'}</p>
        </div>
        ${errorMsg ? `<div class="form-error">${escapeHtml(errorMsg)}</div>` : ''}
        ${passwordLogin ? `
        <form class="login-password-form" id="password-login-form" novalidate>
          <div class="auth-mode-tabs" role="tablist" aria-label="登录或注册">
            <button type="button" class="auth-mode-tab active" data-auth-mode="login" role="tab" aria-selected="true">登录</button>
            <button type="button" class="auth-mode-tab" data-auth-mode="register" role="tab" aria-selected="false">注册新账号</button>
          </div>
          <div class="field">
            <label for="login-qq">QQ 号</label>
            <input id="login-qq" name="qqNumber" inputmode="numeric" maxlength="11" autocomplete="username" placeholder="请输入 5-11 位 QQ 号">
          </div>
          <div class="field" id="login-nick-field" hidden>
            <label for="login-nick">昵称 <span class="label-hint">注册后可在「我的」修改</span></label>
            <input id="login-nick" name="nickname" maxlength="16" autocomplete="nickname" placeholder="给自己起个昵称，例如：小明同学">
          </div>
          <div class="field" id="login-invite-field" hidden>
            <label for="login-invite">邀请码 <span class="label-hint">向班级群管理员索取</span></label>
            <input id="login-invite" name="inviteCode" maxlength="24" autocomplete="off" placeholder="例如 WHYZ-2027">
          </div>
          <div class="field">
            <label for="login-password">密码</label>
            <input id="login-password" name="password" type="password" maxlength="64" autocomplete="current-password" placeholder="6-64 位密码">
          </div>
          <div class="field" id="login-confirm-field" hidden>
            <label for="login-confirm">确认密码</label>
            <input id="login-confirm" name="confirmPassword" type="password" maxlength="64" autocomplete="new-password" placeholder="请再次输入密码">
          </div>
          <div class="form-error" id="login-error" hidden></div>
          <button class="btn btn-primary btn-lg btn-block" type="submit" id="password-submit">${icon('lock')}<span>登录</span></button>
        </form>` : ''}
        ${showQqButton ? `
          ${passwordLogin ? `<div class="login-divider"><span>或</span></div>` : ''}
          <button class="btn btn-qq btn-lg btn-block" id="btn-qq-login" type="button">
            ${qqLogo(28)}<span>${qqConfigured ? 'QQ 一键登录' : '演示模式登录（无需密码）'}</span>
          </button>
          ${qqConfigured
            ? `<p class="login-real-tip">${icon('shield')} 将跳转到 QQ 互联官方页面完成授权</p>`
            : `<div class="demo-hint">
                <span class="demo-badge">演示模式</span>
                <p>无需密码即可体验完整功能；正式使用请优先使用 QQ 号 + 密码登录。</p>
              </div>`}
        ` : ''}
        <div class="login-agree">登录即代表同意 <a href="javascript:void(0)">《用户协议》</a> 与 <a href="javascript:void(0)">《隐私政策》</a></div>
      </div>
      <div class="login-foot" style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:center">
        <span>芜湖一中校园圈 · 始于 1765</span>
        <a class="login-foot-dl" href="${LOCAL_PACKAGE_URL}" download title="下载后可在自己电脑上离线运行"
           style="display:inline-flex;align-items:center;gap:5px;font-weight:600;text-decoration:none">
          ${icon('download')}<span>下载本地端</span>
        </a>
      </div>
    </section>
  </div>`;
}

export function bindLogin(root, onSuccess) {
  const form = root.querySelector('#password-login-form');
  if (form) bindPasswordForm(root, form, onSuccess);

  const btn = root.querySelector('#btn-qq-login');
  if (!btn) return;
  btn.addEventListener('click', async () => {
    const cfg = ctx.state.authConfig || { demo: true };
    if (cfg.qqConfigured) {
      btn.disabled = true;
      try {
        const res = await api('/api/auth/qq/url');
        if (res.url) {
          window.location.href = res.url;
          return;
        }
        // 服务端未配置真实 QQ，退回演示弹窗
        openDemoModal(onSuccess);
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        btn.disabled = false;
      }
      return;
    }
    openDemoModal(onSuccess);
  });
}

function bindPasswordForm(root, form, onSuccess) {
  const qqInput = form.querySelector('#login-qq');
  const nickInput = form.querySelector('#login-nick');
  const passInput = form.querySelector('#login-password');
  const confirmInput = form.querySelector('#login-confirm');
  const nickField = form.querySelector('#login-nick-field');
  const confirmField = form.querySelector('#login-confirm-field');
  const inviteField = form.querySelector('#login-invite-field');
  const inviteInput = form.querySelector('#login-invite');
  const inviteRequired = !!(ctx.state.authConfig && ctx.state.authConfig.inviteRequired);
  const errBox = form.querySelector('#login-error');
  const submitBtn = form.querySelector('#password-submit');
  let mode = 'login';

  function showErr(msg) {
    errBox.textContent = msg;
    errBox.hidden = false;
  }
  function setMode(next) {
    mode = next;
    const isRegister = mode === 'register';
    nickField.hidden = !isRegister;
    confirmField.hidden = !isRegister;
    if (inviteField) inviteField.hidden = !(isRegister && inviteRequired);
    root.querySelectorAll('.auth-mode-tab').forEach((tab) => {
      const active = tab.dataset.authMode === mode;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    submitBtn.innerHTML = isRegister
      ? `${icon('check')}<span>注册并登录</span>`
      : `${icon('lock')}<span>登录</span>`;
    passInput.setAttribute('autocomplete', isRegister ? 'new-password' : 'current-password');
    errBox.hidden = true;
  }

  root.querySelectorAll('.auth-mode-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      setMode(tab.dataset.authMode === 'register' ? 'register' : 'login');
      if (mode === 'register') qqInput.focus();
    });
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.hidden = true;
    const qqNumber = qqInput.value.trim();
    const nickname = nickInput.value.trim();
    const password = passInput.value;
    const confirm = confirmInput.value;
    const inviteCode = inviteInput ? inviteInput.value.trim() : '';
    if (!/^\d{5,11}$/.test(qqNumber)) {
      showErr('QQ 号需为 5-11 位数字');
      qqInput.focus();
      return;
    }
    if (mode === 'register') {
      if (!nickname) {
        showErr('请填写昵称');
        nickInput.focus();
        return;
      }
      if (Array.from(nickname).length > 16) {
        showErr('昵称最多 16 个字');
        nickInput.focus();
        return;
      }
    }
    const passLen = Array.from(password).length;
    if (passLen < 6 || passLen > 64) {
      showErr('密码需为 6-64 位');
      passInput.focus();
      return;
    }
    if (!password.trim()) {
      showErr('密码不能全为空格');
      passInput.focus();
      return;
    }
    if (mode === 'register' && password !== confirm) {
      showErr('两次输入的密码不一致');
      confirmInput.focus();
      return;
    }
    if (mode === 'register' && inviteRequired && !inviteCode) {
      showErr('请填写邀请码（班级群公告里提供）');
      if (inviteInput) inviteInput.focus();
      return;
    }

    submitBtn.disabled = true;
    const original = submitBtn.innerHTML;
    submitBtn.innerHTML = `<span class="spinner light"></span><span>${mode === 'register' ? '注册中…' : '登录中…'}</span>`;
    try {
      const res = mode === 'register'
        ? await api('/api/auth/qq/register', {
          method: 'POST',
          body: { qqNumber, nickname, password, inviteCode },
          silent: true,
        })
        : await api('/api/auth/qq/login', {
          method: 'POST',
          body: { qqNumber, password },
          silent: true,
        });
      closeModal();
      toast(mode === 'register' ? `注册成功，欢迎 ${res.user.nickname}！` : `欢迎回来，${res.user.nickname}！`, 'success');
      submitBtn.innerHTML = `<span class="spinner light"></span><span>正在进入…</span>`;
      Promise.resolve(onSuccess(res)).catch((err) => {
        showErr((err && err.message) || '进入失败，请重试');
        submitBtn.disabled = false;
        submitBtn.innerHTML = original;
      });
    } catch (err) {
      showErr(err.message || '操作失败，请重试');
      submitBtn.disabled = false;
      submitBtn.innerHTML = original;
    }
  });

  setTimeout(() => {
    if (!qqInput.value) qqInput.focus();
  }, 120);
}

function openDemoModal(onSuccess) {
  const quick = (ctx.state.authConfig && ctx.state.authConfig.quickAccounts) || [];
  const overlay = openModal(`
    <div class="modal-head">
      <div class="qq-modal-title">
        ${qqLogo(42)}
        <div>
          <h3>QQ 授权登录</h3>
          <p>演示模式 · 无需真实 QQ 账号</p>
        </div>
      </div>
      <button class="icon-btn" data-close aria-label="关闭">${icon('close')}</button>
    </div>
    <form class="modal-body demo-form" id="demo-login-form" novalidate>
      <div class="field">
        <label for="demo-qq">QQ 号</label>
        <input id="demo-qq" name="qqNumber" inputmode="numeric" autocomplete="off" maxlength="11" placeholder="已有 QQ 号直接登录；留空自动分配新号">
      </div>
      <div class="field">
        <label for="demo-nick">昵称 <span class="label-hint">（注册新账号时填写）</span></label>
        <input id="demo-nick" name="nickname" autocomplete="off" maxlength="16" placeholder="给自己起个昵称，例如：小明同学">
      </div>
      ${quick.length ? `<div class="quick-accounts">
        <span class="quick-label">体验账号（点一下自动填入）：</span>
        <div class="quick-list">
          ${quick.map((q) => `<button type="button" class="quick-chip" data-qq="${escapeHtml(q.qqNumber)}" data-nick="${escapeHtml(q.nickname)}"><b>${escapeHtml(q.nickname)}</b><small>QQ ${escapeHtml(q.qqNumber)}</small></button>`).join('')}
        </div>
      </div>` : ''}
      <div class="demo-note">${icon('info')}<span>演示模式不会连接真实 QQ。部署时在项目根目录创建 <code>.env</code>，填写 <code>QQ_APP_ID</code>、<code>QQ_APP_KEY</code>、<code>QQ_REDIRECT_URI</code> 后重启即可使用真实 QQ 互联授权登录。</span></div>
      <div class="form-error" id="demo-error" hidden></div>
      <button class="btn btn-qq btn-lg btn-block" type="submit" id="demo-submit">${qqLogo(24)}<span>授权登录 / 注册</span></button>
    </form>
  `, { className: 'modal-sm modal-qq' });

  const form = overlay.querySelector('#demo-login-form');
  const qqInput = overlay.querySelector('#demo-qq');
  const nickInput = overlay.querySelector('#demo-nick');
  const errBox = overlay.querySelector('#demo-error');
  const submitBtn = overlay.querySelector('#demo-submit');

  overlay.querySelectorAll('.quick-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      qqInput.value = chip.dataset.qq;
      nickInput.value = chip.dataset.nick;
      nickInput.focus();
    });
  });

  function showErr(msg) {
    errBox.textContent = msg;
    errBox.hidden = false;
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.hidden = true;
    const qqNumber = qqInput.value.trim();
    const nickname = nickInput.value.trim();
    if (qqNumber && !/^\d{5,11}$/.test(qqNumber)) {
      showErr('QQ 号需为 5-11 位数字');
      return;
    }
    if (!qqNumber && !nickname) {
      showErr('请填写昵称，或填写已有 QQ 号直接登录');
      return;
    }
    submitBtn.disabled = true;
    const original = submitBtn.innerHTML;
    submitBtn.innerHTML = '<span class="spinner light"></span><span>正在登录…</span>';
    try {
      const res = await api('/api/auth/qq/demo', { method: 'POST', body: { qqNumber, nickname } });
      closeModal();
      toast(`欢迎，${res.user.nickname}！`, 'success');
      Promise.resolve(onSuccess(res)).catch((err) => {
        toast((err && err.message) || '进入失败，请刷新页面重试', 'error');
      });
    } catch (err) {
      showErr(err.message);
      submitBtn.disabled = false;
      submitBtn.innerHTML = original;
    }
  });

  setTimeout(() => {
    if (!qqInput.value) qqInput.focus();
  }, 120);
}
