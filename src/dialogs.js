/* ============================================================================
   ⑨ 弹层
   ============================================================================ */
function openModal(id) { document.getElementById(id).classList.add('show'); }
function closeModal(id) { document.getElementById(id).classList.remove('show'); }

/* 规则页数据（唯一的真源，规则页渲染与自检探针共用，防止文案与引擎脱节） */
var RULES_ROWS = [
  { key: 'jinHua',     dice: [4, 4, 4, 4, 1, 1], desc: '四粒红四带两粒红一', mark: '最大' },
  { key: 'liuPouHong', dice: [4, 4, 4, 4, 4, 4], desc: '六粒骰子全是红四点' },
  { key: 'bianDiJin',  dice: [1, 1, 1, 1, 1, 1], desc: '六粒骰子全是红一点' },
  { key: 'heiLiuBo',   dice: [6, 6, 6, 6, 6, 6], desc: '六粒相同黑点数（二/三/五/六各一种，共 4 种）' },
  { key: 'wuHong',     dice: [4, 4, 4, 4, 4, 2], desc: '五粒红四，比带点大小' },
  { key: 'wuZi',       dice: [5, 5, 5, 5, 5, 3], desc: '五粒相同（四点除外），比剩余那颗大小' },
  { key: 'siDianHong', dice: [4, 4, 4, 4, 3, 6], desc: '四粒红四，比另外两颗之和' },
  { key: 'duiTang',    dice: [1, 2, 3, 4, 5, 6], desc: '一到六点各一粒' },
  { key: 'sanHong',    dice: [4, 4, 4, 2, 3, 5], desc: '三粒红四' },
  { key: 'siJin',      dice: [1, 1, 1, 1, 3, 5], desc: '四粒相同点数（四点除外）' },
  { key: 'erJu',       dice: [4, 4, 2, 5, 6, 3], desc: '两粒红四' },
  { key: 'yiXiu',      dice: [4, 1, 2, 5, 5, 6], desc: '一粒红四' }
];

function renderRulesTable() {
  var rows = RULES_ROWS;
  var html = '';
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i], g = GRADE[r.key];
    html += '<div class="rrow' + (g.tier >= 100 ? ' top' : '') + '">' +
      '<div class="rname">' + g.name + (r.mark ? '<span class="mk">' + r.mark + '</span>' : '') +
        '<div class="rdesc">' + r.desc + '</div></div>' +
      '<div class="minidice">' + miniDice(r.dice) + '</div>' +
      '<div class="rcount">' + quotaOf(g.cake) + ' 份<small>' + CAKE[g.cake].name + '</small></div>' +
      '<div class="rodd" id="ro-' + r.key + '"></div>' +
      '</div>';
  }
  document.getElementById('rules-table').innerHTML = html;
  renderRulesOdds();
}

/* 规则页每行的赔率栏：理论概率（穷举算出的固定值）+ 本局实际频率。
   只更新这 13 个文本节点 —— 整表重建要造 648 个迷你骰子元素，每次掷骰都重建太浪费。 */
function renderRulesOdds() {
  var rolls = (state && state.rollCount) || 0;
  for (var i = 0; i < GRADE_KEYS.length; i++) {
    var k = GRADE_KEYS[i];
    var el = document.getElementById('ro-' + k);
    if (!el) continue;
    var c = (state && state.dist) ? state.dist[k] : 0;
    el.innerHTML = '<b>理论 ' + oddsPct(THEORY[k]) + '</b>' +
      '<small>本局 ' + c + ' 次 · ' + (rolls ? oddsPct(c, rolls) : '—') + '</small>';
  }
}
function miniDice(dice) {
  var html = '';
  for (var i = 0; i < dice.length; i++) {
    var v = dice[i], idx = PIP[v];
    html += '<span class="md">';
    for (var k = 0; k < 9; k++) {
      if (idx.indexOf(k) >= 0) html += '<i class="' + ((v === 1 || v === 4) ? 'r' : '') + '"></i>';
      else html += '<i class="e"></i>';
    }
    html += '</span>';
  }
  return html;
}

