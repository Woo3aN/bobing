/* ============================================================================
   ⑩ 事件绑定
   ============================================================================ */
/* ---- 设置项持久化（只存奖项数量，其他每次开桌重来） ---- */
var CKEY = 'bobing.cfg.v1';
function loadCfg() {
  try { var s = localStorage.getItem(CKEY); return s ? JSON.parse(s) : null; } catch (e) { return null; }
}
function saveCfg() {
  try { localStorage.setItem(CKEY, JSON.stringify({ quotas: setupCfg.quotas })); } catch (e) { }
}

var setupCfg = { count: 4, names: ['玩家1', '玩家2', '玩家3', '玩家4'] };
/* 起手把上次存的数量读进全局 QUOTA —— 规则页在开局前就渲染，必须这时就位 */
setQuota((loadCfg() || {}).quotas || null);
setupCfg.quotas = Object.assign({}, QUOTA);

/* 数量面板：5 个非状元等级（状元固定 1 份，不列） */
function renderQuotaSet() {
  var box = document.getElementById('quota-set');
  if (!box) return;
  var html = '';
  for (var i = 0; i < NONZY_KEYS.length; i++) {
    var k = NONZY_KEYS[i];
    html += '<label class="qrow"><span class="qn">' + CAKE[k].name + '</span>' +
      '<input type="number" min="0" max="99" step="1" inputmode="numeric" value="' + QUOTA[k] +
      '" data-quota="' + k + '" aria-label="' + CAKE[k].name + '数量"></label>';
  }
  box.innerHTML = html;
  renderQuotaMeta();
}
/* 所有跟数量有关的文案都从这里统一刷新，避免各处写死 */
function renderQuotaMeta() {
  var tot = document.getElementById('quota-total');
  if (tot) tot.textContent = '（共 ' + totalAll() + ' 份）';
  var rt = document.getElementById('rules-quota-total');
  if (rt) rt.textContent = totalAll();
  var rl = document.getElementById('rules-quota-list');
  if (rl) rl.textContent = quotaSummary();
  var rn = document.getElementById('rules-nonzy');
  if (rn) rn.textContent = totalNonZy();
}

function renderSetup() {
  var box = document.getElementById('setup-players');
  var html = '';
  for (var i = 0; i < setupCfg.count; i++) {
    var nm = setupCfg.names[i] || ('玩家' + (i + 1));
    html += '<div class="prow-setup" data-i="' + i + '">' +
      '<button class="av" type="button" aria-label="更换玩家' + (i + 1) + '头像" data-av="' + i + '" title="换头像">' + ((setupCfg.avatars && setupCfg.avatars[i]) || AVATARS[i % AVATARS.length]) + '</button>' +
      '<input type="text" aria-label="玩家' + (i + 1) + '昵称" maxlength="8" value="' + escapeHtml(nm) + '" data-name="' + i + '" placeholder="玩家' + (i + 1) + '">' +
      (setupCfg.count > 1 ? '<button class="del" aria-label="移除玩家' + (i + 1) + '" data-del="' + i + '">×</button>' : '') +
      '</div>';
  }
  box.innerHTML = html;
  var chips = document.querySelectorAll('#count-set .chip');
  for (var c = 0; c < chips.length; c++) {
    chips[c].setAttribute('aria-pressed', String(Number(chips[c].dataset.n) === setupCfg.count));
    chips[c].className = 'chip' + (Number(chips[c].getAttribute('data-n')) === setupCfg.count ? ' on' : '');
  }
  document.getElementById('btn-start').textContent = setupCfg.count === 1 ? '单人挑战' : setupCfg.count + ' 人开桌';
  renderQuotaSet();
}

