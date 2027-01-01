// 登录页：发布账号体系
// 登录 = 账号编号（100 起）/ 手机号 / 邮箱 + 密码
// 注册 = 邮箱验证码 + 昵称 + 密码（系统顺次发放账号编号，从 100 开始）
// 找回 = 邮箱验证码 + 新密码

import { icon, escapeHtml, toast, brandMarkHtml } from '../ui.js';
import { api } from '../api.js';
import { ctx } from '../context.js';
import { LOCAL_PACKAGE_URL } from '../download-info.js';

export function renderLogin(errorMsg) {
  const cfg = ctx.state.authConfig || {};
  const mailConfigured = cfg.mailConfigured !== false;
  const startNo = cfg.accountStart || 100;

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
        <div class="lf-item"><span>${icon('trophy')}</span><div><b>签到与我的库</b><small>每日签到领积分升经验，收藏、下载、历史统一收进我的库</small></div></div>
      </div>
    </section>
    <section class="login-panel">
      <div class="login-card">
        <div class="login-card-head">
          <h2>欢迎来到芜湖一中校园圈</h2>
          <p>账号由系统顺次发放（从 ${startNo} 开始），注册需绑定邮箱并验证</p>
        </div>
        ${errorMsg ? `<div class="form-error">${escapeHtml(errorMsg)}</div>` : ''}
        <form class="login-password-form" id="password-login-form" novalidate>
          <div class="auth-mode-tabs" role="tablist" aria-label="登录或注册">
            <button type="button" class="auth-mode-tab active" data-auth-mode="login" role="tab" aria-selected="true">登录</button>
            <button type="button" class="auth-mode-tab" data-auth-mode="register" role="tab" aria-selected="false">注册新账号</button>
          </div>

          <div class="field" id="login-id-field">
            <label for="login-identifier">账号 / 手机号 / 邮箱</label>
            <input id="login-identifier" name="identifier" autocomplete="username" maxlength="64" placeholder="例如 100，或 138****8000，或 you@qq.com">
          </div>

          <div class="field" id="login-email-field" hidden>
            <label for="login-email">邮箱 <span class="label-hint">用于接收验证码</span></label>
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

          <div class="field" id="login-nick-field" hidden>
            <label for="login-nick">昵称 <span class="label-hint">注册后可在「我的」修改</span></label>
            <input id="login-nick" name="nickname" maxlength="16" autocomplete="nickname" placeholder="给自己起个昵称，例如：小明同学">
          </div>

          <div class="field" id="login-phone-field" hidden>
            <label for="login-phone">手机号 <span class="label-hint">选填，绑定后也能用它登录</span></label>
            <input id="login-phone" name="phone" inputmode="numeric" maxlength="11" autocomplete="tel" placeholder="11 位手机号（可留空）">
          </div>

          <div class="field">
            <label for="login-password" id="login-password-label">密码</label>
            <input id="login-password" name="password" type="password" maxlength="64" autocomplete="current-password" placeholder="6-64 位密码">
          </div>

          <div class="field" id="login-confirm-field" hidden>
            <label for="login-confirm">确认密码</label>
            <input id="login-confirm" name="confirmPassword" type="password" maxlength="64" autocomplete="new-password" placeholder="请再次输入密码">
          </div>

          <div class="form-error" id="login-error" hidden></div>
          <button class="btn btn-primary btn-lg btn-block" type="submit" id="password-submit">${icon('lock')}<span>登录</span></button>
          <div class="login-aux">
            <a href="javascript:void(0)" id="login-forgot">忘记密码？</a>
            <span class="login-aux-sep">·</span>
            <span class="login-aux-hint">账号是系统发放的编号，登录后在「我的」可见</span>
          </div>
        </form>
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
  if (form) bindPasswordForm(root, form, onSuccess);
}

