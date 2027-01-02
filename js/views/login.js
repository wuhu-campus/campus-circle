// 登录页：首次进入自动发号
// 首次进入 = 点一下就顺次发一个账号编号，只要设密码；邮箱可当场绑、也可以后在「我的」补
// 登录 = 账号编号 / 手机号 / 邮箱 + 密码
// 找回 = 邮箱验证码 + 新密码（只对已绑定邮箱的账号可用）

import { icon, escapeHtml, toast, brandMarkHtml, EMBLEM_URL } from '../ui.js';
import { api, setToken } from '../api.js';
import { ctx } from '../context.js';
import { LOCAL_PACKAGE_URL } from '../download-info.js';

// 本机设备标识（随机 ID，存在 localStorage）：领号/认领时带给后端做「同设备限 1 号」的辅助判断。
function localDeviceId() {
  try {
    let id = localStorage.getItem('cc_device_id');
    if (!id) {
      id = 'd' + Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
      localStorage.setItem('cc_device_id', id);
    }
    return id;
  } catch (_) { return ''; }
}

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
          <p>点一下就进：系统自动发一个账号编号，设个密码即可；圈主给过编号的，填编号直接激活</p>
        </div>
        ${errorMsg ? `<div class="form-error">${escapeHtml(errorMsg)}</div>` : ''}

        <form class="login-password-form" id="password-login-form" novalidate>
          <div class="auth-mode-tabs" role="tablist" aria-label="首次进入或登录">
            <button type="button" class="auth-mode-tab active" data-auth-mode="claim" role="tab" aria-selected="true">首次进入</button>
            <button type="button" class="auth-mode-tab" data-auth-mode="login" role="tab" aria-selected="false">已有密码，登录</button>
          </div>

          <div class="login-auto-note" id="login-auto-note" style="display:flex;gap:8px;align-items:flex-start;padding:10px 12px;margin:0 0 14px;border-radius:10px;background:#eef2ff;border:1px solid #dbe3ff;color:#3b4a7a;font-size:13px;line-height:1.55">
            <span style="flex:none;display:inline-flex;margin-top:1px">${icon('sparkles')}</span>
            <span>不需要注册键点下面的按钮，系统会<em style="font-style:normal;font-weight:600;color:#16358f">按顺序发你一个账号编号</em>；你只要设一个密码就能进站。<br>圈主<em style="font-style:normal;font-weight:600;color:#16358f">已经给过你编号</em>的话，填在下面那一栏，用编号 + 自设密码直接进。</span>
          </div>

          <div class="field" id="login-claim-no-field">
            <label for="login-claim-no">圈主给的编号 <span class="label-hint">选填</span></label>
            <input id="login-claim-no" name="accountNo" inputmode="numeric" maxlength="12" placeholder="例如 120；留空就现场发一个新号">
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
            <span class="login-aux-hint">首次进入自动发号；圈主给过编号就填编号</span>
          </div>
        </form>

        <div class="login-setup" id="login-setup" hidden>
          <div class="login-setup-head">
            <b id="setup-welcome">欢迎</b>
            <span id="setup-account"></span>
          </div>
          <p class="login-setup-hint">账号编号已经发给你了，<em>先记下来</em>（登录时要用）。下面这一步可以跳过：绑了邮箱以后能自己找回密码，不绑的话忘记密码只能找圈主。</p>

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
        <a class="login-foot-dl" href="${LOCAL_PACKAGE_URL}" download title="装到电脑上，从本机打开同一个校园圈（数据仍在线上）"
           style="display:inline-flex;align-items:center;gap:5px;font-weight:600;text-decoration:none">
          ${icon('download')}<span>本地入口</span>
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
  const idField = root.querySelector('#login-id-field');
  const idInput = root.querySelector('#login-identifier');
  const claimNoField = root.querySelector('#login-claim-no-field');
  const claimNoInput = root.querySelector('#login-claim-no');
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
    idField.hidden = !isLogin;
    if (claimNoField) claimNoField.hidden = !isClaim;
    emailField.hidden = !isReset;
    codeField.hidden = !isReset;
    passField.hidden = false;
    passLabel.textContent = isLogin ? '密码' : '设置密码';
    passInput.setAttribute('autocomplete', isLogin ? 'current-password' : 'new-password');
    passInput.placeholder = isLogin ? '6-64 位密码' : '6-64 位，设好后用「账号 + 密码」登录';
    confirmField.hidden = isLogin;
    submitBtn.innerHTML = isClaim
      ? `${icon('sparkles')}<span>领取账号并进入</span>`
      : isLogin ? `${icon('lock')}<span>登录</span>` : `${icon('refresh')}<span>重置密码</span>`;
    root.querySelectorAll('.auth-mode-tab').forEach((tab) => {
      const active = tab.dataset.authMode === mode;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    forgotLink.textContent = isLogin ? '忘记密码？' : '返回登录';
    forgotLink.hidden = isClaim || isReset;
    const auxSep = root.querySelector('#login-aux-sep');
    if (auxSep) auxSep.hidden = !isLogin;
    hideErr();
  }

  root.querySelectorAll('.auth-mode-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      setMode(tab.dataset.authMode === 'login' ? 'login' : 'claim');
      if (mode === 'login') idInput.focus();
      else passInput.focus();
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

    // 首次进入：填了圈主给的编号就按编号激活，没填就让后端现场顺次发一个新号
    if (mode === 'claim') {
      if (password !== confirmInput.value) {
        showErr('两次输入的密码不一致');
        confirmInput.focus();
        return;
      }
      const claimNo = claimNoInput ? claimNoInput.value.replace(/[^\d]/g, '') : '';
      const byNumber = !!claimNo;
      submitBtn.disabled = true;
      const original = submitBtn.innerHTML;
      submitBtn.innerHTML = `<span class="spinner light"></span><span>${byNumber ? '正在激活这个编号…' : '正在发放账号…'}</span>`;
      try {
        // 带上本机设备标识：服务端据此限制「同一台设备 30 天内只发 1 个号」（辅助手段，清浏览器数据可重置）
        const res = byNumber
          ? await api('/api/auth/claim', { method: 'POST', body: { accountNo: claimNo, password, deviceId: localDeviceId() }, silent: true })
          : await api('/api/auth/register', { method: 'POST', body: { password, deviceId: localDeviceId() }, silent: true });
        if (res && res.token) setToken(res.token);
        const no = res.accountNo || (res.user && res.user.accountNo) || claimNo || '';
        toast(byNumber ? `编号 ${no} 已激活，密码就是你刚设的` : (no ? `账号 ${no} 已发给你，请记下来` : '账号已发放'), 'success');
        openSetup(res.user || {});
      } catch (err) {
        showErr(err.message || '进入失败，请重试');
        submitBtn.disabled = false;
        submitBtn.innerHTML = original;
      }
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
    root.querySelector('#setup-account').textContent = setupUser.accountNo
      ? `你的账号编号：${setupUser.accountNo}（登录要用，记一下）`
      : '';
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
    if (mode === 'claim') passInput.focus();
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