/* ---- 战绩存储 ---- */
var HKEY = 'bobing.history.v1';
function loadHistory() {
  try {
    var s = localStorage.getItem(HKEY);
    return s ? JSON.parse(s) : [];
  } catch (e) { return []; }
}
function saveHistory(list) {
  try { localStorage.setItem(HKEY, JSON.stringify(list.slice(0, 50))); } catch (e) { }
}
function saveGameRecord() {
  var rec = {
    ts: Date.now(),
    rounds: state.round,
    mode: state.mode,
    rolls: state.rollCount,
    firstZyRoll: state.solo.firstZyRoll,
    zy: state.zyHolder === null ? null : state.players[state.zyHolder].name,
    zyGrade: state.zyGrade ? state.zyGrade.name : null,
    steal: state.zyStealCount,
    dur: (state.endedAt || Date.now()) - state.startedAt,
    quota: Object.assign({}, state.quota || QUOTA),
    players: state.players.map(function (p) {
      return {
        name: p.name, av: p.av, rolls: p.rolls,
        cakes: JSON.parse(JSON.stringify(p.cakes)),
        total: awardedCount(p) + p.cakes.zhuangyuan
      };
    })
  };
  var list = loadHistory();
  list.unshift(rec);
  saveHistory(list);
}
function fmtTime(ts) {
  var d = new Date(ts);
  function z(n) { return n < 10 ? '0' + n : '' + n; }
  return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + z(d.getHours()) + ':' + z(d.getMinutes());
}
function cakeBrief(c) {
  var out = [];
  for (var i = 0; i < CAKE_ORDER.length; i++) { if (c[CAKE_ORDER[i]] > 0) out.push(CAKE[CAKE_ORDER[i]].name + '×' + c[CAKE_ORDER[i]]); }
  return out.length ? out.join(' ') : '空手';
}
function renderHistModal() {
  var now = document.getElementById('hist-now');
  var entries = state ? state.log.filter(function (e) { return !e.sys; }) : [];
  if (!entries.length) now.innerHTML = '<div class="empty-tip">本局还没有记录</div>';
  else {
    var h = '';
    for (var i = 0; i < Math.min(entries.length, 60); i++) {
      var e = entries[i];
      h += '<div class="hrow"><div class="h1">' + e.av + ' ' + escapeHtml(e.name) + ' · ' + escapeHtml(e.label) +
        '<span class="t">' + escapeHtml(e.action) + '</span></div>' +
        '<div class="h2">骰面 ' + e.dice.join(' ') + ' · ' + escapeHtml(e.msg) + '</div></div>';
    }
    now.innerHTML = h;
  }
  var list = loadHistory(), html = '';
  if (!list.length) html = '<div class="empty-tip">还没有存下过对局</div>';
  for (var j = 0; j < list.length; j++) {
    var r = list[j];
    var rank = r.players.slice().sort(function (a, b) { return b.total - a.total; });
    html += '<div class="hrow"><div class="h1">🀄 ' +
      (r.zy ? '状元：' + escapeHtml(r.zy) + (r.zyGrade ? '（' + r.zyGrade + '）' : '') : '状元虚位') +
      '<span class="t">' + fmtTime(r.ts) + ' · ' +
      (r.mode === 'solo'
        ? '单人挑战 · 共 ' + (r.rolls || '?') + ' 把 · 第 ' + (r.firstZyRoll || '—') + ' 把出状元'
        : r.rounds + ' 轮' + (r.steal ? ' · 夺状元' + r.steal + ' 次' : '')) +
      (r.dur ? ' · 用时 ' + fmtDur(r.dur) : '') + '</span></div>' +
      '<div class="h2">' + rank.map(function (p) { return p.av + p.name + ' ' + p.total + '块（' + cakeBrief(p.cakes) + '）'; }).join('　') + '</div></div>';
  }
  document.getElementById('hist-all').innerHTML = html;
}