function bindPasswordForm(root, form, onSuccess) {
  const idField = form.querySelector('#login-id-field');
  const idInput = form.querySelector('#login-identifier');
  const emailField = form.querySelector('#login-email-field');
  const emailInput = form.querySelector('#login-email');
  const codeField = form.querySelector('#login-code-field');
  const codeInput = form.querySelector('#login-code');
  const codeBtn = form.querySelector('#login-code-btn');
  const codeTip = form.querySelector('#login-code-tip');
  const nickField = form.querySelector('#login-nick-field');
  const nickInput = form.querySelector('#login-nick');
  const phoneField = form.querySelector('#login-phone-field');
  const phoneInput = form.querySelector('#login-phone');
  const passInput = form.querySelector('#login-password');
  const passLabel = form.querySelector('#login-password-label');
  const confirmInput = form.querySelector('#login-confirm');
  const confirmField = form.querySelector('#login-confirm-field');
  const forgotLink = form.querySelector('#login-forgot');
  const errBox = form.querySelector('#login-error');
  const submitBtn = form.querySelector('#password-submit');
  let mode = 'login';

  function showErr(msg) {
    errBox.textContent = msg;
    errBox.hidden = false;
  }
  function hideErr() {
    errBox.hidden = true;
  }

  function setMode(next) {
    mode = next;
    const isLogin = mode === 'login';
    const isRegister = mode === 'register';
    const isReset = mode === 'reset';
    idField.hidden = !isLogin;
    emailField.hidden = isLogin;
    codeField.hidden = isLogin;
    nickField.hidden = !isRegister;
    phoneField.hidden = !isRegister;
    confirmField.hidden = !(isRegister || isReset);
    passLabel.textContent = isReset ? '新密码' : '密码';
    passInput.setAttribute('autocomplete', isLogin ? 'current-password' : 'new-password');
    submitBtn.innerHTML = isLogin
      ? `${icon('lock')}<span>登录</span>`
      : isRegister ? `${icon('check')}<span>注册并登录</span>` : `${icon('refresh')}<span>重置密码</span>`;
    root.querySelectorAll('.auth-mode-tab').forEach((tab) => {
      const active = tab.dataset.authMode === mode;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    forgotLink.textContent = isLogin ? '忘记密码？' : '返回登录';
    hideErr();
  }

  root.querySelectorAll('.auth-mode-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      setMode(tab.dataset.authMode === 'register' ? 'register' : 'login');
      if (mode === 'register') emailInput.focus();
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

  // 发送邮箱验证码（注册 / 找回密码共用）
  codeBtn.addEventListener('click', async () => {
    hideErr();
    const email = emailInput.value.trim();
    if (!email) {
      showErr('请先填写邮箱');
      emailInput.focus();
      return;
    }
    const purpose = mode === 'reset' ? 'reset' : 'register';
    codeBtn.disabled = true;
    const original = codeBtn.textContent;
    codeBtn.textContent = '发送中…';
    try {
      const res = await api('/api/auth/email-code', { method: 'POST', body: { email, purpose }, silent: true });
      if (res.devCode) {
        codeTip.hidden = false;
        codeTip.textContent = `本地未配置发信服务，本次验证码：${res.devCode}（${Math.round((res.expiresIn || 600) / 60)} 分钟内有效）`;
        codeInput.value = res.devCode;
      } else {
        codeTip.hidden = false;
        codeTip.textContent = res.message || '验证码已发送，请查收邮箱';
      }
      toast('验证码已发送', 'success');
      let left = 60;
      const timer = setInterval(() => {
        left -= 1;
        if (left <= 0) {
          clearInterval(timer);
          codeBtn.disabled = false;
          codeBtn.textContent = '重新获取';
        } else {
          codeBtn.textContent = `${left}s 后重发`;
        }
      }, 1000);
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
      if (mode === 'reset') {
        payload = { email, code, newPassword: password };
        endpoint = '/api/auth/password-reset';
      } else {
        const nickname = nickInput.value.trim();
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
        const phone = phoneInput.value.trim();
        if (phone && !/^1[3-9]\d{9}$/.test(phone)) {
          showErr('手机号格式不正确（11 位，1 开头）');
          phoneInput.focus();
          return;
        }
        payload = { email, code, nickname, password, phone };
        endpoint = '/api/auth/register';
      }
    }

    submitBtn.disabled = true;
    const original = submitBtn.innerHTML;
    submitBtn.innerHTML = `<span class="spinner light"></span><span>${mode === 'login' ? '登录中…' : mode === 'register' ? '注册中…' : '重置中…'}</span>`;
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
      toast(mode === 'register'
        ? `注册成功，你的账号是 ${res.user.accountNo}，欢迎 ${res.user.nickname}！`
        : `欢迎回来，${res.user.nickname}！`, 'success');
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
    if (mode === 'login' && !idInput.value) idInput.focus();
  }, 120);
}
