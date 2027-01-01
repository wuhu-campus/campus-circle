// 临时调试脚本：只把对局推进到波次中段，方便截图（验证完即删）
(function () {
  var tries = 0;
  function run() {
    var h = window.__tpHunt;
    if (!h) {
      if (tries++ > 40) { document.body.dataset.probe = 'no hook'; return; }
      setTimeout(run, 200);
      return;
    }
    h.state.hunter.tx = h.state.rooms[0].geom.doorX;
    h.state.hunter.ty = h.state.rooms[0].geom.doorY - 8;
    h.step(24);
    var s = h.state;
    document.body.dataset.probe = JSON.stringify({
      t: +(240 - s.timeLeft).toFixed(1),
      phase: s.phase,
      hp: Math.round(s.hunter.hp),
      energy: Math.round(s.hunter.energy),
      door0: Math.round(s.rooms[0].doorHp),
      towers: s.rooms.map(function (r) { return r.slots.filter(function (x) { return !!x.tower; }).length; }),
    });
  }
  run();
})();