function showResultModal() {
  var zy = state.zyHolder === null ? null : state.players[state.zyHolder];
  var sum = document.getElementById('res-summary');
  if (state.mode === 'solo') {
    var n = state.solo.firstZyRoll;
    var got = awardedCount(state.players[0]) + state.players[0].cakes.zhuangyuan;
    sum.innerHTML =
      '你一共博了 <b>' + state.rollCount + '</b> 把，用时 <b>' + soloElapsed() + '</b>，收下 <b>' + got + '</b> 份奖项。<br>' +
      (n ? '状元是第 <b>' + n + '</b> 把博出来的' + (state.zyGrade ? '（' + state.zyGrade.name + '）' : '')
        : '整局都没博出状元') +
      (state.solo.zyRefresh ? '，之后自己又把状元成绩刷新了 <b>' + state.solo.zyRefresh + '</b> 次' : '') +
      '。<br>『<b>' + soloVerdict(n) + '</b>』';
  } else {
    sum.innerHTML = zy
      ? '本局共' + state.round + '轮、用时 <b>' + gameElapsed() + '</b>，状元归 <b>' + escapeHtml(zy.name) + '</b>' +
        (state.zyGrade ? '，凭「' + state.zyGrade.name + '」拿下' : '') +
        (state.zyStealCount ? '；全场状元易主 ' + state.zyStealCount + ' 次。' : '。')
      : '本局共' + state.round + '轮、用时 <b>' + gameElapsed() + '</b>，状元最终无人博得。';
  }
  var rank = state.players.slice().sort(function (a, b) {
    var ta = awardedCount(a) + a.cakes.zhuangyuan, tb = awardedCount(b) + b.cakes.zhuangyuan;
    if (ta !== tb) return tb - ta;
    return (b.best ? b.best.tier : 0) - (a.best ? a.best.tier : 0);
  });
  var html = '';
  for (var i = 0; i < rank.length; i++) {
    var p = rank[i];
    html += '<div class="rk' + (i === 0 ? ' first' : '') + '">' +
      '<span class="no">' + (i + 1) + '</span>' +
      '<span class="av">' + p.av + '</span>' +
      '<span class="nm">' + escapeHtml(p.name) +
        (p.cakes.zhuangyuan > 0 ? ' 🏆' : '') +
        '<small>' + escapeHtml(cakeBrief(p.cakes)) + ' · 共博 ' + p.rolls + ' 次' +
        (p.best ? ' · 最好成绩 ' + escapeHtml(p.best.name) : '') + '</small></span>' +
      '<span class="tt">' + (awardedCount(p) + p.cakes.zhuangyuan) + '</span></div>';
  }
  document.getElementById('rank').innerHTML = html;
  /* 本局掷骰分布：按等级由高到低，含理论概率对照 */
  var rolls = state.rollCount || 0;
  var dhtml = '';
  for (var d = 0; d < RULES_ROWS.length; d++) {
    var rk = RULES_ROWS[d].key, gc = state.dist[rk] || 0;
    var actual = rolls ? gc / rolls : 0;
    dhtml += '<div class="drow">' +
      '<span class="dn">' + GRADE[rk].name + '</span>' +
      '<span class="db"><i style="width:' + (actual * 100).toFixed(1) + '%"></i></span>' +
      '<span class="dc">' + gc + ' 次</span>' +
      '<span class="dp">' + (rolls ? oddsPct(gc, rolls) : '—') + '</span>' +
      '<span class="dt">理论 ' + oddsPct(THEORY[rk]) + '</span></div>';
  }
  var dn0 = state.dist.none || 0;
  dhtml += '<div class="drow"><span class="dn">无红四</span>' +
    '<span class="db"><i style="width:' + (rolls ? (dn0 / rolls * 100).toFixed(1) : 0) + '%"></i></span>' +
    '<span class="dc">' + dn0 + ' 次</span>' +
    '<span class="dp">' + (rolls ? oddsPct(dn0, rolls) : '—') + '</span>' +
    '<span class="dt">理论 ' + oddsPct(THEORY.none) + '</span></div>';
  document.getElementById('res-dist').innerHTML = dhtml;
  openModal('modal-result');
}
