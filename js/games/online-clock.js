// 联机棋类计时：每步上限 + 每人总时长（房主权威推进，超时判负）
// 时间只在「轮到某一方」时才走；一步走完既扣该方总时长，也重置步时。

export function formatClock(ms) {
  const total = Math.max(0, Math.ceil((Number(ms) || 0) / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * 建立一副计时器。
 * @param {{stepMs:number,totalMs:number}} cfg 每步上限 / 每人总时长（毫秒）
 */
export function createClock(cfg) {
  const st = {
    stepMs: cfg.stepMs,
    totalMs: cfg.totalMs,
    left: [cfg.totalMs, cfg.totalMs],
    stepLeft: cfg.stepMs,
    side: 0,
    running: false,
    expired: -1,
  };
  let last = 0;
  return {
    raw: st,
    /** 交给某一席开始走棋：步时重置。 */
    start(seat) {
      if (st.expired >= 0) return;
      st.side = seat === 1 ? 1 : 0;
      st.stepLeft = st.stepMs;
      st.running = true;
      last = Date.now();
    },
    stop() { st.running = false; },
    /** 推进计时；返回 {expired, reason} 表示刚刚超时。 */
    tick(now) {
      if (!st.running || st.expired >= 0) return null;
      const at = Number(now) || Date.now();
      const elapsed = Math.max(0, at - last);
      last = at;
      if (!elapsed) return null;
      st.left[st.side] = Math.max(0, st.left[st.side] - elapsed);
      st.stepLeft = Math.max(0, st.stepLeft - elapsed);
      if (st.left[st.side] <= 0) {
        st.expired = st.side;
        st.running = false;
        return { expired: st.side, reason: 'total' };
      }
      if (st.stepLeft <= 0) {
        st.expired = st.side;
        st.running = false;
        return { expired: st.side, reason: 'step' };
      }
      return null;
    },
    snapshot() {
      return {
        stepMs: st.stepMs,
        totalMs: st.totalMs,
        left: [st.left[0], st.left[1]],
        stepLeft: st.stepLeft,
        side: st.side,
        running: st.running,
        expired: st.expired,
      };
    },
  };
}

/**
 * 计时条 HTML：双方各一格，显示总时长与当前步时。
 * @param {object} clock snapshot
 * @param {Array} seats lobby.seats
 * @param {{mySeat?:number, stepLabel:string, totalLabel:string}} opts
 */
export function clockBarHtml(clock, seats, opts = {}) {
  if (!clock) return '';
  const stepLabel = opts.stepLabel || `每步 ${formatClock(clock.stepMs)}`;
  const totalLabel = opts.totalLabel || `每人 ${formatClock(clock.totalMs)}`;
  const cells = [0, 1].map((seat) => {
    const occ = (seats || []).find((s) => s && s.seat === seat);
    const name = (occ && occ.name) || (seat === 0 ? '先手' : '后手');
    const isMe = !!occ && occ.type === 'human' && occ.uid && opts.myUid && occ.uid === opts.myUid;
    const isTurn = clock.expired < 0 && clock.running && clock.side === seat;
    const left = clock.left[seat] || 0;
    const stepMs = isTurn ? clock.stepLeft : clock.stepMs;
    const low = isTurn && (stepMs <= 20000 || left <= 60000);
    const out = clock.expired === seat;
    return `<div class="oc-clock${isTurn ? ' is-active' : ''}${low ? ' is-low' : ''}${out ? ' is-out' : ''}" data-seat="${seat}">
      <span class="oc-name">${escapeText(name)}${isMe ? '（你）' : ''}</span>
      <span class="oc-time">${formatClock(left)}</span>
      <span class="oc-step">${out ? '超时' : `步 ${formatClock(stepMs)}`}</span>
    </div>`;
  }).join('');
  return `<div class="oc-clockbar" id="oc-clockbar">
    ${cells}
    <span class="oc-hint">${escapeText(stepLabel)} · ${escapeText(totalLabel)}</span>
  </div>`;
}

function escapeText(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** 只更新计时条文本与状态类，不重建 DOM（避免打断按钮与滚动位置）。 */
export function paintClockBar(root, clock) {
  if (!root || !clock) return;
  const bar = root.querySelector('#oc-clockbar');
  if (!bar) return;
  for (const el of bar.querySelectorAll('.oc-clock')) {
    const seat = Number(el.dataset.seat) || 0;
    const left = Math.max(0, clock.left[seat] || 0);
    const isTurn = clock.expired < 0 && clock.running && clock.side === seat;
    const stepMs = isTurn ? Math.max(0, clock.stepLeft) : clock.stepMs;
    const out = clock.expired === seat;
    const timeEl = el.querySelector('.oc-time');
    const stepEl = el.querySelector('.oc-step');
    if (timeEl) timeEl.textContent = formatClock(left);
    if (stepEl) stepEl.textContent = out ? '超时' : `步 ${formatClock(stepMs)}`;
    el.classList.toggle('is-active', isTurn);
    el.classList.toggle('is-low', isTurn && (stepMs <= 20000 || left <= 60000));
    el.classList.toggle('is-out', out);
  }
}

/** 客户端本地插值视图：用收到快照的时刻推算当前剩余（仅用于展示）。 */
export function clockView(snapshot, seenAt, now) {
  if (!snapshot) return null;
  const drift = Math.max(0, (Number(now) || Date.now()) - (Number(seenAt) || 0));
  const running = snapshot.expired < 0 && snapshot.running;
  const stepLeft = running ? Math.max(0, snapshot.stepLeft - drift) : snapshot.stepLeft;
  const left = [snapshot.left[0], snapshot.left[1]];
  if (running && snapshot.side >= 0) left[snapshot.side] = Math.max(0, left[snapshot.side] - drift);
  return { ...snapshot, left, stepLeft };
}
