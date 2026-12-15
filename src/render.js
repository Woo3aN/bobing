/* ============================================================================
   ⑦ 渲染
   ============================================================================ */
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, function (m) {
    return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m];
  });
}

function renderAll() {
  if (!state) return;
  renderPhaseBar();
  renderPool();
  renderPlayers();
  renderLog();
  updateRollButton();
  renderAutoBar();                         /* 自动模式的按钮组/速度高亮 */
  renderRulesOdds();                       /* 规则页的"本局 N 次"要跟着掷骰实时走 */
  var sm = document.getElementById('modal-stat');
  if (sm && sm.classList.contains('show')) renderStatModal();   /* 概率弹层开着时才重建 */
}

/* 本局用时（多人局也算）。state.endedAt 在 finishGame 里写入，未结束时按当前时间算。 */
function fmtDur(ms) {
  var s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return s + '秒';
  var mm = Math.floor(s / 60), ss = s % 60;
  if (mm < 60) return mm + '分' + (ss ? ss + '秒' : '');
  return Math.floor(mm / 60) + '小时' + (mm % 60) + '分';
}
function gameElapsed() {
  var end = state.endedAt || state.solo.endedAt || Date.now();
  return fmtDur(end - state.startedAt);
}
function soloElapsed() { return gameElapsed(); }
/* 状态栏中间那颗胶囊的文字（秒表每秒只改这一个节点） */
function roundPillText() {
  var solo = state.mode === 'solo';
  if (state.phase === 'over') {
    return solo ? ('共 ' + state.rollCount + ' 把 · 用时 ' + gameElapsed())
                : ('共 ' + state.round + ' 轮 · 用时 ' + gameElapsed());
  }
  if (state.phase === 'final') {
    return solo ? ('收官第 ' + state.finalRoundNo + ' 轮 · 第 ' + (state.rollCount + 1) + ' 把')
                : ('收官第 ' + state.finalRoundNo + ' 轮（' + state.finalRolls + '/' + state.players.length + '）');
  }
  return solo ? ('用时 ' + gameElapsed()) : ('第 ' + state.round + ' 轮 · 用时 ' + gameElapsed());
}
function soloVerdict(n) {
  if (!n) return '这碗有点沉，下把转运';
  if (n <= 3) return '手气爆棚！前三把就摸到状元';
  if (n <= 10) return '锦鲤附体，手气相当旺';
  if (n <= 30) return '稳当，是正经博饼的手气';
  if (n <= 80) return '慢慢来，博饼讲的是缘分';
  return '这碗有点沉，下把转运';
}

function renderPhaseBar() {
  var p = state.players[state.current];
  var who = document.getElementById('bar-who');
  var round = document.getElementById('bar-round');
  var left = document.getElementById('bar-left');
  var solo = state.mode === 'solo';
  if (state.phase === 'over') {
    who.innerHTML = '本局结束';
    round.className = 'pill';
  } else if (state.phase === 'final') {
    who.innerHTML = solo
      ? '收官轮 · 最后一博，还能夺状元'
      : '收官轮 · 轮到 <em>' + escapeHtml(p.name) + '</em> 博最后一博';
    round.className = 'pill hot';
  } else {
    who.innerHTML = solo
      ? '单人挑战 · 第 <em>' + (state.rollCount + 1) + '</em> 把'
      : '轮到 <em>' + escapeHtml(p.name) + '</em> 博饼';
    round.className = 'pill';
  }
  round.textContent = roundPillText();
  left.textContent = solo
    ? ('已博到 ' + (awardedCount(p) + p.cakes.zhuangyuan) + ' 份 · 场上剩 ' + totalLeft() + ' 份')
    : ('场上剩 ' + totalLeft() + ' 份');
}

/* 概率弹层：每个奖项的「理论概率 vs 本局实际频率」。
   本局没博过也能看（只看理论那一列），博的过程中实时刷新。 */
