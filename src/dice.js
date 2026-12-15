/* ============================================================================
   ⑥ 3D 骰子
   ============================================================================ */
var PIP = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
/* 显示 N 点时的基础角度 */
var FACE_ROT = {
  1: [0, 0], 6: [0, 180], 3: [0, -90], 4: [0, 90], 2: [-90, 0], 5: [90, 0]
};
var diceEls = [];
var dieSize = 40;
var DIE_MIN = 22, DIE_MAX = 44;      /* 下限只是兜底：正常都取"碗宽/14"，这样各视口的松紧一致 */
/* 上一次 buildDice 时的碗宽。手机上滚动页面会让地址栏收起/展开 → 视口高度变 → resize 连发；
   宽度没变就说明"碗没变"，这时绝不能重排骰子（否则会抽到新的随机位置，看着就是骰子乱动）。 */
var lastBowlW = 0;

/* resize 时到底要不要重排骰子 —— 只有"碗宽真的变了"才需要。
   抽成独立函数是为了能被同步断言直接测：真正的处理器挂了 180ms 防抖，探针测不到。
   ⚠️ 手机上滚动页面时地址栏收起/展开 → 只改视口高度、**不改宽度** →
   这里必须返回 false。否则每次滚动都会把骰子重排到新的随机位置（用户报的"骰子乱动"）。 */
function needsRelayout(bowlW) {
  var w = bowlW || 0;
  return !!w && w !== lastBowlW;
}

function norm360(v) { return ((v % 360) + 360) % 360; }

function buildDice(opts) {
  /* keep=true：只按新尺寸等比还原落位，**不重新随机**。
     窗口尺寸变化（含手机滚动引起的视口变化）走这条；开局走默认的重新随机。 */
  var keep = !!(opts && opts.keep);
  var prev = keep && diceEls.length === 6
    ? diceEls.map(function (d) { return { nx: d.nx, ny: d.ny, rot: d.rot }; })
    : null;
  var field = document.getElementById('dice-field');
  if (!field) return;
  var wrapBox = document.getElementById('bowl-wrap') || field;
  var bowlW = wrapBox.clientWidth || 420;
  /* 比例：碗宽 ≈ 14 个骰子宽（用户：比一开始的 7.5 小，但比照图的 20 大，得保证点数看得清） */
  var size = Math.round(Math.min(DIE_MAX, Math.max(DIE_MIN, bowlW / 14)));
  dieSize = size;
  lastBowlW = bowlW;
  document.documentElement.style.setProperty('--die', size + 'px');
  field.innerHTML = '';
  diceEls = [];
  var h = size / 2;
  var faceTrans = {
    1: 'translateZ(' + h + 'px)',
    6: 'rotateY(180deg) translateZ(' + h + 'px)',
    3: 'rotateY(90deg) translateZ(' + h + 'px)',
    4: 'rotateY(-90deg) translateZ(' + h + 'px)',
    2: 'rotateX(90deg) translateZ(' + h + 'px)',
    5: 'rotateX(-90deg) translateZ(' + h + 'px)'
  };
  for (var i = 0; i < 6; i++) {
    var wrap = document.createElement('div');
    wrap.className = 'die-wrap';
    var cube = document.createElement('div');
    cube.className = 'cube';
    for (var v = 1; v <= 6; v++) {
      var f = document.createElement('div');
      f.className = 'face';
      f.setAttribute('data-v', v);
      f.style.transform = faceTrans[v];
      var idx = PIP[v];
      for (var k = 0; k < 9; k++) {
        var cell = document.createElement('span');
        cell.className = 'cell';
        if (idx.indexOf(k) >= 0) {
          var pip = document.createElement('i');
          pip.className = 'pip' + ((v === 1 || v === 4) ? ' red' : '');
          cell.appendChild(pip);
        }
        f.appendChild(cell);
      }
      cube.appendChild(f);
    }
    wrap.appendChild(cube);
    field.appendChild(wrap);
    diceEls.push({ wrap: wrap, cube: cube, x: 0, y: 0, rot: 0, rotX: 0, rotY: 0, x0: 0, y0: 0, rot0: 0, nx: 0, ny: 0 });
  }
  /* 归一化落位还记得住 → 按新椭圆等比还原；否则（开局/首次）重新随机撒一次 */
  var restored = false;
  if (prev && isFinite(prev[0].nx) && isFinite(prev[0].ny) &&
      (prev[0].nx !== 0 || prev[0].ny !== 0)) {
    for (i = 0; i < diceEls.length; i++) {
      diceEls[i].nx = prev[i].nx;
      diceEls[i].ny = prev[i].ny;
      diceEls[i].rot = prev[i].rot;
    }
    applyNormSpots();
    restored = true;
  }
  if (!restored) layoutDice(true);
}

