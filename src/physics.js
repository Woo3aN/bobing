/* ============================================================================
   抛掷物理：先跑一个 2D 刚体小模拟，把六颗骰子"抛起 → 弹跳 → 互相碰撞 → 碗壁反弹 → 停稳"
   的真实轨迹算出来，再采样成 WAAPI 关键帧去播。
   为什么这么做：靠"给每颗骰子分一层高度"是躲不掉穿模的 —— 只要两颗的水平投影重叠，
   屏幕上就是插在一起。碰撞必须真的解算出来。
   ============================================================================ */
function simulateThrow(start, rx, ry, dur, cy) {
  var R = dieSize, g = R * 58;
  var cY = cy || 0;
  var dt = 1 / 120, steps = Math.max(40, Math.round(dur / 1000 / dt));   /* 1/120 够用，计算量省一半 */
  var n = start.length, B = [], i, j, s, it;
  for (i = 0; i < n; i++) {
    var sp = start[i];
    /* 目标点：与活动区同款的均匀圆采样（角度 + sqrt 半径）。
       以前是 ±0.45 的方形均匀 —— 目标集中在中一小块，骰子实际散布比活动区小得多。 */
    var ta = Math.random() * Math.PI * 2, tr = Math.sqrt(Math.random());
    var tx = Math.cos(ta) * rx * tr, ty = cY + Math.sin(ta) * ry * tr;
    var dx = tx - sp.x, dy = ty - sp.y, dl = Math.hypot(dx, dy) || 1;
    var spd = R * (3.2 + Math.random() * 4.2);
    B.push({
      x: sp.x, y: sp.y,
      vx: dx / dl * spd + (Math.random() - 0.5) * R * 2,
      vy: dy / dl * spd + (Math.random() - 0.5) * R * 2,
      h: R * (0.1 + Math.random() * 0.3),
      vh: R * (9 + Math.random() * 7)          /* 抛起来的高度 ≈ 0.7~4 个骰子 */
    });
  }
  /* 把两颗推开到 ≥ minD，并交换法向速度（等质量碰撞，杜绝"下一步又撞回来"） */
  function separateAll(doImpulse) {
    for (i = 0; i < n; i++) {
      for (j = i + 1; j < n; j++) {
        var A = B[i], C = B[j];
        var ddx = C.x - A.x, ddy = C.y - A.y;
        var dd = Math.hypot(ddx, ddy);
        var minD = R * MIN_SEP_F;
        if (dd >= minD) continue;
        var ux = dd < 0.001 ? 1 : ddx / dd, uy = dd < 0.001 ? 0 : ddy / dd;
        var push = (minD - dd) / 2 + 0.5;
        A.x -= ux * push; A.y -= uy * push;
        C.x += ux * push; C.y += uy * push;
        if (!doImpulse) continue;
        var va = A.vx * ux + A.vy * uy, vb = C.vx * ux + C.vy * uy;
        if (va - vb > 0) {
          var im2 = (va - vb) * 0.92;
          A.vx -= im2 * ux; A.vy -= im2 * uy;
          C.vx += im2 * ux; C.vy += im2 * uy;
          if (im2 > R * 0.9 && crash.length < 40) crash.push({ t: s * dt * 1000, s: Math.min(0.75, im2 / (R * 10)) });
        }
      }
    }
  }
  function wallAll() { for (i = 0; i < n; i++) wallClamp(B[i]); }
  var path = [], hits = [], crash = [];
  for (i = 0; i < n; i++) path.push([]);
  /* 碗壁投影：把骰子中心夹回椭圆内，并按法向做反弹 */
  function wallClamp(b) {
    var by = b.y - cY;
    var e = (b.x / rx) * (b.x / rx) + (by / ry) * (by / ry);
    if (e <= 1) return;
    var k = 1 / Math.sqrt(e);
    b.x *= k; by *= k; b.y = cY + by;
    var nx = b.x / (rx * rx), ny = by / (ry * ry);
    var nl = Math.hypot(nx, ny) || 1; nx /= nl; ny /= nl;
    var vn = b.vx * nx + b.vy * ny;
    if (vn > 0) {
      b.vx -= 1.5 * vn * nx; b.vy -= 1.5 * vn * ny;
      if (vn > R * 1.2 && crash.length < 40) crash.push({ t: s * dt * 1000, s: Math.min(0.5, vn / (R * 8)) });
    }
  }
  for (s = 0; s < steps; s++) {
    /* ① 积分：重力 / 位移 / 触地反弹 / 摩擦 */
    for (i = 0; i < n; i++) {
      var b = B[i];
      b.vh -= g * dt;
      b.h += b.vh * dt;
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.h <= 0) {
        var imp = Math.abs(b.vh);
        b.h = 0;
        b.vh = imp > R * 0.4 ? imp * 0.42 : 0;
        b.vx *= 0.62; b.vy *= 0.62;
        if (imp > R * 1.1 && hits.length < 60) hits.push({ t: s * dt * 1000, s: Math.min(1, imp / (R * 9)) });
      } else {
        b.vx *= 1 - 0.6 * dt; b.vy *= 1 - 0.6 * dt;
      }
      if (b.h <= 0 && Math.hypot(b.vx, b.vy) < R * 0.35) { b.vx = 0; b.vy = 0; }
    }
    /* ② 迭代求解约束：碗壁 + 骰子间碰撞交替投影（Gauss-Seidel）。
          骰子挤在碗边、或骰子相对碗偏大时（手机窄屏骰子有 30px 下限），
          只做几轮分离会被墙壁再次推回去，所以要投影到收敛为止。 */
    for (it = 0; it < 16; it++) { wallAll(); separateAll(true); }
    wallAll();
    /* 壁面夹取会把骰子重新挤到一起（骰子相对碗偏大时尤其明显），所以最后再纯分离几轮
       把残余穿透压掉。这几轮不再夹壁面 —— 最多让骰子超出活动区一两个像素，
       而骰子离碗口金边还留着十几像素的余量，肉眼看不出来。 */
    for (it = 0; it < 6; it++) separateAll(false);
    for (i = 0; i < n; i++) path[i].push({ x: B[i].x, y: B[i].y, h: B[i].h });
  }
  return { path: path, hits: hits, crash: crash, dt: dt };
}