/* 音效按钮文案：已开但还没解锁时明确提示"点一下开"，别让人以为坏了 */
function refreshSoundBtn() {
  var b = document.getElementById('btn-sound');
  if (!b) return;
  var st = Sfx.status();
  var on = st !== 'off';
  b.className = 'tbtn' + (on ? ' on' : '');
  /* 只保留「开 / 关」两种文案（用户 2026-09-21 定）：
     原先还有第三种「音效 点击开启」（音频上下文尚未解锁时提示点一下），
     但那串字太长，窄屏上会把工具栏里的 GitHub 图标挤到下一行；而且语义上让人以为"还没开"。
     解锁动作本来就在点击处理里（点一下即解锁），文案不必额外提示。
     ⚠️ 文案写在子元素 #sound-label 里（不能直接赋 textContent —— 那会把按钮里的喇叭图标一起清掉）；
     button.textContent 仍会聚合到这段文字，所以既有探针断言不受影响。 */
  var lbl = document.getElementById('sound-label');
  if (lbl) lbl.textContent = on ? '音效 开' : '音效 关';
  else b.textContent = on ? '音效 开' : '音效 关';
}
function bindEvents() {
  /* 奖项数量：输入即时生效 —— 落到全局 QUOTA、存盘、刷新所有相关文案与规则页 */
  document.getElementById('quota-set').addEventListener('input', function (e) {
    var inp = e.target.closest('[data-quota]');
    if (!inp) return;
    var k = inp.getAttribute('data-quota');
    var v = inp.value === '' ? 0 : Number(inp.value);
    if (!isFinite(v) || v < 0) v = 0;
    if (v > 99) { v = 99; inp.value = '99'; }
    QUOTA[k] = Math.floor(v);
    setupCfg.quotas = Object.assign({}, QUOTA);
    saveCfg();
    renderQuotaMeta();
    renderRulesTable();                 /* 规则页的份数跟着变 */
  });
  /* 失焦时把空/非法值回填成实际生效的数字，别留个空框让人误会 */
  document.getElementById('quota-set').addEventListener('change', function (e) {
    var inp = e.target.closest('[data-quota]');
    if (!inp) return;
    inp.value = String(QUOTA[inp.getAttribute('data-quota')]);
  });
  document.getElementById('count-set').addEventListener('click', function (e) {
    var b = e.target.closest('[data-n]'); if (!b) return;
    setupCfg.count = Number(b.getAttribute('data-n'));
    while (setupCfg.names.length < setupCfg.count) setupCfg.names.push('玩家' + (setupCfg.names.length + 1));
    /* 单人挑战默认署名"我"（用户改过就不动） */
    if (setupCfg.count === 1 && (!setupCfg.names[0] || /^玩家\d+$/.test(setupCfg.names[0]))) setupCfg.names[0] = '我';
    renderSetup();
  });
  document.getElementById('setup-players').addEventListener('click', function (e) {
    var av = e.target.closest('[data-av]');
    if (av) {
      var i = Number(av.getAttribute('data-av'));
      var cur = AVATARS.indexOf(av.textContent.trim());
      av.textContent = AVATARS[(cur + 1) % AVATARS.length];
      setupCfg.avatars = setupCfg.avatars || [];
      setupCfg.avatars[i] = av.textContent.trim();
      return;
    }
    var del = e.target.closest('[data-del]');
    if (del) {
      var j = Number(del.getAttribute('data-del'));
      setupCfg.names.splice(j, 1);
      if (setupCfg.avatars) setupCfg.avatars.splice(j, 1);
      setupCfg.count = Math.max(1, setupCfg.count - 1);
      renderSetup();
    }
  });
  document.getElementById('setup-players').addEventListener('input', function (e) {
    var inp = e.target.closest('[data-name]'); if (!inp) return;
    setupCfg.names[Number(inp.getAttribute('data-name'))] = inp.value;
  });

  document.getElementById('btn-start').addEventListener('click', function () {
    Sfx.wake();
    /* 还在联机房间里（比如大厅等人等不住了）→ 先退房再开单机，
       否则房主一开局就会被拽回牌桌，把正在进行的单机局顶掉 */
    if (typeof NET !== 'undefined' && NET.code()) NET.leave();
    var ps = [];
    for (var i = 0; i < setupCfg.count; i++) {
      ps.push({
        name: (setupCfg.names[i] || ('玩家' + (i + 1))).trim() || ('玩家' + (i + 1)),
        av: (setupCfg.avatars && setupCfg.avatars[i]) || AVATARS[i % AVATARS.length]
      });
    }
    document.getElementById('view-setup').style.display = 'none';
    document.getElementById('view-table').style.display = '';
    window.scrollTo(0, 0);
    newGame({ players: ps });
    buildDice();
    settle(state.dice, true);
    renderAll();
  });

  /* 掷骰按钮的唯一动作入口：点击与空格/回车共用 ——
     两处各写一份必然跑偏（实测：结束态按钮已经是「看结算」，空格却还是什么都不做）。 */
  function primaryAction() {
    Sfx.wake();
    if (!state) return;
    /* 本局已结束 → 这个按钮是「看结算」入口（回去才能点「再来一局」） */
    if (state.phase === 'over') { showResultModal(); return; }
    /* ⚠️ 最高优先级：**自己被托管** → 点按钮 = 取消托管（与当前轮到谁无关！
       代博一发生轮次就推进到下家，用 current===我 判断会让取消入口消失 —— 2026-09-19 实测）。
       取消后：若正轮到我 → 顺手替我博这一把；若轮次已在别人 → 只取消，等下次轮到我正常博。 */
    if (state.online && state.online.link === 'ok' && NET.autoCount && NET.autoCount(state.online.seat) > 0) {
      var mySeat0 = state.online.seat;
      /* 已彻底断线（托管满 2 分钟，从"我最后活动"起算）→ 不能取消：已被真正移出本局 */
      if (NET.goneAtOf && NET.goneAtOf(mySeat0) && Date.now() - NET.goneAtOf(mySeat0) >= OFFLINE_MS) {
        toast('你已掉线太久，本局已被移出（本局结束后可参与下一局）');
        return;
      }
      NET.sendCancel(mySeat0);
      toast('已取消托管 · 轮到你时正常博！');
      updateRollButton();          /* 立即变回正常按钮（本地 auto 已乐观删除） */
      /* ⚠️ 取消**不产生事件**，所以没人会去重排自动循环的计时器 —— 不在这里补一次，
         取消后如果当前轮次还是别人被托管的状态，就再也没人推进了（卡在「XX · 代博中」，
         2026-09-19 用户实测："全部挂机后一个人回来点取消，卡住"）。 */
      armIdle();
      setTimeout(function () {
        if (!state || !state.online || state.phase === 'over') return;
        if (state.current !== mySeat0) { updateRollButton(); return; }   /* 轮次不在我这 → 只取消 */
        if (typeof NET.lastRoomSnap === 'function') {
          var rr = NET.lastRoomSnap();
          if (rr && rr.events && state.rollCount !== rr.events.length) { updateRollButton(); return; }
        }
        if (state.busy) skipAnim();
        doRoll(null, false);
      }, 250);
      return;
    }
    if (state.busy) { skipAnim(); return; }   /* 动画中再点 = 跳过 */
    /* 掉线/挂机的全自动处置：其他人看到状态展示（点 = 兜底发 skip，服务端校验后接受）；
       被托管的玩家本人点按钮 = 取消托管（服务端删掉该座次的代博状态并广播，
       之后轮到他正常自己博；再 15 秒没动会重新进入托管）。 */
    if (state.online &&
        ((state.online.off && state.online.off[state.current]) ||
         (NET.autoCount && NET.autoCount(state.current) > 0))) {
      var sNow = state.current;
      /* 对方（在线、轮到他但掉线/挂机）点按钮 = 兜底请求跳过这一把。
         ⚠️ 自己被托管的情况已在最前面 return（与 current 无关）。 */
      if (state.online.skipSeat === sNow && state.online.skipAt && (Date.now() - state.online.skipAt < 4000)) return;
      state.online.skipSeat = sNow; state.online.skipAt = Date.now();
      NET.sendSkip(sNow);
      toast('已请求跳过这一把…');
      updateRollButton();
      return;
    }
    doRoll(null, false);
  }
  document.getElementById('btn-roll').addEventListener('click', primaryAction);
  /* 自动模式：一个开始键 + 暂停/继续 + 停止 + 三档速度 */
  document.getElementById('btn-auto').addEventListener('click', function () {
    if (state && state.online) { toast('联机模式不能挂机，得自己来'); return; }
    Sfx.wake(); autoStart();
  });
  document.getElementById('btn-auto-pause').addEventListener('click', function () {
    if (state && state.auto && state.auto.paused) autoResume(); else autoPause();
  });
  document.getElementById('btn-auto-stop').addEventListener('click', function () { autoStop(false); });
  (function () {
    var sp = document.getElementById('auto-speed');
    if (!sp) return;
    sp.addEventListener('click', function (e) {
      var b = e.target.closest('.sp');
      if (b) { Sfx.wake(); autoSetSpeed(Number(b.getAttribute('data-sp'))); }
    });
  })();
  /* 点碗也能跳过 —— 手机上碗比按钮大，更好点 */
  var bw = document.getElementById('bowl-wrap');
  if (bw) bw.addEventListener('click', function () { if (state && state.busy) skipAnim(); });
  document.addEventListener('keydown', function (e) {
    if (e.code === 'Escape' && state && state.busy) skipAnim();
  });
  document.addEventListener('keydown', function (e) {
    if ((e.code === 'Space' || e.code === 'Enter') && document.getElementById('view-table').style.display !== 'none') {
      var m = document.querySelector('.modal.show');
      if (m) return;
      /* ⚠️ 焦点在按钮上时让浏览器自己处理：keydown 先掷一次（置 busy），
         按钮的原生 click 会跟着再进一次 → 进 busy 分支把动画秒跳掉（实测过）。
         这里有 BUTTON 就 return，原生 click 只会触发一次 primaryAction。 */
      var ae = document.activeElement;
      if (ae && ae.tagName === 'BUTTON') return;
      e.preventDefault(); primaryAction();      /* 与按钮完全同一套行为 */
    }
  });
  document.getElementById('btn-restart').addEventListener('click', function () {
    gameAborted = true;    /* 本局作废：在飞的最后一博落地时别再弹结算/记战绩 */
    if (typeof NET !== 'undefined' && NET.code()) {
      /* ⚠️ 判据是"在房间里"，不是"在牌桌上"：房主点完「再来一局」后大家回到大厅，
         此时 state.online 已清空，但人还在房间里 —— 旧写法会让人以为退出了、其实还挂着，
         房主一开局又被拽回牌桌。 */
      var midGame = !!(state && state.online && state.phase !== 'over');
      if (midGame && !window.confirm('退出会解散本局（其他人会收到提示），确定退出？')) return;
      NET.leave();              /* 中途退 = 解散本局；已打完/大厅里 = 只把自己摘出名单 */
    }
    autoStop(true);                      /* 回设置页 = 这一局不博了，自动也停掉 */
    document.getElementById('view-table').style.display = 'none';
    document.getElementById('view-setup').style.display = '';
    renderSetup();
  });
  document.getElementById('btn-rules').addEventListener('click', function () { renderRulesOdds(); openModal('modal-rules'); });
  document.getElementById('btn-stat').addEventListener('click', function () { renderStatModal(); openModal('modal-stat'); });
  document.getElementById('btn-hist').addEventListener('click', function () { renderHistModal(); openModal('modal-hist'); });
  document.getElementById('btn-clear-hist').addEventListener('click', function () { saveHistory([]); renderHistModal(); toast('历史战绩已清空'); });
  document.getElementById('btn-again').addEventListener('click', function () {
    if (state && state.online) {
      /* 联机局「再来一局」= 房主清空房间回大厅，**原班人马接着开下一局**
         （不用重建房间、不用重新发房间号 —— 一家人博一晚上就是这个用法） */
      if (NET.isHost()) {
        closeModal('modal-result');
        NET.rematch(function (err) { if (err) toast(err); });
      } else {
        toast('等房主点「再来一局」');
      }
      return;
    }
    autoStop(true);
    closeModal('modal-result');
    document.getElementById('view-table').style.display = 'none';
    document.getElementById('view-setup').style.display = '';
    renderSetup();
  });
  var closers = document.querySelectorAll('[data-close]');
  for (var i = 0; i < closers.length; i++) {
    closers[i].addEventListener('click', function (e) {
      var m = e.target.closest('.modal'); if (m) m.classList.remove('show');
    });
  }
  var modals = document.querySelectorAll('.modal');
  for (var j = 0; j < modals.length; j++) {
    modals[j].addEventListener('click', function (e) { if (e.target === this) this.classList.remove('show'); });
  }
  document.getElementById('btn-sound').addEventListener('click', function (e) {
    e.preventDefault();
    if (!Sfx.isEnabled()) {
      Sfx.setEnabled(true);            /* 关 → 开（顺带解锁） */
      Sfx.shake();
    } else if (!Sfx.isReady()) {
      Sfx.unlock();                    /* 开着但还没解锁 → 这一下专门用来解锁，不顺手关掉 */
      Sfx.shake();
    } else {
      Sfx.setEnabled(false);           /* 已经能出声了 → 关 */
    }
    refreshSoundBtn();
  }, false);
  /* 首次触摸/点击后音频就解锁了，按钮文案要跟着变 */
  var onceRefresh = function () {
    refreshSoundBtn();
    document.removeEventListener('pointerdown', onceRefresh);
    document.removeEventListener('touchstart', onceRefresh);
  };
  document.addEventListener('pointerdown', onceRefresh);
  document.addEventListener('touchstart', onceRefresh);
  refreshSoundBtn();
  /* 音效预热（空闲时渲染，不阻塞首屏；失败无害，首次撞击会自行渲染） */
  if (window.requestIdleCallback) requestIdleCallback(function () { Sfx.warmup(); }, { timeout: 2000 });
  else setTimeout(function () { Sfx.warmup(); }, 1200);
  var rsz;
  window.addEventListener('resize', function () {
    clearTimeout(rsz);
    rsz = setTimeout(function () {
      if (document.getElementById('view-table').style.display === 'none') return;
      /* ⚠️ 手机上滚动页面 → 地址栏收起/展开 → 视口高度变化 → resize 连发。
         这时候碗的宽度根本没变，重排只会让骰子抽到新的随机位置 ——
         用户报的"滑动界面时碗里的骰子会动、位置变了"就是这个。
         所以：宽度没变就直接返回，一次 DOM 都不碰。 */
      var wrapBox = document.getElementById('bowl-wrap');
      if (!needsRelayout(wrapBox && wrapBox.clientWidth)) return;
      /* 宽度真的变了（比如横竖屏切换）：重建 DOM，但落位按新尺寸**等比还原**，不重新随机 */
      buildDice({ keep: true });
      if (state) settle(state.dice, true);
    }, 180);
  });
}
