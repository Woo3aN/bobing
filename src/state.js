/* ============================================================================
   ④ 状态
   ============================================================================ */
var AVATARS = ['🐰', '🥮', '🌕', '🏮', '🍂', '🎲', '🐇', '🦊'];
var state = null;
var FAST = false;          /* 自检时跳过动画 */
var GAME_TIMER = null;     /* 全局秒表（每秒刷新一次状态栏里的用时） */
var SKIP = null;           /* 动画进行中：点一下就能跳过（下一把不用干等） */
var gameAborted = false;   /* 牌桌已被收掉（房间解散 / 手动重开）：在飞的最后一博落地时
                              不许再弹结算、不许把被丢弃的局写进战绩（finishGame 里消费） */
/* spin: 抛掷动画总时长；after: 落定后再等多久才解锁。
   从 1600+220 收到 1150+140 —— 一轮少等约 0.5 秒，一局几十轮就是十几秒。 */
var TIMING = { spin: 1000, after: 140, jitter: 0 };   /* 六颗同时抛出（轨迹由物理模拟给出，没有逐颗延迟） */

/* ============================================================================
   自动模式：不用一直手点「博一次」
   - 默认一路博到本局结束（奖项全部有主 → 结算弹层），中途可暂停 / 继续 / 停止
   - 三档速度：慢 / 中 / 快。快档把骰子动画一刀切到落定（skipAnim），
     但结果条、奖项音效、特效照常 —— 那些是玩家真正要看的东西，不能省。
     ⚠️ 不能用 doRoll(_, true) 的静默路径：它不刷结果条（只有 showResult 刷）。
   - 暂停 = 就地冻住；继续 = 接着跑；停止 = 退出自动（局面保留，仍可手动博）
   - 打开规则 / 战绩 / 概率弹层时照常继续（用户明确要的）
   ============================================================================ */
var AUTO_SPEEDS = [
  { label: '慢', gap: 1100, cut: 0 },   /* 等动画播完，再等 1.1s（spin 1000 后整把 ≈2.2s） */
  { label: '中', gap: 150,  cut: 0 },   /* 等动画播完，再等 0.15s（用户：中速加快一点点） */
  { label: '快', gap: 340,  cut: 90 }   /* 起动画后 90ms 切到落定，再等 0.34s */
];
var autoSpeedIdx = 1;        /* 速度是使用偏好，跨局保留（不算局面状态） */
var autoTimer = null, autoCutTimer = null;

function autoSpeed() { return AUTO_SPEEDS[autoSpeedIdx] || AUTO_SPEEDS[1]; }
function autoActive() { return !!(state && state.auto && state.auto.on); }
function autoRunning() { return autoActive() && !state.auto.paused; }

function autoClearTimers() {
  if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; }
  if (autoCutTimer) { clearTimeout(autoCutTimer); autoCutTimer = null; }
}
function autoStart() {
  if (!state || state.phase === 'over') return;
  state.auto.on = true; state.auto.paused = false;
  renderAutoBar();
  autoKick(60);
}
function autoPause() {
  if (!autoActive()) return;
  state.auto.paused = true;
  autoClearTimers();                 /* 暂停要连"快档那一刀"一起取消 */
  renderAutoBar();
}
function autoResume() {
  if (!autoActive()) return;
  state.auto.paused = false;
  renderAutoBar();
  autoKick(60);
}
function autoStop(silent) {
  var was = autoActive();
  autoClearTimers();
  if (state && state.auto) { state.auto.on = false; state.auto.paused = false; }
  renderAutoBar();
  if (was && !silent) toast('已退出自动模式');
}
function autoSetSpeed(i) {
  autoSpeedIdx = Math.max(0, Math.min(AUTO_SPEEDS.length - 1, i | 0));
  renderAutoBar();
  if (autoRunning()) autoKick(60);   /* 立刻按新节奏走 */
}
function autoKick(delay) {
  /* 只重置主链定时器。⚠️ 不能 autoClearTimers() —— 那会把本把刚设的
     "cut 毫秒后 skipAnim" 定时器一并取消，快档的动画就永远切不掉了
     （实测快档节奏变成 ≈1350ms ≈ 中档，用户报"三个速度没区别"的另一半）。 */
  if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; }
  if (!autoRunning()) return;
  autoTimer = setTimeout(autoTick, delay == null ? autoSpeed().gap : delay);
}
/* 本把从起手到落定要多久（自动模式的等待从"落定"起算，不是从"起手"）：
   快档在 cut 毫秒时把动画一刀切到落定，落定再留一点余量；
   慢/中不切动画，落定时长就是完整动画（spin + after）。 */
