/* ============================================================================
   ⑤ 掷骰 + 结算逻辑
   ============================================================================ */
function randomDice() {
  var d = [];
  for (var i = 0; i < 6; i++) d.push(1 + Math.floor(Math.random() * 6));
  return d;
}

/* 真实掷一次（带规则结算）。diceOrNull 为 null 则随机；silent 为 true 时跳过动画；
   auto 为 true = 替掉线座次代博（事件带 a 标记，log 里注明） */
function doRoll(diceOrNull, silent, auto) {
  if (!state) return null;
  if (state.phase === 'over') return null;
  if (state.busy && !silent) return null;
  /* 联机回合守卫：只有轮到自己才能掷。远端事件回放走 NET_APPLY 放行；
     静默路径（rollForced/代博/自检）不拦 —— 探针要能确定性驱动当前玩家。 */
  if (state.online && !silent && !NET_APPLY && state.online.seat !== state.current) return null;
  // v2 等待服务器确认后统一走回放，避免本地先结算一次。
  if (state.online && !NET_APPLY && NET.serverDice()) {
    NET.sendRoll(state.current, null, auto);
    return null;
  }
  var dice = diceOrNull || randomDice();
  /* 联机：这一把成为事实 → 广播事件（整条链路里唯一的"写"）。
     发送座次 = state.current（正常博时 == 自己的座次；代博时 == 掉线者的座次，服务端
     校验"目标座次已掉线"才放行）。重连回放（NET_APPLY=true）绝不重发。 */
  if (state.online && !NET_APPLY) NET.sendRoll(state.current, dice, auto);
  state.dice = dice.slice();
  var grade = evaluate(dice);
  if (state.dist) state.dist[grade.key] = (state.dist[grade.key] || 0) + 1;   /* 本局等级分布 */
  var res = applyRoll(state.current, dice, grade);
  if (silent) { afterRoll(silent); return res; }
  state.busy = true;
  updateRollButton();
  var settled = false;
  var finish = function () {
    if (settled) return;              /* 跳过后再走一次收尾也不许放两次特效 */
    settled = true;
    SKIP = null;
    state.busy = false;
    playSoundFor(res);                 /* 落定之后才响奖项音，不再抢在骰子前面 */
    showResult(grade, res);
    playFx(grade, res);
    afterRoll(false);
    updateRollButton();
  };
  /* 点一下跳过：手快的人不用干等 1.3 秒 */
  SKIP = function () { snapDice(dice); finish(); };
  spinDice(dice, finish);
  return res;
}

/* 落定后才播的奖项音效（'fanfare' 状元级 / 'award' 得饼 / 'empty' 空手）
   REPLAY_QUIET：重连整局重建时置 true —— 静默回放（不响铃、不刷日志），只呈现最终状态 */
var REPLAY_QUIET = false;
function playSoundFor(res) {
  if (REPLAY_QUIET) return;
  if (!res || !res.sound) return;
  if (res.sound === 'fanfare') Sfx.fanfare();
  else if (res.sound === 'award') Sfx.award(res.tier);
  else if (res.sound === 'empty') Sfx.empty();
}

