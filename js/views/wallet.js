// 钱包：积分余额、微信充值（沙箱/真实可切换）、转账、购买装饰、收支流水、圈主发放

import { icon, escapeHtml, toast, confirmDialog, fmtRelative, openModal } from '../ui.js';
import { api } from '../api.js';

const KIND_LABEL = {
  recharge: '微信充值',
  transfer_in: '收到转账',
  transfer_out: '转出积分',
  unlock_out: '解锁付费帖',
  unlock_in: '帖子被解锁',
  pin: '购买置顶',
  decoration: '购买装饰',
  grant: '圈主发放',
  adjust: '余额调整',
};

function txnsHtml(txns) {
  if (!txns || !txns.length) {
    return `<div class="txn-empty">${icon('info')} 还没有任何积分流水，先充值或让同学转给你吧</div>`;
  }
  return `<ul class="txn-list">${txns.map((t) => {
    const plus = Number(t.delta) > 0;
    return `<li class="txn-row">
      <span class="txn-ico ${plus ? 'in' : 'out'}">${plus ? '+' : '−'}</span>
      <span class="txn-main">
        <b>${escapeHtml(KIND_LABEL[t.kind] || '积分变动')}</b>
        <small>${escapeHtml(t.memo || '')}${t.memo ? ' · ' : ''}${fmtRelative(t.createdAt)}</small>
      </span>
      <span class="txn-amount ${plus ? 'in' : 'out'}">${plus ? '+' : ''}${Number(t.delta) || 0}</span>
    </li>`;
  }).join('')}</ul>`;
}