function settleFor(sp) { return sp.cut ? sp.cut + 60 : TIMING.spin + TIMING.after; }
function autoTick() {
  autoTimer = null;
  if (!autoRunning()) return;
  if (state.phase === 'over') { autoStop(true); toast('本局结束，自动模式已停'); return; }
  if (state.busy) { autoKick(70); return; }        /* 动画还没落定（慢设备兜底），下一拍再看 */
  var sp = autoSpeed();
  doRoll(null, false);
  if (sp.cut) {
    autoCutTimer = setTimeout(function () {
      autoCutTimer = null;
      if (autoRunning()) skipAnim();
    }, sp.cut);
  }
  /* ⚠️ 必须等 settleFor(sp) + sp.gap。以前写成 autoKick(sp.gap)：
     慢/中的 gap（1100/250）都小于动画时长（≈1290ms），定时器提前触发时看到
     busy 就 70ms 轮询、busy 一清立刻滚下一把 —— 慢档的 1.1s 等待从未生效，
     慢和中节奏完全一样（用户报"三个速度没有什么区别"就是这个）。 */
  autoKick(settleFor(sp) + sp.gap);
}
function renderAutoBar() {
  var b = document.getElementById('btn-auto');
  var bp = document.getElementById('btn-auto-pause');
  var bs = document.getElementById('btn-auto-stop');
  if (!b || !bp || !bs) return;
  var on = autoActive(), paused = on && state.auto.paused;
  b.style.display = on ? 'none' : '';
  bp.style.display = on ? '' : 'none';
  bs.style.display = on ? '' : 'none';
  b.disabled = !!(state && state.phase === 'over');
  bp.textContent = paused ? '▶ 继续' : '⏸ 暂停';
  bp.classList.toggle('running', on && !paused);
  var sp = document.getElementById('auto-speed');
  if (sp) {
    var chips = sp.querySelectorAll('.sp');
    for (var ci = 0; ci < chips.length; ci++) {
      chips[ci].classList.toggle('on', Number(chips[ci].getAttribute('data-sp')) === autoSpeedIdx);
    }
  }
}

function newGame(cfg) {
  cfg = cfg || {};
  gameAborted = false;               /* 新的一局：允许正常收尾 */
  /* 配额：优先用本局传来的，其次用设置页当前的，最后回落默认 */
  if (cfg.quotas) setQuota(cfg.quotas);
  var quotaSnap = Object.assign({}, cfg.roomQuotas || QUOTA);
  var pool0 = {};
  for (var qi = 0; qi < NONZY_KEYS.length; qi++) pool0[NONZY_KEYS[qi]] = quotaSnap[NONZY_KEYS[qi]];
  var players = (cfg.players || []).map(function (p, i) {
    return {
      id: i, name: p.name || ('玩家' + (i + 1)), av: p.av || AVATARS[i % AVATARS.length],
      cakes: { zhuangyuan: 0, duitang: 0, sanhong: 0, sijin: 0, erju: 0, yixiu: 0 },
      zyLast: null,             /* 该玩家最后博出的状元（规则：以此为准，可被自己降级） */
      rolls: 0, best: null
    };
  });
  state = {
    phase: 'playing',            /* playing | final | over */
    players: players,
    pool: pool0,                 /* 各等级还剩多少份（按当前配额初始化） */
    quota: quotaSnap,            /* 本局的配额快照，进度条分母用这个，设置页改动不影响在局 */
    zyHolder: null,              /* player id 或 null */
    zyGrade: null,               /* {tier,kicker,name,label} */
    zyDice: null,
    zyStealCount: 0,
    current: 0,
    round: 1,
    rollCount: 0,
    auto: { on: false, paused: false },   /* 自动模式：on = 正在跑；paused = 就地冻住 */
    poolEmpty: false,
    finalRoundNo: 0,
    finalRolls: 0,
    log: [],
    startedAt: Date.now(),
    dice: [1, 2, 3, 4, 5, 6],
    lastGrade: null,
    busy: false,
    mode: 'local',               /* local（多人轮流）| solo（单人挑战） */
    solo: { firstZyRoll: null, zyRefresh: 0, endedAt: null },
    endedAt: null,               /* 本局结束时刻（多人局也算用时） */
    dist: (function () { var d = {}, i; for (i = 0; i < GRADE_KEYS.length; i++) d[GRADE_KEYS[i]] = 0; return d; })(),
    cfg: { playerCount: players.length, names: players.map(function (p) { return p.name; }) }
  };
  state.mode = cfg.mode || (players.length === 1 ? 'solo' : 'local');
  if (cfg.fast !== undefined) FAST = !!cfg.fast;   /* 不传则保持当前模式（自检用） */
  /* 全局秒表：所有模式都要显示用时。
     只改 bar-round 那一个节点 —— 重渲整条状态栏会白白重排十几个元素。 */
  clearInterval(GAME_TIMER); GAME_TIMER = null;
  GAME_TIMER = setInterval(function () {
    if (!state) return;
    if (state.phase !== 'over') {
      var el = document.getElementById('bar-round');
      if (el) el.textContent = roundPillText();
    }
    var sm = document.getElementById('modal-stat');
    if (sm && sm.classList.contains('show')) renderStatModal();   /* 用时每秒跟着走 */
  }, 1000);
  renderAll();
  return state;
}

function totalLeft() {
  var n = 0, i;
  for (i = 0; i < NONZY_KEYS.length; i++) n += state.pool[NONZY_KEYS[i]];
  if (state.zyHolder === null) n += 1;      /* 状元还没发出去 */
  return n;
}
function awardedCount(p) {
  var t = 0, i;
  for (i = 0; i < NONZY_KEYS.length; i++) t += p.cakes[NONZY_KEYS[i]];
  return t;
}
/* 本局进度条的分母：用本局快照，不用全局 QUOTA（设置页改了不能影响在局） */
function poolQuota(k) { return (state && state.quota) ? state.quota[k] : QUOTA[k]; }