/* 结算一次掷骰结果 */
function applyRoll(pIdx, dice, grade) {
  var p = state.players[pIdx];
  p.rolls++;
  if (!p.best || compareGrade(grade, p.best) > 0) p.best = { tier: grade.tier, kicker: grade.kicker, name: grade.name };

  var entry = {
    pIdx: pIdx, name: p.name, av: p.av, dice: dice.slice(),
    grade: grade.name, label: grade.label, tier: grade.tier,
    action: '', msg: '', cls: 'g-miss'
  };

  if (grade.zy) {
    /* 规则（2026-09-16 用户定）：以每个人【最后博出】的状元为准 ——
       自己再博出更小的也算，状元降级；此时别人早前博的更大，状元就归别人。
       多人之间比较的就是各自最后博出的那个。每次有人博出状元，
       就从所有人的「最后状元」里重算归属（严格大于才换人，平局保留原主）。 */
    var prevHolder = state.zyHolder === null ? null : state.players[state.zyHolder];
    var prevLabel = state.zyGrade ? state.zyGrade.label : null;
    var prevShort = state.zyGrade ? state.zyGrade.short : null;
    var wasHolder = prevHolder !== null && prevHolder.id === p.id;   /* ⚠️ prevHolder 是对象，别拿它直接比 p.id */
    var selfUp = wasHolder && state.zyGrade ? compareGrade(grade, state.zyGrade) : 0;
    p.zyLast = { tier: grade.tier, kicker: grade.kicker, name: grade.name, label: grade.label, short: grade.short,
      dice: dice.slice(), seq: state.rollCount + 1 };   /* 平手裁决用：同级平手时先博者保留 */
    var bestP = null, bestG = null;
    for (var zi = 0; zi < state.players.length; zi++) {
      var pl = state.players[zi];
      if (!pl.zyLast) continue;
      var cg = compareGrade(pl.zyLast, bestG);
      if (!bestG || cg > 0 ||
          (cg === 0 && pl.zyLast.seq < bestG.seq)) { bestG = pl.zyLast; bestP = pl; }
    }
    var isHolder = !!bestP && bestP.id === p.id;
    state.zyHolder = bestP ? bestP.id : null;
    state.zyGrade = bestG ? { tier: bestG.tier, kicker: bestG.kicker, name: bestG.name, label: bestG.label, short: bestG.short } : null;
    state.zyDice = bestP ? bestP.zyLast.dice : null;
    for (zi = 0; zi < state.players.length; zi++)
      state.players[zi].cakes.zhuangyuan = (bestP && state.players[zi].id === bestP.id) ? 1 : 0;
    entry.cls = 'g-zy'; entry.sound = 'fanfare';
    if (prevHolder === null) {
      entry.action = '得状元';
      /* 第二行的「状元名称」用简称（short）：五子 →「五子带三」、四点红 →「状元带四」、
         插金花 →「状元插金花」（用户 2026-09-21 定；第一行仍保留 grade.label 的骰面描述） */
      entry.msg = '博得状元！' + (grade.short || grade.label);
      if (state.mode === 'solo') state.solo.firstZyRoll = state.rollCount + 1;   /* 第几把博出状元 */
    } else if (isHolder && wasHolder) {
      entry.action = '稳状元';
      entry.msg = selfUp > 0
        ? '又博出' + grade.name + '，把自己的状元成绩刷新为「' + grade.label + '」'
        : '又博出' + grade.name + '（' + grade.label + '），比上次的小，状元降级 —— 仍是全场最大，保住了';
      if (selfUp > 0 && state.mode === 'solo') state.solo.zyRefresh++;         /* 自己刷新状元成绩的次数 */
    } else if (isHolder) {
      state.zyStealCount++;
      entry.action = '夺状元';
      entry.msg = '以「' + grade.short + '」夺走了 ' + prevHolder.name + ' 的「' + (prevShort || '状元') + '」！';
    } else if (wasHolder) {
      /* 自己降级 → 状元被前面的人拿走。这也是一次「易主」，
         要计进同一个计数里（用户 2026-09-21 反馈：结算面板的易主次数漏掉了这种情况）。 */
      state.zyStealCount++;
      entry.action = '失状元';
      entry.msg = '又博出' + grade.name + '（' + grade.label + '），自己的状元降级 —— ' +
        bestP.name + ' 早前博出的「' + (bestG.short || bestG.label) + '」' +
        (compareGrade({ tier: grade.tier, kicker: grade.kicker }, { tier: bestG.tier, kicker: bestG.kicker }) === 0
          ? '同级，先博者保留' : '更大') +
        '，状元归 ' + bestP.name;
    } else {
      entry.action = '夺状元失败';
      /* 双方都写「状元名称」简称（用户 2026-09-21 定）：
         例：「五子带三」小于 甲 的「状元带四」，状元保住了 */
      entry.msg = '「' + (grade.short || grade.label) + '」小于 ' + bestP.name +
        ' 的「' + (bestG.short || bestG.label) + '」，状元保住了';
    }
  } else if (grade.cake) {
    if (state.pool[grade.cake] > 0) {
      state.pool[grade.cake]--;
      p.cakes[grade.cake]++;
      entry.action = '得奖'; entry.cls = 'g-hit';
      entry.msg = '博得 ' + CAKE[grade.cake].name;
      entry.sound = 'award';
    } else {
      entry.action = '空手'; entry.cls = 'g-miss';
      entry.msg = CAKE[grade.cake].name + ' 已经博完，本轮空手';
      entry.sound = 'empty';
    }
  } else {
    entry.action = '无'; entry.cls = 'g-miss';
    entry.msg = '一粒红四都没有，下轮再来';
  }
  state.log.unshift(entry);
  return entry;
}