function renderStatModal() {
  var box = document.getElementById('stat-table');
  if (!box) return;
  var rolls = (state && state.rollCount) || 0;
  var dist = (state && state.dist) || {};
  var sum = document.getElementById('stat-summary');
  if (sum) {
    if (!state) sum.textContent = '还没开桌 — 先看理论概率。';
    else if (!rolls) sum.innerHTML = '本局还没博过，下面是理论概率；一开博这里会实时更新。';
    else {
      var zy = state.zyHolder === null ? null : state.players[state.zyHolder];
      sum.innerHTML = '本局已博 <b>' + rolls + '</b> 次、用时 <b>' + gameElapsed() + '</b>；' +
        (zy ? ('状元归 <b>' + escapeHtml(zy.name) + '</b>') : '状元尚未博出') + '。';
    }
  }
  var html = '<div class="srow head"><span>奖项</span><span>本局次数</span>' +
    '<span>本局频率</span><span>理论概率</span><span>偏差</span></div>';
  var rows = RULES_ROWS.concat([{ key: 'none', name: '无红四' }]);
  for (var i = 0; i < rows.length; i++) {
    var k = rows[i].key;
    var g = GRADE[k];
    var name = rows[i].name || g.name;
    var cnt = dist[k] || 0;
    var act = rolls ? cnt / rolls : 0;
    var th = THEORY[k] / THEORY_TOTAL;
    /* 偏差用"百分点"表示（实际 - 理论），掷得少的时候摆动很大是正常的 */
    var dpp = (act - th) * 100;
    var dCls = 'sd' + (Math.abs(dpp) < 0.01 ? '' : (dpp > 0 ? ' more' : ' less'));
    html += '<div class="srow' + (g.tier >= 100 ? ' top' : '') + '" id="sr-' + k + '">' +
      '<span class="sn">' + name +
        (rolls ? '<span class="sbar"><i style="width:' + Math.min(100, act * 100).toFixed(1) + '%"></i></span>' : '') +
      '</span>' +
      '<span class="sc">' + cnt + ' 次</span>' +
      '<span class="sp">' + (rolls ? oddsPct(cnt, rolls) : '—') + '</span>' +
      '<span class="st">' + oddsPct(THEORY[k]) +
        '<em>' + THEORY[k] + ' 种骰面</em></span>' +
      '<span class="' + dCls + '">' + (!rolls ? '—' : (dpp >= 0 ? '+' : '') + dpp.toFixed(1)) + '</span>' +
      '</div>';
  }
  box.innerHTML = html;
}

function renderPool() {
  var el = document.getElementById('pool');
  if (!el) return;
  var html = '';
  /* 状元行 */
  var zy = state.zyHolder === null ? null : state.players[state.zyHolder];
  html += '<div class="prow zy"><span class="pn">状元</span><span class="pc2' + (zy ? '' : ' none') + '">' +
    (zy ? escapeHtml(zy.name) + ' 持有' + (state.zyGrade ? '（' + state.zyGrade.name + '）' : '') : '尚未博出') +
    '</span></div>';
  for (var i = 1; i < CAKE_ORDER.length; i++) {
    var k = CAKE_ORDER[i], left = state.pool[k], q = poolQuota(k);
    var pct = q ? (left / q * 100) : 0;
    html += '<div class="prow' + (left === 0 ? ' empty' : '') + '">' +
      '<span class="pn">' + CAKE[k].name + '</span>' +
      '<span class="pb"><i style="width:' + pct.toFixed(1) + '%"></i></span>' +
      '<span class="pc">' + left + '/' + q + '</span>' +
      '<span class="pd">' + ((state.dist && state.dist[CAKE_GRADE[k]]) || 0) + ' 次</span></div>';
  }
  el.innerHTML = html;
}

function renderPlayers() {
  var el = document.getElementById('players');
  if (!el) return;
  var html = '';
  for (var i = 0; i < state.players.length; i++) {
    var p = state.players[i];
    var cnt = awardedCount(p) + p.cakes.zhuangyuan;
    var parts = [];
    for (var j = 0; j < CAKE_ORDER.length; j++) {
      var k = CAKE_ORDER[j];
      if (p.cakes[k] > 0) {
        parts.push('<span class="pchip' + (k === 'zhuangyuan' ? ' zy' : '') + '">' +
          CAKE[k].name + '×' + p.cakes[k] + '</span>');
      }
    }
    html += '<div class="pcard' + (i === state.current && state.phase !== 'over' ? ' active' : '') + '">' +
      '<div class="pav">' + p.av + '</div>' +
      '<div class="pinfo"><div class="pname">' + escapeHtml(p.name) +
        (p.cakes.zhuangyuan > 0 ? '<span class="badge">状元</span>' : '') + '</div>' +
        '<div class="pdetail">' + (parts.length ? parts.join('') : '<span class="pempty">还没开张</span>') + '</div></div>' +
      '<div class="ptotal">' + cnt + '<small>份</small></div></div>';
  }
  el.innerHTML = html;
}

