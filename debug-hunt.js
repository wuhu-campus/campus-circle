// 临时调试脚本：在页面主世界里快进猎梦模式对局（验证完即删）
(function () {
  function report(obj) {
    document.body.dataset.probe = JSON.stringify(obj);
  }
  var tries = 0;
  function run() {
    var h = window.__tpHunt;
    if (!h) {
      if (tries++ > 40) { report({ error: 'no hook' }); return; }
      setTimeout(run, 200);
      return;
    }
    var trace = [];
    function snap(tag) {
      var s = h.state;
      trace.push({
        tag: tag,
        t: +(240 - s.timeLeft).toFixed(1),
        phase: s.phase,
        hp: Math.round(s.hunter.hp),
        lives: s.hunter.lives,
        energy: Math.round(s.hunter.energy),
        lvl: s.hunter.level,
        doors: s.hunter.doorsBroken,
        beds: s.hunter.bedsBroken,
        rooms: s.rooms.map(function (r) { return { alive: r.alive, door: Math.round(r.doorHp), bed: Math.round(r.bedHp), towers: r.slots.filter(function (x) { return !!x.tower; }).length, gold: Math.round(r.gold) }; }),
      });
    }
    snap('start');
    h.step(11);
    snap('prep-done');
    var guard = 0;
    while (h.state.phase !== 'over' && guard < 30) {
      var alive = h.state.rooms.filter(function (r) { return r.alive; });
      if (!alive.length) break;
      var target = alive[0];
      if (h.state.hunter.alive) {
        h.state.hunter.tx = target.doorHp > 0 ? target.geom.doorX : target.geom.bedX;
        h.state.hunter.ty = target.doorHp > 0 ? target.geom.doorY - 8 : target.geom.bedY - 30;
      }
      // 模拟会看数值的玩家：梦力够了就先升梦爪，血掉一半就升梦体
      var up = window.__tpHunt;
      var state = up.state;
      var atkCost = 60 + 0;
      try {
        var mod = null;
      } catch (err) { /* ignore */ }
      if (state.hunter.energy >= 60) {
        var btn = document.querySelector('[data-upgrade="atk"]');
        if (btn && !btn.disabled) btn.click();
      }
      if (state.hunter.hp < state.hunter.maxHp * 0.4 && state.hunter.energy >= 70) {
        var hb = document.querySelector('[data-upgrade="hp"]');
        if (hb && !hb.disabled) hb.click();
      }
      h.step(10);
      snap('round' + guard);
      guard++;
    }
    report({ trace: trace, outcome: h.state.outcome, phase: h.state.phase });
  }
  run();
})();