/* 这颗骰子"停稳"的时间点（占总时长的比例）：从轨迹末尾往前找最后一帧还在明显移动的。 */
function settleFraction(path, dt, total) {
  for (var s = total; s > 0; s--) {
    var q1 = path[s], q0 = path[s - 1];
    var mov = Math.hypot(q1.x - q0.x, q1.y - q0.y) + Math.abs(q1.h - q0.h) * 0.6;
    if (mov / dt > dieSize * 0.25) return s / total;
  }
  return 1;
}

/* 本体翻转该转多久：物理上停稳了就不许再转（留一点余量，别卡在停稳那一帧上） */
function rotDuration(stopF, dur) {
  return Math.min(dur, Math.max(dur * 0.3, dur * stopF * 0.8));
}

/* 原地拧转（wrapper 的 rotateZ）的进度：同样要在停稳之前就转完，停稳后恒为 1。
   上一版漏了这个 —— wrapper 的 rotateZ 沿整段时长线性插值，于是骰子停稳后还会原地拧。
   收尾提前到停稳时刻的 80%：这条减速曲线的尾巴很长，卡到最后一帧会有零点几度的残转。 */
function twistAt(f, stopF) {
  if (!(stopF > 0)) return 1;
  var span = Math.max(0.02, stopF * 0.8);
  var u = Math.min(1, f / span);
  return 1 - Math.pow(1 - u, 2.2);
}

