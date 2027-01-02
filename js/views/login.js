// 登录页：账号发放制
// 首次进入 = 账号编号 + 注册键（圈主发放）→ 进入后可自选「设置密码」「绑定邮箱」（都可跳过）
// 登录 = 账号编号 / 手机号 / 邮箱 + 密码
// 找回 = 邮箱验证码 + 新密码（只对已绑定邮箱的账号可用）

import { icon, escapeHtml, toast, brandMarkHtml, EMBLEM_URL } from '../ui.js';
import { api, setToken } from '../api.js';
import { ctx } from '../context.js';
import { LOCAL_PACKAGE_URL } from '../download-info.js';

export function renderLogin(errorMsg) {
  const cfg = ctx.state.authConfig || {};
  const mailConfigured = cfg.mailConfigured !== false;

  return `<div class="login-page">
    <section class="login-hero">
      <img class="login-hero-emblem" src="${EMBLEM_URL}" alt="" aria-hidden="true">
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
        <div class="lf-item"><span>${icon('trophy')}</span><div><b>签到与我的库</b><small>每日签到领积分升经验，收藏、下载、历史统一收进我的库</small></div></div>
      </div>
    </section>
    <section class="login-panel">
      <div class="login-card">
        <div class="login-card-head">
          <h2>欢迎来到芜湖一中校园圈</h2>
          <p>账号由圈主发放：首次进入用「账号 + 注册键」，进来后再决定要不要设密码、绑邮箱</p>
        </div>
        ${errorMsg ? `<div class="form-error">${escapeHtml(errorMsg)}</div>` : ''}

        <form class="login-password-form" id="password-login-form" novalidate>
          <div class="auth-mode-tabs" role="tablist" aria-label="首次进入或登录">
            <button type="button" class="auth-mode-tab active" data-auth-mode="claim" role="tab" aria-selected="true">首次进入</button>
            <button type="button" class="auth-mode-tab" data-auth-mode="login" role="tab" aria-selected="false">已有密码，登录</button>
          </div>

          <div class="field" id="login-account-field">
            <label for="login-account">账号编号 <span class="label-hint">圈主发给你的数字</span></label>
            <input id="login-account" name="accountNo" inputmode="numeric" maxlength="8" placeholder="例如 101">
          </div>

          <div class="field" id="login-key-field">
            <label for="login-register-key">注册键 <span class="label-hint">8 位，形如 ABCD-2345</span></label>
            <input id="login-register-key" name="registerKey" maxlength="12" autocomplete="off" spellcheck="false" placeholder="四位-四位，例如 ABCD-2345">
          </div>

          <div class="field" id="login-id-field" hidden>
            <label for="login-identifier">账号 / 手机号 / 邮箱</label>
            <input id="login-identifier" name="identifier" autocomplete="username" maxlength="64" placeholder="例如 101，或 138****8000，或 you@qq.com">
          </div>

          <div class="field" id="login-email-field" hidden>
            <label for="login-email">邮箱 <span class="label-hint">账号绑定的邮箱</span></label>
            <input id="login-email" name="email" type="email" autocomplete="email" maxlength="64" placeholder="例如 xiaoman@qq.com">
          </div>

          <div class="field" id="login-code-field" hidden>
            <label for="login-code">验证码</label>
            <div class="field-inline">
              <input id="login-code" name="code" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="6 位验证码">
              <button type="button" class="btn btn-ghost" id="login-code-btn">获取验证码</button>
            </div>
            <p class="field-tip" id="login-code-tip" hidden></p>
          </div>

          <div class="field" id="login-password-field">
            <label for="login-password" id="login-password-label">密码</label>
            <input id="login-password" name="password" type="password" maxlength="64" autocomplete="current-password" placeholder="6-64 位密码">
          </div>

          <div class="field" id="login-confirm-field" hidden>
            <label for="login-confirm">确认新密码</label>
            <input id="login-confirm" name="confirmPassword" type="password" maxlength="64" autocomplete="new-password" placeholder="请再次输入新密码">
          </div>

          <div class="form-error" id="login-error" hidden></div>
          <button class="btn btn-primary btn-lg btn-block" type="submit" id="password-submit">${icon('lock')}<span>进入校园圈</span></button>
          <div class="login-aux">
            <a href="javascript:void(0)" id="login-forgot">忘记密码？</a>
            <span class="login-aux-sep" id="login-aux-sep">·</span>
            <span class="login-aux-hint">没有注册键？找圈主要一个</span>
          </div>
        </form>

        <div class="login-setup" id="login-setup" hidden>
          <div class="login-setup-head">
            <b id="setup-welcome">欢迎</b>
            <span id="setup-account"></span>
          </div>
          <p class="login-setup-hint">下面两步<em>都可以跳过</em>：设密码以后用密码登录，绑邮箱以后能自己找回密码。想先逛逛就直接进站，随时可在「我的」里补上。</p>

          <div class="setup-block" id="setup-pwd-block">
            <h3>${icon('lock')} 设置密码 <span class="setup-opt" id="setup-pwd-opt">可跳过</span></h3>
            <div id="setup-pwd-form">
            <div class="field">
              <label for="setup-pwd-new">新密码 <span class="label-hint">6-64 位</span></label>
              <input id="setup-pwd-new" type="password" maxlength="64" autocomplete="new-password" placeholder="请输入新密码">
            </div>
            <div class="field">
              <label for="setup-pwd-confirm">确认密码</label>
              <input id="setup-pwd-confirm" type="password" maxlength="64" autocomplete="new-password" placeholder="请再次输入新密码">
            </div>
            <div class="form-error" id="setup-pwd-error" hidden></div>
            <button type="button" class="btn btn-ghost" id="setup-pwd-save">${icon('check')}<span>保存密码</span></button>
            </div>
            <p class="setup-ok" id="setup-pwd-done" hidden></p>
          </div>

          <div class="setup-block" id="setup-email-block">
            <h3>${icon('link')} 绑定邮箱 <span class="setup-opt" id="setup-email-opt">可跳过</span></h3>
            <div id="setup-email-form">
            <div class="field">
              <label for="setup-email">邮箱</label>
              <input id="setup-email" type="email" maxlength="64" placeholder="例如 xiaoman@qq.com">
            </div>
            <div class="field">
              <label for="setup-code">验证码</label>
              <div class="field-inline">
                <input id="setup-code" inputmode="numeric" maxlength="6" placeholder="6 位验证码">
                <button type="button" class="btn btn-ghost" id="setup-code-btn">获取验证码</button>
              </div>
              <p class="field-tip" id="setup-code-tip" hidden></p>
            </div>
            <div class="form-error" id="setup-email-error" hidden></div>
            <button type="button" class="btn btn-ghost" id="setup-email-save">${icon('check')}<span>绑定邮箱</span></button>
            </div>
            <p class="setup-ok" id="setup-email-done" hidden></p>
          </div>

          <div class="login-setup-foot">
            <button type="button" class="btn btn-primary btn-lg btn-block" id="setup-enter">${icon('next')}<span>进入校园圈</span></button>
          </div>
        </div>

        ${mailConfigured ? '' : '<p class="login-real-tip">' + icon('info') + ' 当前未配置发信服务：验证码会显示在下方提示里，配置 MAIL_API_KEY 后改为真实发邮件</p>'}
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
  if (form) bindLoginForm(root, form, onSuccess);
}

function bindLoginForm(root, form, onSuccess) {
  const accountField = root.querySelector('#login-account-field');
  const accountInput = root.querySelector('#login-account');
  const keyField = root.querySelector('#login-key-field');
  const keyInput = root.querySelector('#login-register-key');
  const idField = root.querySelector('#login-id-field');
  const idInput = root.querySelector('#login-identifier');
  const emailField = root.querySelector('#login-email-field');
  const emailInput = root.querySelector('#login-email');
  const codeField = root.querySelector('#login-code-field');
  const codeInput = root.querySelector('#login-code');
  const codeBtn = root.querySelector('#login-code-btn');
  const codeTip = root.querySelector('#login-code-tip');
  const passField = root.querySelector('#login-password-field');
  const passInput = root.querySelector('#login-password');
  const passLabel = root.querySelector('#login-password-label');
  const confirmInput = root.querySelector('#login-confirm');
  const confirmField = root.querySelector('#login-confirm-field');
  const forgotLink = root.querySelector('#login-forgot');
  const errBox = root.querySelector('#login-error');
  const submitBtn = root.querySelector('#password-submit');
  const setup = root.querySelector('#login-setup');
  let mode = 'claim';
  let setupUser = null;

  function showErr(msg) {
    errBox.textContent = msg;
    errBox.hidden = false;
  }
  function hideErr() {
    errBox.hidden = true;
  }

  function setMode(next) {
    mode = next;
    const isClaim = mode === 'claim';
    const isLogin = mode === 'login';
    const isReset = mode === 'reset';
    accountField.hidden = !isClaim;
    keyField.hidden = !isClaim;
    idField.hidden = !isLogin;
    emailField.hidden = !isReset;
    codeField.hidden = !isReset;
    passField.hidden = isClaim;
    passLabel.textContent = isReset ? '新密码' : '密码';
    passInput.setAttribute('autocomplete', isLogin ? 'current-password' : 'new-password');
    confirmField.hidden = !isReset;
    submitBtn.innerHTML = isClaim
      ? `${icon('lock')}<span>进入校园圈</span>`
      : isLogin ? `${icon('lock')}<span>登录</span>` : `${icon('refresh')}<span>重置密码</span>`;
    root.querySelectorAll('.auth-mode-tab').forEach((tab) => {
      const active = tab.dataset.authMode === mode;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    forgotLink.textContent = isLogin ? '忘记密码？' : '返回登录';
    forgotLink.hidden = isClaim;
    const auxSep = root.querySelector('#login-aux-sep');
    if (auxSep) auxSep.hidden = isClaim;
    hideErr();
  }

  root.querySelectorAll('.auth-mode-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      setMode(tab.dataset.authMode === 'login' ? 'login' : 'claim');
      if (mode === 'login') idInput.focus();
      else accountInput.focus();
    });
  });

  forgotLink.addEventListener('click', () => {
    if (mode === 'reset') {
      setMode('login');
      idInput.focus();
      return;
    }
    setMode('reset');
    emailInput.focus();
  });

  // 注册键输入自动补连字符 + 转大写，手抄不易错
  keyInput.addEventListener('input', () => {
    const raw = keyInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    keyInput.value = raw.length > 4 ? raw.slice(0, 4) + '-' + raw.slice(4) : raw;
  });

  // 找回密码发码
  codeBtn.addEventListener('click', async () => {
    hideErr();
    const email = emailInput.value.trim();
    if (!email) {
      showErr('请先填写邮箱');
      emailInput.focus();
      return;
    }
    codeBtn.disabled = true;
    const original = codeBtn.textContent;
    codeBtn.textContent = '发送中…';
    try {
      const res = await api('/api/auth/email-code', { method: 'POST', body: { email, purpose: 'reset' }, silent: true });
      if (res.devCode) {
        codeTip.hidden = false;
        codeTip.textContent = `本地未配置发信服务，本次验证码：${res.devCode}（${Math.round((res.expiresIn || 600) / 60)} 分钟内有效）`;
        codeInput.value = res.devCode;
      } else {
        codeTip.hidden = false;
        codeTip.textContent = res.message || '验证码已发送，请查收邮箱';
      }
      toast('验证码已发送', 'success');
      countdown(codeBtn);
    } catch (err) {
      showErr(err.message || '验证码发送失败');
      codeBtn.disabled = false;
      codeBtn.textContent = original;
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    hideErr();

    if (mode === 'claim') {
      const accountNo = accountInput.value.replace(/[^\d]/g, '');
      const registerKey = keyInput.value.trim();
      if (!accountNo) {
        showErr('请输入圈主给你的账号编号');
        accountInput.focus();
        return;
      }
      if (registerKey.replace(/[^A-Za-z0-9]/g, '').length !== 8) {
        showErr('请输入 8 位注册键（形如 ABCD-2345）');
        keyInput.focus();
        return;
      }
      submitBtn.disabled = true;
      const original = submitBtn.innerHTML;
      submitBtn.innerHTML = `<span class="spinner light"></span><span>验证中…</span>`;
      try {
        const res = await api('/api/auth/claim', { method: 'POST', body: { accountNo, registerKey }, silent: true });
        if (res && res.token) setToken(res.token);
        toast(`欢迎，${res.user.nickname}！`, 'success');
        openSetup(res.user);
      } catch (err) {
        showErr(err.message || '进入失败，请重试');
        submitBtn.disabled = false;
        submitBtn.innerHTML = original;
      }
      return;
    }

    const password = passInput.value;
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

    let payload;
    let endpoint;
    if (mode === 'login') {
      const identifier = idInput.value.trim();
      if (!identifier) {
        showErr('请输入账号、手机号或邮箱');
        idInput.focus();
        return;
      }
      payload = { identifier, password };
      endpoint = '/api/auth/login';
    } else {
      const email = emailInput.value.trim();
      const code = codeInput.value.trim();
      if (!email) {
        showErr('请填写邮箱');
        emailInput.focus();
        return;
      }
      if (!/^\d{6}$/.test(code)) {
        showErr('请输入 6 位验证码，或点「获取验证码」');
        codeInput.focus();
        return;
      }
      if (password !== confirmInput.value) {
        showErr('两次输入的密码不一致');
        confirmInput.focus();
        return;
      }
      payload = { email, code, newPassword: password };
      endpoint = '/api/auth/password-reset';
    }

    submitBtn.disabled = true;
    const original = submitBtn.innerHTML;
    submitBtn.innerHTML = `<span class="spinner light"></span><span>${mode === 'login' ? '登录中…' : '重置中…'}</span>`;
    try {
      const res = await api(endpoint, { method: 'POST', body: payload, silent: true });
      if (mode === 'reset') {
        toast('密码已重置，请用新密码登录', 'success');
        setMode('login');
        passInput.value = '';
        confirmInput.value = '';
        idInput.value = payload.email;
        submitBtn.disabled = false;
        submitBtn.innerHTML = original;
        return;
      }
      toast(`欢迎回来，${res.user.nickname}！`, 'success');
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

  // ---------- 第二步：认领成功后完善账号（两步都可跳过） ----------
  function openSetup(user) {
    setupUser = user || {};
    form.hidden = true;
    setup.hidden = false;
    root.querySelector('#setup-welcome').textContent = `欢迎，${setupUser.nickname || '同学'}`;
    root.querySelector('#setup-account').textContent = `账号 ${setupUser.accountNo || '—'}`;
    const pwdDone = root.querySelector('#setup-pwd-done');
    if (setupUser.hasPassword) {
      root.querySelector('#setup-pwd-block').hidden = true;
    } else {
      pwdDone.hidden = true;
      root.querySelector('#setup-pwd-new').focus();
    }
    if (setupUser.email) {
      root.querySelector('#setup-email-block').hidden = true;
    }
  }

  const pwdNew = root.querySelector('#setup-pwd-new');
  const pwdConfirm = root.querySelector('#setup-pwd-confirm');
  const pwdErr = root.querySelector('#setup-pwd-error');
  const pwdDone = root.querySelector('#setup-pwd-done');
  const pwdSave = root.querySelector('#setup-pwd-save');
  const pwdForm = root.querySelector('#setup-pwd-form');

  pwdSave.addEventListener('click', async () => {
    pwdErr.hidden = true;
    const value = pwdNew.value;
    if (Array.from(value).length < 6 || Array.from(value).length > 64) {
      pwdErr.textContent = '密码需为 6-64 位';
      pwdErr.hidden = false;
      pwdNew.focus();
      return;
    }
    if (value !== pwdConfirm.value) {
      pwdErr.textContent = '两次输入的密码不一致';
      pwdErr.hidden = false;
      pwdConfirm.focus();
      return;
    }
    pwdSave.disabled = true;
    try {
      await api('/api/auth/password', { method: 'POST', body: { newPassword: value } });
      setupUser.hasPassword = true;
      pwdDone.hidden = false;
      pwdDone.textContent = '✅ 密码已设置，以后可以用「账号 + 密码」登录';
      pwdNew.value = '';
      pwdConfirm.value = '';
      if (pwdForm) pwdForm.hidden = true;
      const pwdOpt = root.querySelector('#setup-pwd-opt');
      if (pwdOpt) pwdOpt.textContent = '已完成';
      pwdSave.hidden = true;
      toast('密码设置成功', 'success');
    } catch (err) {
      pwdErr.textContent = err.message || '设置失败，请重试';
      pwdErr.hidden = false;
    } finally {
      pwdSave.disabled = false;
    }
  });

  const emailInput2 = root.querySelector('#setup-email');
  const codeInput2 = root.querySelector('#setup-code');
  const codeBtn2 = root.querySelector('#setup-code-btn');
  const codeTip2 = root.querySelector('#setup-code-tip');
  const emailErr = root.querySelector('#setup-email-error');
  const emailDone = root.querySelector('#setup-email-done');
  const emailSave = root.querySelector('#setup-email-save');

  codeBtn2.addEventListener('click', async () => {
    emailErr.hidden = true;
    const email = emailInput2.value.trim();
    if (!email) {
      emailErr.textContent = '请先填写邮箱';
      emailErr.hidden = false;
      emailInput2.focus();
      return;
    }
    codeBtn2.disabled = true;
    const original = codeBtn2.textContent;
    codeBtn2.textContent = '发送中…';
    try {
      const res = await api('/api/auth/bind-code', { method: 'POST', body: { email }, silent: true });
      if (res.devCode) {
        codeTip2.hidden = false;
        codeTip2.textContent = `未配置发信服务，本次验证码：${res.devCode}（${Math.round((res.expiresIn || 600) / 60)} 分钟内有效）`;
        codeInput2.value = res.devCode;
      } else {
        codeTip2.hidden = false;
        codeTip2.textContent = res.message || '验证码已发送，请查收邮箱';
      }
      toast('验证码已发送', 'success');
      countdown(codeBtn2);
    } catch (err) {
      emailErr.textContent = err.message || '验证码发送失败';
      emailErr.hidden = false;
      codeBtn2.disabled = false;
      codeBtn2.textContent = original;
    }
  });

  emailSave.addEventListener('click', async () => {
    emailErr.hidden = true;
    const email = emailInput2.value.trim();
    const code = codeInput2.value.trim();
    if (!email) {
      emailErr.textContent = '请填写邮箱';
      emailErr.hidden = false;
      emailInput2.focus();
      return;
    }
    if (!/^\d{6}$/.test(code)) {
      emailErr.textContent = '请输入 6 位验证码';
      emailErr.hidden = false;
      codeInput2.focus();
      return;
    }
    emailSave.disabled = true;
    try {
      const res = await api('/api/me/email', { method: 'POST', body: { email, code } });
      if (res && res.user) setupUser = res.user;
      emailDone.hidden = false;
      emailDone.textContent = `✅ 已绑定 ${email}，以后能用它找回密码`;
      const eForm = root.querySelector('#setup-email-form');
      if (eForm) eForm.hidden = true;
      const eOpt = root.querySelector('#setup-email-opt');
      if (eOpt) eOpt.textContent = '已完成';
      emailSave.hidden = true;
      toast('邮箱绑定成功', 'success');
    } catch (err) {
      emailErr.textContent = err.message || '绑定失败，请重试';
      emailErr.hidden = false;
    } finally {
      emailSave.disabled = false;
    }
  });

  root.querySelector('#setup-enter').addEventListener('click', (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner light"></span><span>正在进入…</span>`;
    Promise.resolve(onSuccess({ user: setupUser })).catch((err) => {
      btn.disabled = false;
      btn.innerHTML = `${icon('next')}<span>进入校园圈</span>`;
      toast((err && err.message) || '进入失败，请重试', 'error');
    });
  });

  setTimeout(() => {
    setMode('claim');
    if (mode === 'claim' && !accountInput.value) accountInput.focus();
  }, 0);
}

function countdown(btn) {
  let left = 60;
  const original = btn.textContent;
  const timer = setInterval(() => {
    left -= 1;
    if (left <= 0) {
      clearInterval(timer);
      btn.disabled = false;
      btn.textContent = '重新获取';
    } else {
      btn.textContent = `${left}s 后重发`;
    }
  }, 1000);
  if (!original) btn.textContent = '重新获取';
}