export async function renderWallet(ctxArg, query = {}) {
  let data;
  try {
    data = await api('/api/points', { silent: true });
  } catch (err) {
    return {
      html: `<div class="wallet-page"><div class="card">${icon('info')} 钱包加载失败：${escapeHtml(err.message || '请稍后重试')}</div></div>`,
    };
  }

  const wallet = data.wallet || { balance: 0, unlimited: false, owned: [] };
  const packages = data.packages || [];
  const decorations = data.decorations || [];
  const pinPlans = data.pinPlans || [];
  const pay = data.pay || { configured: false };
  const tab = query.tab === 'transfer' ? 'transfer' : query.tab === 'decor' ? 'decor' : query.tab === 'txns' ? 'txns' : 'recharge';
  const balanceText = wallet.unlimited ? '∞' : String(wallet.balance);

  const html = `<div class="wallet-page">
    <header class="wallet-top">
      <a class="icon-btn" href="#/me" aria-label="返回我的">${icon('back')}</a>
      <div class="wallet-top-title"><h1>我的钱包</h1><p>积分可用于解锁付费帖、购买个性装饰和定期置顶</p></div>
    </header>

    <section class="wallet-hero">
      <div class="wh-label">${escapeHtml(data.wallet && data.wallet.name ? data.wallet.name : '积分')}余额</div>
      <div class="wh-balance"><b id="wallet-balance">${balanceText}</b><span>${wallet.unlimited ? '圈主 · 无限积分' : '≈ ¥' + (Math.round((wallet.balance / (data.rate || 10)) * 100) / 100)}</span></div>
      <div class="wh-rate">1 元 = ${data.rate || 10} 积分</div>
    </section>

    <nav class="wallet-tabs" role="tablist">
      <a class="wallet-tab ${tab === 'recharge' ? 'active' : ''}" href="#/wallet?tab=recharge">充值</a>
      <a class="wallet-tab ${tab === 'transfer' ? 'active' : ''}" href="#/wallet?tab=transfer">转账</a>
      <a class="wallet-tab ${tab === 'decor' ? 'active' : ''}" href="#/wallet?tab=decor">装饰</a>
      <a class="wallet-tab ${tab === 'txns' ? 'active' : ''}" href="#/wallet?tab=txns">流水</a>
    </nav>

    ${tab === 'recharge' ? `<section class="card wallet-sec">
      <div class="ws-head"><h3>${icon('card')} 微信充值</h3><span class="ws-sub">${pay.configured ? '微信扫码支付' : '沙箱模式（未接入真实商户号）'}</span></div>
      <div class="pkg-grid">
        ${packages.map((p) => `<button type="button" class="pkg-card" data-pkg="${escapeHtml(p.id)}">
          <b>${p.points}</b><span>积分${p.bonus ? `（含赠送 ${p.bonus}）` : ''}</span>
          <i>¥${p.yuan}</i>
        </button>`).join('')}
      </div>
      <div class="custom-row">
        <label for="wallet-yuan">自定义金额</label>
        <input id="wallet-yuan" type="number" min="1" max="2000" step="1" placeholder="例如 20">
        <span class="unit">元</span>
        <button type="button" class="btn btn-primary btn-sm" id="wallet-custom-pay">去支付</button>
      </div>
      <p class="ws-tip">${icon('info')} ${pay.configured ? '扫码后积分为即时到账；未支付订单不会扣款。' : '当前未配置微信商户号：点「我已完成支付」即可模拟到账，用于联调。接真实支付需在云端配置 WECHAT_MCHID / WECHAT_APPID / WECHAT_API_V3_KEY / WECHAT_SERIAL_NO / WECHAT_PRIVATE_KEY。'}</p>
    </section>` : ''}

    ${tab === 'transfer' ? `<section class="card wallet-sec">
      <div class="ws-head"><h3>${icon('send')} 积分转账</h3><span class="ws-sub">${data.transfer.min}~${data.transfer.max} 积分/次 · 0 手续费</span></div>
      <div class="tr-form">
        <label for="tr-target">收款人</label>
        <div class="tr-target-row">
          <input id="tr-target" type="text" placeholder="输入账号编号（如 100）或昵称搜索">
          <span class="tr-picked" id="tr-picked" hidden></span>
        </div>
        <div class="tr-cands" id="tr-cands"></div>
        <label for="tr-amount">转账积分</label>
        <input id="tr-amount" type="number" min="${data.transfer.min}" max="${data.transfer.max}" step="1" placeholder="例如 20">
        <label for="tr-memo">备注（选填）</label>
        <input id="tr-memo" type="text" maxlength="60" placeholder="例如：谢谢你的笔记">
        <button type="button" class="btn btn-primary" id="tr-submit">${icon('send')}<span>确认转账</span></button>
      </div>
    </section>` : ''}

    ${tab === 'decor' ? `<section class="card wallet-sec">
      <div class="ws-head"><h3>${icon('palette')} 个性装饰</h3><span class="ws-sub">买断制 · 永久可用</span></div>
      <div class="deco-grid">
        ${decorations.map((d) => `<div class="deco-card ${d.owned ? 'owned' : ''}">
          <span class="deco-emoji">${d.emoji || '🎨'}</span>
          <span class="deco-name">${escapeHtml(d.name)}</span>
          <span class="deco-price">${d.owned ? '已拥有' : d.points + ' 积分'}</span>
          ${d.owned
            ? `<a class="btn btn-ghost btn-sm" href="#/personalize">去使用</a>`
            : `<button type="button" class="btn btn-primary btn-sm" data-buy-deco="${escapeHtml(d.key)}" ${d.affordable ? '' : 'disabled'}>${d.affordable ? '购买' : '积分不足'}</button>`}
        </div>`).join('')}
      </div>
      <p class="ws-tip">${icon('info')} 购买后到「装扮中心」选择即可生效；圈主不受积分限制。</p>
    </section>` : ''}

    ${tab === 'txns' ? `<section class="card wallet-sec">
      <div class="ws-head"><h3>${icon('list')} 收支流水</h3><span class="ws-sub">最近 50 条</span></div>
      ${txnsHtml(data.txns)}
    </section>` : ''}

    <section class="card wallet-sec">
      <div class="ws-head"><h3>${icon('pin')} 定期置顶</h3><span class="ws-sub">按天数购买，到点自动下架</span></div>
      <div class="pin-plan-row">
        ${pinPlans.map((p) => `<div class="pin-plan"><b>${p.days} 天</b><span>${p.points} 积分</span></div>`).join('')}
      </div>
      <p class="ws-tip">${icon('info')} 在帖子详情页点「置顶」即可选择天数购买；圈主/管理员置顶免费。</p>
    </section>

    ${wallet.unlimited ? `<section class="card wallet-sec owner-grant">
      <div class="ws-head"><h3>${icon('crown')} 圈主发放积分</h3><span class="ws-sub">无限积分 · 可直接发放</span></div>
      <div class="tr-form">
        <label for="grant-account">发放给（账号编号）</label>
        <input id="grant-account" type="text" inputmode="numeric" placeholder="例如 101">
        <label for="grant-amount">发放数量</label>
        <input id="grant-amount" type="number" min="1" max="100000" step="1" placeholder="例如 100">
        <label for="grant-memo">备注（选填）</label>
        <input id="grant-memo" type="text" maxlength="60" placeholder="例如：活动奖励">
        <button type="button" class="btn btn-primary" id="grant-submit">${icon('crown')}<span>发放</span></button>
      </div>
    </section>` : ''}
  </div>`;

  return {
    html,
    mount(page) {
      const setBalance = (w) => {
        if (!w) return;
        const el = page.querySelector('#wallet-balance');
        if (el) el.textContent = w.unlimited ? '∞' : String(w.balance);
      };

      // ---- 充值 ----
      const payFlow = async (body) => {
        const res = await api('/api/points/recharge', { method: 'POST', body });
        const order = res.order || {};
        const payUrl = res.qrText || order.payUrl || '';
        const overlay = openModal(`
          <div class="modal-head"><h3>${icon('card')} 微信支付</h3><button class="icon-btn" data-close aria-label="关闭">${icon('close')}</button></div>
          <div class="modal-body wx-pay-body">
            <p class="wx-amount">¥${(Number(order.amountCents) / 100).toFixed(2)} <span>到账 ${order.points} 积分</span></p>
            ${payUrl
              ? `<div class="wx-qr"><div class="wx-qr-text">${escapeHtml(payUrl)}</div><p>用微信扫描二维码完成支付（也可复制上面的支付链接）</p></div>`
              : `<div class="wx-qr sandbox"><div class="wx-qr-fake">沙箱</div><p>未配置真实商户号，点击下方按钮模拟支付成功</p></div>`}
            <p class="wx-tip">${escapeHtml(res.notice || '')}</p>
            <button class="btn btn-primary" id="wx-paid">${icon('check')}<span>我已完成支付</span></button>
            <button class="btn btn-ghost btn-sm" id="wx-cancel">稍后再付</button>
          </div>`, { className: 'modal-sm' });
        overlay.querySelector('#wx-cancel').addEventListener('click', () => {
          overlay.querySelector('[data-close]').click();
        });
        overlay.querySelector('#wx-paid').addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          btn.disabled = true;
          btn.innerHTML = '<span class="spinner light"></span><span>确认中…</span>';
          try {
            const done = await api('/api/points/recharge/' + order.id + '/confirm', { method: 'POST' });
            setBalance(done.wallet);
            overlay.querySelector('[data-close]').click();
            toast('充值成功，积分已到账 +' + (done.credited || order.points), 'success', 2800);
            ctxArg.refreshMe();
            ctxArg.navigate('#/wallet?tab=txns');
          } catch (err) {
            btn.disabled = false;
            btn.innerHTML = icon('check') + '<span>我已完成支付</span>';
            toast(err.message || '确认失败', 'error');
          }
        });
      };

      page.querySelectorAll('[data-pkg]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          if (btn.disabled) return;
          btn.disabled = true;
          try {
            await payFlow({ packageId: btn.dataset.pkg });
          } catch (err) {
            toast(err.message || '下单失败', 'error');
          } finally {
            btn.disabled = false;
          }
        });
      });

      const customPay = page.querySelector('#wallet-custom-pay');
      if (customPay) {
        customPay.addEventListener('click', async () => {
          const yuan = Math.trunc(Number(page.querySelector('#wallet-yuan').value) || 0);
          if (yuan < 1) { toast('请输入至少 1 元', 'error'); return; }
          customPay.disabled = true;
          try {
            await payFlow({ yuan });
          } catch (err) {
            toast(err.message || '下单失败', 'error');
          } finally {
            customPay.disabled = false;
          }
        });
      }

      // ---- 转账 ----
      const targetInput = page.querySelector('#tr-target');
      const candsBox = page.querySelector('#tr-cands');
      let picked = null;
      if (targetInput && candsBox) {
        let timer = null;
        const renderCands = (list) => {
          if (!list.length) { candsBox.innerHTML = ''; return; }
          candsBox.innerHTML = list.map((u) => `<button type="button" class="tr-cand" data-uid="${escapeHtml(u.id)}" data-name="${escapeHtml(u.nickname)}">
            <b>${escapeHtml(u.nickname)}</b><small>${escapeHtml(u.accountLabel || '')}</small>
          </button>`).join('');
          candsBox.querySelectorAll('[data-uid]').forEach((b) => {
            b.addEventListener('click', () => {
              picked = { id: b.dataset.uid, name: b.dataset.name };
              targetInput.value = b.dataset.name;
              candsBox.innerHTML = '';
            });
          });
        };
        targetInput.addEventListener('input', () => {
          picked = null;
          const q = targetInput.value.trim();
          clearTimeout(timer);
          if (!q) { candsBox.innerHTML = ''; return; }
          timer = setTimeout(async () => {
            try {
              const res = await api('/api/users/search?q=' + encodeURIComponent(q), { silent: true });
              // 接口返回的是关系行 { user, relation, online }，这里统一拍平成用户对象
              const flat = (res.users || []).map((row) => (row && row.user ? row.user : row)).filter((u) => u && u.id);
              renderCands(flat.slice(0, 6));
            } catch (_) { /* 忽略搜索失败 */ }
          }, 320);
        });
      }

      const trSubmit = page.querySelector('#tr-submit');
      if (trSubmit) {
        trSubmit.addEventListener('click', async () => {
          const amount = Math.trunc(Number(page.querySelector('#tr-amount').value) || 0);
          const memo = page.querySelector('#tr-memo').value.trim();
          if (amount < data.transfer.min || amount > data.transfer.max) {
            toast(`转账积分需在 ${data.transfer.min}~${data.transfer.max} 之间`, 'error');
            return;
          }
          const raw = targetInput.value.trim();
          const body = { amount, memo };
          if (picked && picked.name === raw) body.toUserId = picked.id;
          else if (/^\d+$/.test(raw)) body.toAccountNo = Number(raw);
          else { toast('请从搜索结果里选择收款人，或直接输入账号编号', 'error'); return; }
          if (!(await confirmDialog({ title: '确认转账', text: `转出 ${amount} 积分给 ${raw}？`, confirmText: '确认转账' }))) return;
          trSubmit.disabled = true;
          try {
            const res = await api('/api/points/transfer', { method: 'POST', body });
            setBalance(res.wallet);
            toast(`已转给 ${res.to.nickname} ${res.amount} 积分`, 'success');
            ctxArg.refreshMe();
            ctxArg.navigate('#/wallet?tab=txns');
          } catch (err) {
            toast(err.message || '转账失败', 'error');
          } finally {
            trSubmit.disabled = false;
          }
        });
      }

      // ---- 购买装饰 ----
      page.querySelectorAll('[data-buy-deco]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const key = btn.dataset.buyDeco;
          const card = btn.closest('.deco-card');
          const name = card ? card.querySelector('.deco-name').textContent : '该装饰';
          if (!(await confirmDialog({ title: '购买装饰', text: `确定购买「${name}」吗？`, confirmText: '购买' }))) return;
          btn.disabled = true;
          try {
            const res = await api('/api/points/decorations/buy', { method: 'POST', body: { key } });
            setBalance(res.wallet);
            toast('购买成功，去装扮中心换上吧', 'success');
            ctxArg.refreshMe();
            ctxArg.navigate('#/wallet?tab=decor');
          } catch (err) {
            btn.disabled = false;
            toast(err.message || '购买失败', 'error');
          }
        });
      });

      // ---- 圈主发放 ----
      const grantBtn = page.querySelector('#grant-submit');
      if (grantBtn) {
        grantBtn.addEventListener('click', async () => {
          const accountNo = Math.trunc(Number(page.querySelector('#grant-account').value) || 0);
          const amount = Math.trunc(Number(page.querySelector('#grant-amount').value) || 0);
          const memo = page.querySelector('#grant-memo').value.trim();
          if (!accountNo) { toast('请输入目标账号编号', 'error'); return; }
          if (amount < 1) { toast('发放数量至少 1', 'error'); return; }
          grantBtn.disabled = true;
          try {
            const res = await api('/api/points/grant', { method: 'POST', body: { toAccountNo: accountNo, amount, memo } });
            toast(`已发放 ${res.amount} 积分给 ${res.to.nickname}`, 'success');
            page.querySelector('#grant-amount').value = '';
          } catch (err) {
            toast(err.message || '发放失败', 'error');
          } finally {
            grantBtn.disabled = false;
          }
        });
      }
    },
  };
}
