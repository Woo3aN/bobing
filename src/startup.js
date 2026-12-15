/* ============================================================================
   ⑪ 启动
   ============================================================================ */
/* booted：撤掉防闪那段 CSS。DOM 就绪时同步加，末帧主样式会立刻覆盖它。
   全局错误捕获那段必须先跑过（它在文件最前面），所以这里加类是安全的。 */
document.documentElement.className += (document.documentElement.className ? ' ' : '') + 'booted';

renderSetup();
renderRulesTable();
renderQuotaMeta();
bindEvents();

/* ============================================================================
   ⑫ 对外 API（自检探针用）
   ============================================================================ */
window.__game = {
  GRADE: GRADE, CAKE: CAKE, PIP: PIP, RULES_ROWS: RULES_ROWS,
  evaluate: evaluate,
  compareGrade: compareGrade,
  randomDice: randomDice,
  state: function () { return state; },
  newGame: newGame,
  rollForced: function (dice) { return doRoll(dice, true); },
  rollRandom: function () { return doRoll(null, true); },
  setFast: function (v) { FAST = !!v; },
  QUOTA: function () { return QUOTA; },
  QUOTA_DEFAULT: QUOTA_DEFAULT,
  THEORY: THEORY,
  THEORY_TOTAL: THEORY_TOTAL,
  setQuota: setQuota,
  quotaOf: quotaOf,
  totalAll: totalAll,
  totalNonZy: totalNonZy,
  GRADE_KEYS: GRADE_KEYS,
  NONZY_KEYS: NONZY_KEYS,
  skipAnim: skipAnim,
  snapDice: snapDice,
  fmtDur: fmtDur,
  oddsPct: oddsPct,
  renderStatModal: renderStatModal,
  renderRulesOdds: renderRulesOdds,
  buildDice: buildDice,
  diceArea: diceArea,   /* 测试钩子：骰子活动区（落区本地坐标，与 dicePositions 同一坐标系） */
  /* 测试钩子：每颗骰子在落区本地坐标里的位置（px，落区中心为原点）。
     给「落点有没有落在碗底椭圆里」这类几何断言用。 */
  dicePositions: function () {
    return diceEls.map(function (d) { return { x: d.x, y: d.y, rot: d.rot }; });
  },
  needsRelayout: needsRelayout,
  settle: settle,
  spinPlan: spinPlan,
  norm360: norm360,
  sfx: Sfx,
  DIE_MIN: DIE_MIN, DIE_MAX: DIE_MAX,
  diceEls: function () { return diceEls; },
  enterView: function () {
    document.getElementById('view-setup').style.display = 'none';
    document.getElementById('view-table').style.display = '';
    if (!diceEls.length) buildDice();
  },
  render: function () { renderAll(); },
  doRoll: doRoll,
  skipAnim: skipAnim,
  net: {
    create: function (name) { var out; NET.create(name, function (e, r) { out = e || (r && r.code); }); return out; },
    join: function (code, name) { var out; NET.join(code, name, function (e) { out = e || null; }); return out; },
    start: function (fast) { var out; NET._fast(!!fast); NET.start(function (e) { out = e; }); return out; },
    leave: function () { NET.leave(); },
    canRoll: function () { return NET.canRoll(); },
    state: function () { return (state && state.online) ? { seat: state.online.seat, code: state.online.code, kind: state.online.kind } : null; },
    _adoptPeer: function (code, idx) { NET._adoptPeer(code, idx); },   /* 自检：模拟老成员重连 */
    _fast: function (v) { NET._fast(v); },                             /* 自检：跳过动画 */
    tick: function () { NET._tick(); },
    _raw: function () { return NET; }
    /* 注：「彻底断线」时限的自测钩子见顶层 `window.__setOfflineMs`
       （挂在 __game 上够不着游戏主逻辑 IIFE 内的 OFFLINE_MS —— 踩过） */
  }
};