/* 掷完后推进流程：换人 / 收官轮 / 结束 */
  /* 掉线跳过：轮到的玩家掉线时，其余人可跳过他那把。
     必须走 afterRoll 同一套推进逻辑（rollCount++/回合/收官轮判定），
     否则各端的回合数就对不上了。服务端只允许跳过**已掉线**的座次。
     2026-09-18 起：跳过必须在【代博满 5 把】之后才允许（代博期间局在正常走，
     跳过反而把人家的把次跳没了）—— 由服务端按事件里的代博标记（a）统一校验。 */
  function doSkip(silent) {
    if (!state || state.phase === 'over') return;
    var p = state.players[state.current];
    /* 已彻底断线（代为托管满 2 分钟，重连已被拒）的人再跳过时**完全静默**：
       他已经被移出本局，之后每轮默认跳过即可，不用反复刷提示（用户 2026-09-19 定）。 */
    var rr = (typeof NET !== 'undefined' && NET.lastRoomSnap) ? NET.lastRoomSnap() : null;
    var a = rr && rr.auto && rr.auto[state.current];
    var t0 = (typeof NET !== 'undefined' && NET.goneAtOf) ? NET.goneAtOf(state.current) : (a && a.at);
    var gone = !!(t0 && (Date.now() - t0 >= OFFLINE_MS));
    if (!gone) {
      pushSystemLog('⏭️ ' + p.name + ' 掉线，本把跳过');
      if (!silent) toast(p.name + ' 掉线，跳过这一把');
    }
    afterRoll(true);
  }

  /* ---------- 代博 / 自动跳过（用户 2026-09-19 定稿，全自动）----------
     · 直接掉线（socket 断）：等 **5 秒**开始代博；
     · 15 秒没操作（socket 可能假死）：同样判定为断线开始代博 —— 两条路殊途同归；
     · 代博 = 真实掷骰（发 a 标记事件，**每次间隔 0.4 秒**，看起来自然），最多 5 把；
     · 满 5 把 → 之后每轮到**自动跳过**（不用任何人按键）；
     · 从首次代博起 2 分钟内回来 → 恢复正常接着博；超过 → 彻底断线（重连/认领被拒）。
     · **每个在线端**都计时、都可以发起（房主掉线自动化照常运转）：
       发起端只发事件**不本地结算**，等事件广播回来经 applyRemoteEvents 统一回放 ——
       多端同时触发也只有一条被服务端接受，所有人从同一份序列回放，零失步。
     · 服务端对 roll/skip 都有「同座次连续事件」幂等，重复发送无害。
     · ?idlems=毫秒 可覆盖 15 秒（自测用）。 */
  var idleTimer = null, idleSeat = -1;
  var IDLE_MS = 15000, AUTO_ROLL_MAX = 5, OFFLINE_MS = 120000;
  var DISC_DELAY = 5000, AUTO_GAP = 400, AUTO_SKIP_MS = 200;
  /* 直接掉线等 5 秒 / 代博间隔 0.4 秒 / 满 5 把后自动跳过几乎不等待（用户 2026-09-19 定） */
  (function () {
    var m = location.search.match(/[?&]idlems=(\d+)/);
    if (m) IDLE_MS = parseInt(m[1], 10);
    var m2 = location.search.match(/[?&]offlinems=(\d+)/);
    if (m2) OFFLINE_MS = parseInt(m2[1], 10);   /* 彻底断线判定（自测用：与 mock 的 OFFLINE_MS 对齐） */
    /* 自测钩子：临时改「彻底断线」时限。⚠️ 必须与本作用域的 OFFLINE_MS 同层，
       挂到 window.__game 上够不着这个变量（它在游戏主逻辑 IIFE 内）——踩过。 */
    window.__setOfflineMs = function (ms) { OFFLINE_MS = parseInt(ms, 10); return OFFLINE_MS; };
  })();
  function disarmIdle() { if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; } }
  /* 是否"已判定断线"：socket 已断（off），或已进入代博流程且本人未取消托管 */
  function needAuto(s) {
    if (typeof NET !== 'undefined' && NET.cancelled && NET.cancelled(s)) return false;
    return (state.online.off && state.online.off[s] === true) ||
           (typeof NET !== 'undefined' && NET.autoCount && NET.autoCount(s) > 0);
  }
  /* 全场都进入「自动跳过」阶段了吗（每个座次都已被代博满 5 把，或已彻底断线被移出）？
     是 → 比赛没有观众了：停止自动跳过循环，静默等 2 分钟由服务端解散房间。
     ⚠️ 别用"都进入托管"当停止条件（用户 2026-09-19 明确）：最后进入托管的那位
     仍要正常代博 5 把，等他也满了 5 把（进入跳过阶段）才停。 */
  function allSkipping() {
    if (typeof NET === 'undefined' || !NET.autoCount) return false;
    if (!state.players.length) return false;
    for (var i = 0; i < state.players.length; i++) {
      var cnt = NET.autoCount(i);
      var t0 = NET.goneAtOf ? NET.goneAtOf(i) : 0;
      var gone = t0 > 0 && (Date.now() - t0 >= OFFLINE_MS);   /* 已彻底断线（被移出）也算 */
      if (!(cnt >= AUTO_ROLL_MAX || gone)) return false;
    }
    return true;
  }
  function armIdle() {
    disarmIdle();
    if (!state || !state.online || state.phase === 'over') return;
    /* 已被移出（超 2 分钟，正在观战）：本端不再发任何事件——服务端也会丢弃，
       省流量也省额度（用户 2026-09-19 加了观战模式）。 */
    if (NET.goneAtOf && state.online.seat >= 0) {
      var g0 = NET.goneAtOf(state.online.seat);
      if (g0 && Date.now() - g0 >= OFFLINE_MS) return;
    }
    idleSeat = state.current;
    if (state.busy) return;                        /* busy：等落定（afterRoll）再计时 */
    if (allSkipping()) return;                     /* 全员跳过阶段：静默等待解散（见 allSkipping） */
    var na = needAuto(idleSeat);
    var cnt = na && NET.autoCount ? NET.autoCount(idleSeat) : 0;
    var delay;
    if (!na) delay = IDLE_MS;                            /* 在线：等 15 秒判定 */
    else if (cnt >= AUTO_ROLL_MAX) delay = AUTO_SKIP_MS;  /* 满 5 把：自动跳过几乎不等待（用户 2026-09-19：
                                                             跳过应和代博一样快甚至更快） */
    else if (cnt > 0) delay = AUTO_GAP;                   /* 代博中：每把间隔 0.4 秒 */
    else delay = DISC_DELAY;                              /* 刚掉线（还没开始代博）：等 5 秒 */
    idleTimer = setTimeout(idleFire, delay);
  }
  function idleFire() {
    idleTimer = null;
    if (!state || !state.online || state.phase === 'over') return;
    if (allSkipping()) return;                     /* 全员跳过阶段：停手（等解散） */
    if (state.busy || state.current !== idleSeat) return;
    /* 本人已取消托管：不处置，但要**持续重调度**——宽限（15 秒）一过若仍没动，重新进入托管
       （取消后没有事件推进、无人再调 armIdle，不重调度的话发呆的人永远不会再被代博）。 */
    var cAtNow = NET.cancelled(idleSeat);
    if (cAtNow && Date.now() - cAtNow < IDLE_MS + 500) {
      idleTimer = setTimeout(idleFire, Math.max(cAtNow + IDLE_MS - Date.now(), 200) + 100);
      return;
    }
    if (state.online.skipSeat === idleSeat && state.online.skipAt &&
        Date.now() - state.online.skipAt < 4000) return;                  /* 已在跳过占位中 */
    var cnt = NET.autoCount(idleSeat);
    var gone0 = typeof NET !== 'undefined' && NET.goneAtOf ? NET.goneAtOf(idleSeat) : 0;
    var expired = gone0 > 0 && Date.now() - gone0 >= OFFLINE_MS;   /* 从"他最后活动"起算 2 分钟 */
    if (expired || cnt >= AUTO_ROLL_MAX) {
      /* 彻底断线（2 分钟）或满 5 把：自动跳过（发事件 + 占位，等广播推进） */
      state.online.skipSeat = idleSeat; state.online.skipAt = Date.now();
      NET.sendSkip(idleSeat);
      updateRollButton();
    } else {
      /* 代博：只发事件（a 标记），不本地结算 —— 广播回来后所有端（含发起端）统一回放。
         首次代博时刻由服务端记 autoAt，2 分钟倒计时从这里起算 */
      NET.sendRoll(idleSeat, NET.serverDice() ? null : randomDice(), true);
    }
    armIdle();
  }