/* 一颗骰子的 transform。z 默认抬半个边长（让它"坐"在碗底平面上）；
   腾空时可以额外抬高，六颗骰子各占一层高度 → 空中不会互相穿模 */
function poseStr(x, y, rot, z) {
  var zz = (z == null ? dieSize / 2 : z);
  return 'translate(-50%,-50%) translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,' +
    zz.toFixed(1) + 'px) rotateZ(' + rot.toFixed(1) + 'deg)';
}

/* 落点/碰撞的几何常数 */
/* 骰子间距：两颗"边长 R、各自转了角度"的方块不重叠，按分离轴定理，沿最优轴只要
      need = R/2 · (1 + |cosΔ| + |sinΔ|)      （Δ = 两颗的转角差）
   就够了。Δ=0 时等于 R（贴齐摆放只要一个边长）；最坏在 Δ=45°，need = 1.207R。
   所以分离距离取 1.21R 就够了 —— 硬按 2·(R·√2/2) = 1.414R 会白白浪费空间，
   把骰子推得满碗都是（用户要的是"骰子拢在碗底附近"）。 */
function pairNeed(rotA, rotB, R) {
  var d = rotA - rotB;
  return R / 2 * (1 + Math.abs(Math.cos(d)) + Math.abs(Math.sin(d)));
}
var MIN_SEP_F = 1.24;                    /* 实际施加的圆盘分离距离（紧界 1.207R，外加解算残余的余量） */
var MIN_SEP_TIGHT = 1.207;               /* 真·任何角度都不重叠的紧界，断言按这个查 */
var TWIST_LO = 20, TWIST_HI = 40;        /* 落定时在初始朝向上再拧这么多度（有转动感，又不至于乱转） */

/* 骰子可活动区：**与碗底同心的圆**。骰子的 transform 以场地中心为原点
   （.die-wrap 锚在 left:50%/top:50%，落区又断言过与碗底外接矩形同心），
   所以活动圆的圆心就是原点 —— cy 恒为 0，半径 = 碗底半径 × AREA_F。
   在骰子平面的本地坐标系里碗底本来就是正圆（渲染时 rotateX(18°) 把圆压缩成
   碗底的投影椭圆）。2026-09-16 前这里是三个手调常数（0.62 / 0.58 / -0.08）：
   活动区缩到碗底的六成、圆心还往远侧偏 4% —— 用户报"骰子不怎么落在椭圆
   下面五分之一"，就是被这个缩小 + 偏移挡住的。 */
var AREA_F = 0.72;                                     /* 活动圆半径 / 碗底半径（用户：缩小 10%，稍微集中） */

function diceArea() {
  var f = document.getElementById('dice-field');
  var W = (f && f.clientWidth) || 260, H = (f && f.clientHeight) || 120;
  return { rx: W / 2 * AREA_F, ry: H / 2 * AREA_F, cy: 0 };
}

/* 骰子外缘到碗口金边必须留的余量：外缘到碗口的归一化距离要 ≤ RIM_MARGIN（1 = 正好贴到金边）。
   只要求"不越出"是不够的 —— 贴着金边也算合格，看起来就像跟碗口重合了。 */
var RIM_MARGIN = 0.85;
var FOOT_R = 0.71;                       /* 方块绕法线任意角度的外接半径系数 = √2/2 */

/* 防穿模的根治手段：把落点互相推开，直到任意两颗的中心距 ≥ 骰子边长×1.21，
   并始终把每颗都夹回"碗底那一小圈"里。只靠随机取点保证不了不重叠。 */
function relaxSpots(pts) {
  var f = document.getElementById('dice-field');
  if (!f || pts.length < 2) return pts;
  var ar = diceArea();
  var minD = dieSize * MIN_SEP_F, i, j, it, moved;
  /* 夹回椭圆：沿原点方向等比缩放，方向不变 */
  function clamp(p) {
    var dy = p.y - ar.cy;
    var e = Math.sqrt((p.x / ar.rx) * (p.x / ar.rx) + (dy / ar.ry) * (dy / ar.ry));
    if (e > 1) { p.x /= e; p.y = ar.cy + dy / e; }
  }
  for (i = 0; i < pts.length; i++) clamp(pts[i]);
  for (it = 0; it < 40; it++) {
    moved = false;
    for (i = 0; i < pts.length; i++) {
      for (j = i + 1; j < pts.length; j++) {
        var dx = pts[j].x - pts[i].x, dy = pts[j].y - pts[i].y;
        var d = Math.hypot(dx, dy);
        if (d >= minD) continue;
        var ux = d < 0.01 ? 1 : dx / d, uy = d < 0.01 ? 0 : dy / d;
        var need = (minD - d) / 2 + 0.4;
        pts[i].x -= ux * need; pts[i].y -= uy * need;
        pts[j].x += ux * need; pts[j].y += uy * need;
        moved = true;
      }
      clamp(pts[i]);
    }
    if (!moved) break;
  }
  for (i = 0; i < pts.length; i++) clamp(pts[i]);
  /* 兜底：万一推不开，就直接按 3×2 的六宫格摆 —— 位置确定，间距必然达标。
     （注意：不能靠"整体缩小"来解，缩小只会让间距更小，那是反的。） */
  var worst = Infinity;
  for (i = 0; i < pts.length; i++) {
    for (j = i + 1; j < pts.length; j++) {
      var dw = Math.hypot(pts[j].x - pts[i].x, pts[j].y - pts[i].y);
      if (dw < worst) worst = dw;
    }
  }
  if (worst < minD) {
    var gapX = Math.min(ar.rx * 2 / 3, minD), gapY = Math.min(ar.ry, minD);
    for (i = 0; i < pts.length; i++) {
      var col = i % 3, row = (i - col) / 3;
      pts[i].x = (col - 1) * gapX;
      pts[i].y = ar.cy + (row - 0.5) * gapY;
    }
  }
  return pts;
}