/* 六颗骰子一起被抛起来，各自弹跳、在空中互相撞、撞碗壁，最后一起停稳 */
function spinDice(dice, done) {
  if (FAST || !diceEls.length) { settle(dice, true); if (done) done(); return; }
  var field = document.getElementById('dice-field');
  var W = (field && field.clientWidth) || 260, H = (field && field.clientHeight) || 120;
  var ar = diceArea();
  var start = diceEls.map(function (d) { return { x: d.x, y: d.y }; });
  var sim = simulateThrow(start, ar.rx, ar.ry, TIMING.spin, ar.cy);
  var n = diceEls.length, dur = TIMING.spin, i, s;
  Sfx.shake();
  var total = sim.path[0].length - 1;
  var step = Math.max(1, Math.round(total / 46));          /* 每颗采 ~46 帧 */
  for (i = 0; i < n; i++) {
    var d = diceEls[i], pth = sim.path[i], last = pth[total];
    d.x0 = d.x; d.y0 = d.y; d.rot0 = d.rot;
    d.x = last.x; d.y = last.y;
    d.rot = d.rot0 + (Math.random() < 0.5 ? -1 : 1) * (TWIST_LO + Math.random() * (TWIST_HI - TWIST_LO));
    /* 停稳时刻：位置、原地拧转、本体翻转三者都以它为准，停稳后一律不许再动 */
    var stopF = settleFraction(pth, sim.dt, total);
    var rotDur = rotDuration(stopF, dur);
    d.hEnd = last.h < dieSize * 0.15 ? 0 : last.h;
    var p = spinPlan(d.rotX, d.rotY, dice[i], 2);
    var kf = [];
    for (s = 0; s <= total; s += step) {
      var q = pth[s], f = s / total;
      kf.push({
        offset: f,
        transform: poseStr(q.x, q.y, d.rot0 + (d.rot - d.rot0) * twistAt(f, stopF), dieSize / 2 + q.h)
      });
    }
    var kfLast = kf[kf.length - 1];
    if (kfLast.offset < 1) {
      kf.push({ offset: 1, transform: poseStr(last.x, last.y, d.rot, dieSize / 2 + d.hEnd) });
    } else {
      kfLast.transform = poseStr(last.x, last.y, d.rot, dieSize / 2 + d.hEnd);
    }
    var a1 = d.wrap.animate(kf, { duration: dur, easing: 'linear', fill: 'forwards' });
    /* 本体翻转也只转到"停稳"为止，且不再带任何回弹过冲 */
    var a2 = d.cube.animate([
      { transform: 'rotateX(' + p.fromX + 'deg) rotateY(' + p.fromY + 'deg)' },
      { transform: 'rotateX(' + p.toX + 'deg) rotateY(' + p.toY + 'deg)' }
    ], { duration: rotDur, easing: 'cubic-bezier(.2,.62,.24,1)', fill: 'forwards' });
    finishAnim(d, a1, a2, p, dur);
  }
  /* 碰撞声：触地 / 撞碗壁 / 骰子撞骰子，全部按物理时间点触发（声画同步） */
  var all = sim.hits.concat(sim.crash).sort(function (a, b) { return a.t - b.t; });
  var quota = 0;
  for (i = 0; i < all.length; i++) {
    if (all[i].s < 0.28 || quota >= 16) continue;
    quota++;
    scheduleHit(all[i].t, all[i].s);
  }
  scheduleSettle(Math.max(0, dur * 0.84));
  setTimeout(function () { if (done) done(); }, dur + TIMING.after);
}

function scheduleSettle(at) {
  if (FAST || !Sfx.isEnabled()) return;
  setTimeout(function () { Sfx.settle(0.1); }, Math.max(0, Math.round(at)));
}

/* 按动画时间点排一声碰撞（声画同步的关键：不是提前播一串，而是跟着触地响） */
function scheduleHit(at, strength) {
  if (FAST || !Sfx.isEnabled()) return;
  setTimeout(function () { Sfx.hit(strength); }, Math.max(0, Math.round(at)));
}

/* 动画收尾：把终值写回 inline style 再取消动画（避免 fill:forwards 一直挂着、越积越多） */
function finishAnim(d, a1, a2, p, at) {
  setTimeout(function () {
    d.rotX = norm360(p.toX); d.rotY = norm360(p.toY);
    d.cube.style.transform = 'rotateX(' + d.rotX + 'deg) rotateY(' + d.rotY + 'deg)';
    d.wrap.style.transform = poseStr(d.x, d.y, d.rot, dieSize / 2 + (d.hEnd || 0));
    try { a1.cancel(); a2.cancel(); } catch (e) { }
  }, at + 20);
}

/* 瞬时精确摆位（自检探针、?demo= 快进用） */
function settle(dice, instant) {
  for (var i = 0; i < diceEls.length; i++) {
    var r = FACE_ROT[dice[i]] || [0, 0];
    var d = diceEls[i];
    d.rotX = r[0]; d.rotY = r[1];
    d.cube.style.transform = 'rotateX(' + r[0] + 'deg) rotateY(' + r[1] + 'deg)';
  }
}

/* 跳过动画：把 WAAPI 全部取消，再把位置/朝向直接摆到最终姿态。
   注意 wrap 的位置也必须显式写回 —— 取消动画会让它弹回动画前的旧位置。 */
function snapDice(dice) {
  for (var i = 0; i < diceEls.length; i++) {
    var d = diceEls[i];
    try {
      if (d.wrap.getAnimations) d.wrap.getAnimations().forEach(function (a) { a.cancel(); });
      if (d.cube.getAnimations) d.cube.getAnimations().forEach(function (a) { a.cancel(); });
    } catch (e) { }
    var r = FACE_ROT[dice[i]] || [0, 0];
    d.rotX = norm360(r[0]); d.rotY = norm360(r[1]);
    d.cube.style.transform = 'rotateX(' + d.rotX + 'deg) rotateY(' + d.rotY + 'deg)';
    d.wrap.style.transform = poseStr(d.x, d.y, d.rot, dieSize / 2);
  }
}
function skipAnim() {
  if (!SKIP) return false;
  var fn = SKIP;
  SKIP = null;
  try { fn(); } catch (e) { window.__logErr('skip: ' + e.message); }
  return true;
}