function afterRoll(silent) {
  var n = state.players.length;
  state.rollCount++;
  var nonLeft = state.pool.duitang + state.pool.sanhong + state.pool.sijin + state.pool.erju + state.pool.yixiu;
  if (nonLeft === 0 && !state.poolEmpty) {
    state.poolEmpty = true;
    /* 规则（用户定）：只剩状元没出时【不算收官轮】，正常继续博；
       全部奖项都有主（含状元）的那一把博完，立刻从下家起算收官轮（见下面 afterRoll 的推进）。 */
    if (state.zyHolder === null)
      pushSystemLog('🀄 非状元奖项已全部发完 —— 只差状元了，继续博，博出即收官！');
  }

  var wrapped = (state.current === n - 1);

  if (state.phase === 'playing') {
    state.current = (state.current + 1) % n;
    if (wrapped) state.round++;          /* 该轮确实完整走完才记一轮 */
    /* 收官轮：从**博出最后一个奖项那个人的下一位**开始，每人再各博一次（用户 2026-09-17 定）。
       ⚠️ 不能等"这一轮转完"再开：那样先博的人（含刚得奖的那位）会白多博一把，
       而且收官轮会从第 0 座起算，跟"下家起算"对不上 —— 两种口径的差别就在这里。 */
    if (state.poolEmpty && state.zyHolder !== null) enterFinalRound();
  } else if (state.phase === 'final') {
    state.finalRolls++;
    state.current = (state.current + 1) % n;
    if (state.finalRolls >= n) {
      if (state.zyHolder !== null) { finishGame(); }
      else {
        state.finalRoundNo++;
        state.finalRolls = 0;
        nextFinalRound();
      }
    }
  }
  renderAll();
  armIdle();     /* 轮次推进完 → 给当前座次重新起 45 秒代博/自动跳过计时（联机才有，单机直接返回） */
}