function renderLog() {
  var el = document.getElementById('log');
  if (!el) return;
  if (!state.log.length) { el.innerHTML = '<div class="empty-tip">还没有人下碗</div>'; return; }
  var html = '';
  for (var i = 0; i < state.log.length; i++) {
    var e = state.log[i];
    if (e.sys) { html += '<div class="lrow"><span class="tag">提示</span> ' + e.html + '</div>'; continue; }
    html += '<div class="lrow ' + e.cls + '">' + e.av + ' <b>' + escapeHtml(e.name) + '</b>' +
      ' 博出 <b>' + escapeHtml(e.label) + '</b>' +
      '<span class="tag">' + escapeHtml(e.action) + '</span>' +
      '<div class="dice">骰面 ' + e.dice.join(' ') + ' · ' + escapeHtml(e.msg) + '</div></div>';
  }
  el.innerHTML = html;
}

function showResult(grade, entry) {
  var box = document.getElementById('result');
  box.className = 'result' + (grade.zy ? ' zy' : (grade.cake && state.pool ? ' hit' : ' miss'));
  if (entry) {
    if (entry.action === '空手') box.className = 'result miss';
    else if (entry.action === '得奖' || entry.action === '得状元') box.className = 'result hit';
    if (entry.action === '夺状元') box.className = 'result zy';
    if (entry.action === '无') box.className = 'result miss';
  }
  document.getElementById('res-name').textContent = grade.name + (grade.zy ? ' · 状元级' : '');
  document.getElementById('res-dice').textContent = '骰面 ' + state.dice.join(' ') + ' ｜ ' + grade.label;
  document.getElementById('res-desc').textContent = entry ? entry.msg : '';
}