function randomSpots(n) {
  var ar = diceArea();
  var pts = [], tries;
  for (var i = 0; i < n; i++) {
    var best = null, bestD = -1;
    for (tries = 0; tries < 60; tries++) {
      var a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random());
      var x = Math.cos(a) * ar.rx * r, y = ar.cy + Math.sin(a) * ar.ry * r;
      var d = 1e9;
      for (var j = 0; j < i; j++) {
        var dd = Math.hypot(x - pts[j].x, y - pts[j].y);
        if (dd < d) d = dd;
      }
      if (d > bestD) { bestD = d; best = { x: x, y: y }; }
      if (bestD > dieSize * MIN_SEP_F * 1.05) break;
    }
    pts.push(best);
  }
  return relaxSpots(pts);
}

/* 把像素落位换成"相对活动椭圆的归一化坐标"存起来 —— 尺寸变了也能等比还原。
   归一化是必要的：碗宽一变，同一组像素坐标指向的位置完全不同。 */
function storeNorm(d) {
  var ar = diceArea();
  d.nx = ar.rx ? d.x / ar.rx : 0;
  d.ny = ar.ry ? (d.y - ar.cy) / ar.ry : 0;
}
/* 用当前（可能是新尺寸的）椭圆把归一化坐标还原成像素落位并写出 transform */
function applyNormSpots() {
  var ar = diceArea();
  for (var i = 0; i < diceEls.length; i++) {
    var d = diceEls[i];
    d.x = d.nx * ar.rx;
    d.y = ar.cy + d.ny * ar.ry;
    d.x0 = d.x; d.y0 = d.y; d.rot0 = d.rot;
    d.wrap.style.transform = poseStr(d.x, d.y, d.rot);
  }
}

/* 摆一次落位（开局、窗口尺寸变化时用），同时把"上一落位"对齐 */
function layoutDice(instant) {
  var pts = randomSpots(diceEls.length);
  for (var i = 0; i < diceEls.length; i++) {
    var d = diceEls[i], p = pts[i] || { x: 0, y: 0 };
    d.x = p.x; d.y = p.y;
    d.rot = Math.round(Math.random() * 36 - 18);
    d.x0 = d.x; d.y0 = d.y; d.rot0 = d.rot;
    storeNorm(d);
    d.wrap.style.transform = poseStr(d.x, d.y, d.rot);
  }
}

/* 只规划下一落点，不立即生效（留给动画从旧落点抛过去） */
function planLanding() {
  var pts = randomSpots(diceEls.length);
  for (var i = 0; i < diceEls.length; i++) {
    var d = diceEls[i], p = pts[i] || { x: 0, y: 0 };
    d.x0 = d.x; d.y0 = d.y; d.rot0 = d.rot;
    d.x = p.x; d.y = p.y;
    d.rot = d.rot0 + (Math.random() < 0.5 ? -1 : 1) * (TWIST_LO + Math.random() * (TWIST_HI - TWIST_LO));
    storeNorm(d);
  }
}

/* 纯函数：从 cur 角度滚到"目标点数"，顺向至少滚 minTurns 整圈，落定角 ≡ 目标角 (mod 360) */
function spinPlan(curX, curY, value, minTurns) {
  var t = FACE_ROT[value] || [0, 0];
  var base = 360 * (minTurns == null ? 2 : minTurns);
  var toX = curX + base + norm360(t[0] - curX);
  var toY = curY + base + norm360(t[1] - curY);
  return {
    fromX: curX, fromY: curY, toX: toX, toY: toY,
    turnsX: (toX - curX) / 360, turnsY: (toY - curY) / 360
  };
}