function enterFinalRound() {
  state.phase = 'final';
  state.finalRoundNo = 1;
  state.finalRolls = 0;
  /* current 此刻正好是"最后一位得奖者的下家"（afterRoll 已推进过）→ 从这里转一整圈
     （n 把）算收官轮，转回得奖者本人时结束 */
  pushSystemLog('🀄 所有奖项都有主 —— 从下一位开始<strong>收官轮（最后一轮）</strong>，每人再各博一次！');
  toast('收官轮开始！最后一博');
}

function nextFinalRound() {
  pushSystemLog('状元虚位，再来一轮收官轮（第 ' + (state.finalRoundNo + 1) + ' 轮）');
  toast('状元还没有主，再来一轮');
}

function pushSystemLog(html) {
  if (REPLAY_QUIET) return;    /* 整局重建回放：不逐把刷日志，结束后只给一条汇总 */
  state.log.unshift({ sys: true, html: html });
}

function finishGame() {
  state.phase = 'over';
  if (gameAborted) {
    /* 牌桌已经被收掉（房间解散 / 手动重开），这把只是延迟落定的残局：
       不能把结算弹层盖到设置页上，也不能把被丢弃的局写进战绩（实测过的场景） */
    gameAborted = false;
    renderAll();
    return;
  }
  var now = Date.now();
  state.endedAt = now;                 /* 多人局也要算用时 */
  state.solo.endedAt = now;
  var zy = state.zyHolder === null ? null : state.players[state.zyHolder];
  /* 终局日志必须留下：静默回放（REPLAY_QUIET）恰好打到本局结束也不能吞掉这一条 */
  var _rq = REPLAY_QUIET; REPLAY_QUIET = false;
  pushSystemLog('🏁 全部奖项各有其主，本局结束。' + (zy ? '状元是 <strong>' + escapeHtml(zy.name) + '</strong>！' : '状元无人博得。'));
  REPLAY_QUIET = _rq;
  saveGameRecord();
  autoStop(true);                          /* 本局结束 → 自动模式自己收工 */
  renderAll();
  showResultModal();
}