function updateRollButton() {
  var b = document.getElementById('btn-roll');
  if (!b) return;
  /* 本局结束后这个按钮变成「看结算」的入口 —— 结算面板点过「先看看」关掉之后，
     这是唯一能回去（并点「再来一局」）的地方。旧版本关掉就再也回不去（用户报的）。 */
  if (state.phase === 'over') { b.disabled = false; b.textContent = '本局结束 · 看结算'; return; }
  if (state.online) {
    /* 掉线时 send 会被静默丢弃 —— 必须换成明确文案，否则看起来就是"点了没反应" */
    if (state.online.waiting) { b.disabled = true; b.textContent = '等待掷骰结果…'; return; }
    var lk = state.online.link;
    if (lk === 'down') { b.disabled = true; b.textContent = '重连中…'; return; }
    if (lk === 'dead') { b.disabled = true; b.textContent = '连接已断开 · 请退出重进'; return; }
    /* ⚠️ 最高优先级：**自己被托管** → 主按钮永远是可点的取消入口。
       判据是"我的座次在托管中"（auto[我] 存在），**与当前轮到谁无关** ——
       代博一发生轮次就推进到下家了（代博 = 替他博完这一把），
       若用 current===我 判断，本人的取消入口会在代博后立刻消失、只剩"等 XX 博…"，
       用户就永远点不到取消（2026-09-19 实测两轮才定位到）。 */
    var mySeat = state.online.seat;
    var myAuto = typeof NET !== 'undefined' && NET.autoCount ? NET.autoCount(mySeat) : 0;
    var myAt = typeof NET !== 'undefined' && NET.goneAtOf ? NET.goneAtOf(mySeat) : 0;
    /* ⚠️ 托管满 2 分钟（从"我最后活动"起算）= 已彻底断线、被真正移出本局：连本人也不能再点取消
       （服务端也会拒绝）。否则"人还在页面但 2 分钟没动"的玩家一点取消就复活（2026-09-19 实测）。 */
    var myGone = !!(myAuto > 0 && myAt && Date.now() - myAt >= OFFLINE_MS);
    if (myGone) {
      b.disabled = true;
      b.textContent = '观战中 · 你已掉线太久被移出（下一局可参与）';
      return;
    }
    if (myAuto > 0) {
      b.disabled = false;
      b.textContent = myAuto >= 5
        ? '取消自动跳过 · 我回来了'
        : '取消代博（' + myAuto + '/5）· 我回来了';
      return;
    }
    /* 全场都进入跳过阶段（含"最后一人都掉线"时服务端补足的状态）→ 没人能推进了：
       明确告知"停止推进、等解散"，而不是停在「代博中（n/5）」让人以为卡死。 */
    if (allSkipping()) {
      b.disabled = true;
      b.textContent = '全员掉线 · 本局已停止，2 分钟后自动解散';
      if (!allSkippingToasted) { allSkippingToasted = true; toast('全员掉线，本局已停止推进（2 分钟后自动解散）'); }
      return;
    }
    var mine = state.current === state.online.seat;
    var cnt = typeof NET !== 'undefined' && NET.autoCount ? NET.autoCount(state.current) : 0;
    var beingAuto = cnt > 0;
    var dead = !!((state.online.off && state.online.off[state.current]) || beingAuto);
    var pending = state.online.skipSeat === state.current && state.online.skipAt &&
                  (Date.now() - state.online.skipAt < 4000);
    if (dead || beingAuto) {   /* 别人掉线/挂机 → 自动处置；我自己自由时还能手动推一把 */
      /* 直接掉线等 5 秒、无操作等 15 秒 → 自动代博 5 把（间隔 0.4 秒）→ 满后 0.2 秒即自动跳过。
         ⚠️ 本人被托管的情况在上面 **已优先返回**（取消入口全覆盖），这里是其他人的视角。
         ⚠️ 不看 busy：代博回放的动画期间状态也不能乱。
         ⚠️⚠️ 我**自由**（自己没被托管）时按钮必须可点 —— 主动替掉线者跳过这一把：
         特别是"只剩我一个在线、其他人都掉线"时，我端要是也停摆就没人能推进局面了
         （2026-09-19 用户实测：卡在「自动跳过中」界面点不动）。 */
      var who = mine ? '连接不稳' : state.players[state.current].name;
      if (mine) {   /* 轮到我但我没被托管（刚取消/宽限期）→ 正常掷骰 */
        b.disabled = !!state.busy;
        b.textContent = state.busy ? '骰子飞着呢…' : '轮到你了 · 博！';
        return;
      }
      /* 我自由 + 该座次确实可跳（满 5 把 / 已掉线）→ 可点 */
      var otherOff = !!(state.online.off && state.online.off[state.current]);
      var canPush = (cnt >= AUTO_ROLL_MAX) || otherOff;
      /* ⚠️ 只有"我端自动循环真的停了"（切后台回来、循环被停）才给手动入口；
         正常推进中继续显示状态文案 —— 用户 2026-09-19 反馈："不该需要我点"。
         idleTimer 非空 = 我端每 0.2~0.4 秒在自动替 ta 代博/跳过。 */
      var autoRunning = !!idleTimer;
      if (canPush && !autoRunning) {
        b.disabled = false;
        b.textContent = pending ? '已请求跳过…' : (who + ' · 点此跳过这一把');
        return;
      }
      b.disabled = true;
      b.textContent = cnt >= AUTO_ROLL_MAX ? (pending ? '已请求跳过…' : who + ' · 自动跳过中…')
        : cnt > 0 ? who + ' · 代博中（' + cnt + '/5）'
        : (pending ? '已请求跳过…' : who + ' · 即将自动代博');
      return;
    }
    b.disabled = !!state.busy || !mine;
    var op = state.players[state.current];
    b.textContent = state.busy ? '骰子飞着呢…' : (mine ? '轮到你了 · 博！' : '等 ' + op.name + ' 博…');
    return;
  }
  b.disabled = !!state.busy;
  var p = state.players[state.current];
  b.textContent = state.busy ? '骰子飞着呢…'
    : (state.mode === 'solo' ? '博 一 次' : '轮到 ' + p.name + ' · 博');
}
