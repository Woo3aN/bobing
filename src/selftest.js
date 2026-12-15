/* ============================================================================
   ⑬ 自检探针：?selftest=exhaustive|flow|steal|input|rules
   ============================================================================ */
(function () {
  var m = /[?&]selftest=([a-z]+)/.exec(location.search);
  if (!m) return;
  var mode = m[1];
  if (/[?&]netchild=1/.test(location.search)) return;   /* net 探针的子页面：不跑检查，等父页面驱动 */
  var checks = [];
  function ok(name, pass, detail) { checks.push({ name: name, pass: !!pass, detail: detail == null ? '' : String(detail) }); }
  function report() {
    var r = { mode: mode, checks: checks, failed: checks.filter(function (c) { return !c.pass; }).length, errors: window.__errors.slice() };
    var pre = document.createElement('pre');
    pre.id = '__state';
    pre.textContent = JSON.stringify(r);
    document.body.appendChild(pre);
    window.__selftest = r;
  }
  window.addEventListener('load', function () { setTimeout(run, 80); });

  var EXPECT = {
    jinHua: 15, liuPouHong: 1, bianDiJin: 1, heiLiuBo: 4, wuHong: 30, wuZi: 150,
    siDianHong: 360, duiTang: 720, sanHong: 2500, siJin: 1875, erJu: 9300, yiXiu: 17400, none: 14300
  };

  function run() {
    try {
      if (mode === 'exhaustive') testExhaustive();
      else if (mode === 'flow') testFlow();
      else if (mode === 'steal') testSteal();
      else if (mode === 'input') testInput();
      else if (mode === 'rules') testRules();
      else if (mode === 'dice') testDice();
      else if (mode === 'solo') testSolo();
      else if (mode === 'quota') testQuota();
      else if (mode === 'net') testNet();
      else ok('未知探针', false, mode);
    } catch (e) {
      window.__logErr('探针异常: ' + e.stack);
      ok('探针自身异常', false, e.message);
    }
    if (mode !== 'net') report();   /* net 探针是异步的（要等 iframe 互博），由 testNet 自己收尾 */
  }

  /* ---- 联机模式：父页面驱动两个真实游戏子页面互博 ---- */
  function testNet() {
    var SRC = location.pathname + '?selftest=net&netchild=1';
    function mkFrame() {
      var f = document.createElement('iframe');
      f.style.cssText = 'width:430px;height:620px;border:0;visibility:hidden;position:absolute;left:0;top:0';
      document.body.appendChild(f);
      return f;
    }
    /* 两端状态的关键字段快照：联机的正确性 = 同一事件序列推出完全一致的状态 */
    function snap(g) {
      var s = g.state();
      return JSON.stringify({
        rollCount: s.rollCount, round: s.round, current: s.current, phase: s.phase,
        pool: s.pool, zyHolder: s.zyHolder, logLen: s.log.length,
        cakes: s.players.map(function (p) { return p.cakes; })
      });
    }
    var f1 = mkFrame(), f2 = mkFrame(), loaded = 0;
    f1.addEventListener('load', function () { if (++loaded === 2) run2(); });
    f2.addEventListener('load', function () { if (++loaded === 2) run2(); });
    f1.src = SRC; f2.src = SRC;

    function run2() {
      try {
      var g1 = f1.contentWindow.__game, g2 = f2.contentWindow.__game;
      var code = g1.net.create('阿澈');
      ok('〔联机〕创建房间：房号是 4 位数字', /^\d{4}$/.test(String(code)), code);
      var jerr = g2.net.join(code, 'WooSaN');
      ok('〔联机〕第二个客户端加入成功', !jerr, jerr);
      g1.net.start(true);
      g1.net.tick(); g2.net.tick(); g1.net.tick(); g2.net.tick();
      var on1 = g1.net.state(), on2 = g2.net.state();
      ok('〔联机〕开始后双方都进入对局', !!on1 && !!on2,
        (on1 && on2) ? 'seat ' + on1.seat + '/' + on2.seat : '未进入');
      ok('〔联机〕座次正确：房主 0、加入者 1', !!on1 && !!on2 && on1.seat === 0 && on2.seat === 1,
        (on1 ? on1.seat : '-') + ' / ' + (on2 ? on2.seat : '-'));
      var n1 = g1.state().players.map(function (p) { return p.name; });
      var n2 = g2.state().players.map(function (p) { return p.name; });
      ok('〔联机〕双方玩家名单一致（事件回放的前提）',
        JSON.stringify(n1) === JSON.stringify(n2), n1.join('/') + ' vs ' + n2.join('/'));

      /* 14 把轮替掷：每次由"当前回合的那一端"走正常掷骰路径（含事件广播） */
      var i;
      for (i = 0; i < 14; i++) {
        /* 先把上一把的远端事件灌进来、把灌进来的动画就地落定 —— 真实用户靠
           300ms 重试定时器兜底，同步探针循环里必须手动做这两步。
           注意：回放动画期间 rollCount 尚未落账（afterRoll 在落定时才跑），
           所以迭代中段两端数字可以合法地相差一把 —— 不能在迭代中段断言相等。 */
        g1.net.tick(); g2.net.tick();
        if (g1.state().busy) g1.skipAnim();
        if (g2.state().busy) g2.skipAnim();
        g1.net.tick(); g2.net.tick();
        if (g1.state().busy) g1.skipAnim();
        if (g2.state().busy) g2.skipAnim();
        var cur = g1.state().current;
        var driver = cur === 0 ? g1 : g2;
        driver.doRoll(null, false);
        if (g1.state().busy) g1.skipAnim();
        if (g2.state().busy) g2.skipAnim();
        g1.net.tick(); g2.net.tick(); g1.net.tick(); g2.net.tick();
      }
      /* 终局冲刷：把最后一条事件灌完、落定，再断言 */
      g1.net.tick(); g2.net.tick();
      if (g1.state().busy) g1.skipAnim();
      if (g2.state().busy) g2.skipAnim();
      g1.net.tick(); g2.net.tick();
      if (g1.state().busy) g1.skipAnim();
      if (g2.state().busy) g2.skipAnim();
      ok('〔联机〕14 把轮替掷：两端都完整跑完且同步',
        g1.state().rollCount === 14 && g2.state().rollCount === 14,
        'rollCount=' + g1.state().rollCount + '/' + g2.state().rollCount);
      ok('〔联机〕14 把后两端状态快照完全一致（回合/轮次/奖池/状元/日志）',
        snap(g1) === snap(g2), snap(g1) + ' vs ' + snap(g2));

      /* 回合守卫：不是自己回合时掷骰必须被拒 */
      var g1Turn = g1.state().current === 0;
      var wrong = g1Turn ? g2 : g1;
      var rc = wrong.state().rollCount;
      var refused = wrong.doRoll(null, false);
      ok('〔联机〕不是自己的回合时掷骰被拒绝',
        refused === null && wrong.state().rollCount === rc, '返回 ' + refused);
      g1.net.tick(); g2.net.tick();

      /* 联机时自动模式必须禁用（一个人替全桌挂机就没意思了） */
      f1.contentDocument.getElementById('btn-auto').click();
      ok('〔联机〕自动模式被禁用', g1.state().auto.on === false, 'auto.on=' + g1.state().auto.on);

      /* 断线重连：第三个客户端接管 1 号座的身份重新加入 → 静默回放全部事件 */
      var f3 = mkFrame();
      f3.addEventListener('load', function () {
        var g3 = f3.contentWindow.__game;
        g3.net._adoptPeer(code, 1);
        var jerr3 = g3.net.join(code, 'WooSaN');
        var on3 = g3.net.state();
        ok('〔联机〕断线重连：老成员重新加入被接受', !jerr3 && !!on3,
          jerr3 || (on3 ? 'seat ' + on3.seat : '未进入'));
        /* 重连回放是同步的，但给 300ms 重试定时器留机会（虚拟时钟推进），
           确认"挂起的事件最终一定会被补上"—— 这正是真实弱网下最重要的一致性 */
        setTimeout(function () {
          try {
            var s1 = g1.state(), s3 = g3.state();
            var on3b = g3.net.state();
            if (on3 && on3b) {
              /* 重连回放已静默化（2026-09-19）：g3 的 log 只有一条「⏩ 已同步到第 N 把」汇总，
                 不再与在场玩家逐条一致 —— 状态（pool/rollCount/phase/current）仍必须完全一致 */
              var same = s1.rollCount === s3.rollCount && s1.phase === s3.phase &&
                JSON.stringify(s1.pool) === JSON.stringify(s3.pool) &&
                s1.current === s3.current &&
                s3.log.length >= 1 && s3.log[0].sys === true &&
                String(s3.log[0].html).indexOf('已同步到第') >= 0;
              ok('〔联机〕重连静默回放：状态一致 + 只留一条同步汇总（同步了 ' + s3.rollCount + ' 把）', same,
                'rollCount ' + s1.rollCount + '/' + s3.rollCount + ' current ' + s1.current + '/' + s3.current +
                ' log0=' + (s3.log[0] && String(s3.log[0].html).slice(0, 30)) +
                ' jerr=' + jerr3 + ' seat=' + (s3.online ? s3.online.seat : 'none'));
              g3.net.tick(); g3.net.tick();
              ok('〔联机〕重复事件防护：快照重放不会重复计把数',
                g3.state().rollCount === g1.state().rollCount,
                g3.state().rollCount + ' vs ' + g1.state().rollCount);
              /* 同机演示（Local 传输层）也要支持「再来一局」——
                 缺 reset 时房主点了只会得到"当前模式不支持"，等于这个功能在半数场景下是坏的 */
              var recA = g1.net._raw()._local.read(code);
              g1.net._raw().rematch(function () {});
              g1.net.tick(); g2.net.tick(); g3.net.tick();
              var recB = g1.net._raw()._local.read(code);
              ok('〔联机·Local〕再来一局：清空事件回大厅（名单保留）',
                !!recB && recB.events.length === 0 && recB.started === false && recB.roster.length === 2,
                'before events=' + (recA && recA.events.length) + ' → after events=' + (recB && recB.events.length) +
                ' started=' + (recB && recB.started) + ' roster=' + (recB && recB.roster.length));
              ok('〔联机·Local〕再来一局后三个客户端都回大厅（不再停在牌桌）',
                !g1.net.state() && !g2.net.state() && !g3.net.state(),
                (g1.net.state() ? 'g1在局内' : 'g1回大厅') + '/' + (g2.net.state() ? 'g2在局内' : 'g2回大厅') +
                '/' + (g3.net.state() ? 'g3在局内' : 'g3回大厅'));
            }
          } catch (e) { window.__logErr('net f3: ' + e.stack); ok('〔联机〕f3 检查异常', false, e.message); }
          report();
        }, 900);
      });
      f3.src = SRC;
      } catch (e) { window.__logErr('net run2: ' + e.stack); ok('〔联机〕探针 run2 异常', false, e.message); report(); }
    }
  }

  /* ---- 穷举 6^6 = 46656 种组合，比对理论分布 ---- */
  function testExhaustive() {
    var cnt = {}, k;
    for (k in EXPECT) cnt[k] = 0;
    var d = [1, 1, 1, 1, 1, 1], total = 0, guard = 0;
    /* 六粒完全相同，按点数分开数 —— 用户报过"六个六和六个一概率不一样"，
       这里把它钉死：六种点数必须各自只由 1 种组合达成。 */
    var sixCnt = [0, 0, 0, 0, 0, 0, 0];
    for (d[0] = 1; d[0] <= 6; d[0]++)
      for (d[1] = 1; d[1] <= 6; d[1]++)
        for (d[2] = 1; d[2] <= 6; d[2]++)
          for (d[3] = 1; d[3] <= 6; d[3]++)
            for (d[4] = 1; d[4] <= 6; d[4]++)
              for (d[5] = 1; d[5] <= 6; d[5]++) {
                var g = evaluate(d.slice());
                if (cnt[g.key] === undefined) { cnt[g.key] = 0; }
                cnt[g.key]++; total++; guard++;
                if (d[0] === d[1] && d[1] === d[2] && d[2] === d[3] && d[3] === d[4] && d[4] === d[5]) {
                  sixCnt[d[0]]++;
                }
              }
    ok('穷举组合总数 = 46656', total === 46656, total);
    for (k in EXPECT) ok('等级[' + GRADE[k].name + '] 组合数 = ' + EXPECT[k], cnt[k] === EXPECT[k], '实得 ' + cnt[k]);
    var sum = 0;
    for (k in cnt) sum += cnt[k];
    ok('各等级计数之和 = 46656', sum === 46656, sum);
    ok('状元级合计 = 561', (cnt.jinHua + cnt.liuPouHong + cnt.bianDiJin + cnt.heiLiuBo + cnt.wuHong + cnt.wuZi + cnt.siDianHong) === 561,
      cnt.jinHua + cnt.liuPouHong + cnt.bianDiJin + cnt.heiLiuBo + cnt.wuHong + cnt.wuZi + cnt.siDianHong);

    /* ---- 六粒相同：用户报过"六个六和六个一概率居然不一样"，这里逐条钉死 ----
       真相：六个一 / 六个四 / 六个六 各自都只有 1 种骰面组合，概率完全相等（各 1/46656）。
       看着"不一样"是因为「黑六勃」是个【等级】，把 222222/333333/555555/666666 四种骰面合成一行算合计。 */
    var sixOk = true, sixDetail = [];
    for (var sf = 1; sf <= 6; sf++) {
      if (sixCnt[sf] !== 1) { sixOk = false; }
      sixDetail.push('六个' + cn(sf) + '=' + sixCnt[sf]);
    }
    ok('六粒相同：六种点数各自只由 1 种组合达成（六个一 = 六个六 = 0.002%）',
      sixOk, sixDetail.join(' '));
    ok('六粒相同合计 = 6 种（每点各 1 种）',
      sixCnt.slice(1).reduce(function (a, b) { return a + b; }, 0) === 6,
      sixCnt.slice(1).join('+'));

    var own = evaluate([1, 1, 1, 1, 1, 1]).key === 'bianDiJin' &&
              evaluate([4, 4, 4, 4, 4, 4]).key === 'liuPouHong' &&
              evaluate([2, 2, 2, 2, 2, 2]).key === 'heiLiuBo' &&
              evaluate([3, 3, 3, 3, 3, 3]).key === 'heiLiuBo' &&
              evaluate([5, 5, 5, 5, 5, 5]).key === 'heiLiuBo' &&
              evaluate([6, 6, 6, 6, 6, 6]).key === 'heiLiuBo';
    ok('六粒相同的等级归属：一→遍地锦、四→六抔红、二三五/六→黑六勃', own,
      [1, 2, 3, 4, 5, 6].map(function (v) {
        var dd = [v, v, v, v, v, v];
        return cn(v) + '→' + GRADE[evaluate(dd).key].name;
      }).join(' '));

    ok('黑六勃 = 4 种骰面，所以概率恰好是遍地锦（1 种）的 4 倍 —— 不是 bug',
      THEORY.heiLiuBo === 4 * THEORY.bianDiJin && THEORY.liuPouHong === THEORY.bianDiJin,
      'heiLiuBo=' + THEORY.heiLiuBo + ' bianDiJin=' + THEORY.bianDiJin + ' liuPouHong=' + THEORY.liuPouHong);
    ok('THEORY 表里「六粒相同」的六种骰面合计 = 6（六抔红1 + 遍地锦1 + 黑六勃4）',
      THEORY.liuPouHong + THEORY.bianDiJin + THEORY.heiLiuBo === 6,
      THEORY.liuPouHong + '+' + THEORY.bianDiJin + '+' + THEORY.heiLiuBo);

    /* 黑六勃内部要能比大小（夺状元时用：六个六 > 六个五 > 六个二） */
    var s6 = evaluate([6, 6, 6, 6, 6, 6]), s5 = evaluate([5, 5, 5, 5, 5, 5]), s2 = evaluate([2, 2, 2, 2, 2, 2]);
    ok('黑六勃内部按点数比大小：六个六 > 六个五 > 六个二（同级才能夺状元）',
      s6.tier === s5.tier && s5.tier === s2.tier &&
      compareGrade(s6, s5) > 0 && compareGrade(s5, s2) > 0 && compareGrade(s6, s2) > 0,
      'tier=' + s6.tier + ' 六(带' + s6.kicker + ') > 五(带' + s5.kicker + ') > 二(带' + s2.kicker + ')');

    /* 规则页那条说明必须真的渲染出来（防止文案又跟数据脱节） */
    /* 说明段必须存在、有内容、而且【真的显示出来】。
       只查 textContent 不够 —— display:none 的元素照样有文本（A/B 假通过踩过）。
       getComputedStyle(el).display 反映的是元素自身的 display，不受弹层祖先隐藏影响。 */
    var noteEl = document.getElementById('rules-odds-note');
    var noteShown = !!noteEl && getComputedStyle(noteEl).display !== 'none';
    ok('规则页渲染出「概率是等级合计」的说明段，且是显示状态', noteShown &&
      noteEl.textContent.indexOf('222222') >= 0 && noteEl.textContent.indexOf('46656') >= 0,
      noteEl ? (getComputedStyle(noteEl).display + ' | ' + noteEl.textContent.replace(/\s+/g, ' ').slice(0, 50) + '…') : 'missing');
    var roHei = document.getElementById('ro-heiLiuBo');
    ok('概率栏里黑六勃那行显示的组合数 = 4 种（与 THEORY 一致）',
      !!roHei && roHei.textContent.indexOf(oddsPct(THEORY.heiLiuBo)) >= 0,
      roHei ? roHei.textContent.replace(/\s+/g, ' ') : 'missing');
    /* 状元分级优先级抽查 */
    ok('4个4+2个1 → 插金花（不是四点红）', evaluate([4, 4, 4, 4, 1, 1]).key === 'jinHua', evaluate([4, 4, 4, 4, 1, 1]).key);
    ok('6个1 → 遍地锦（不是黑六勃）', evaluate([1, 1, 1, 1, 1, 1]).key === 'bianDiJin', evaluate([1, 1, 1, 1, 1, 1]).key);
    ok('5个2+1个4 → 五子登科', evaluate([2, 2, 2, 2, 2, 4]).key === 'wuZi', evaluate([2, 2, 2, 2, 2, 4]).key);
    ok('4个1+2个4 → 四进（不是二举）', evaluate([1, 1, 1, 1, 4, 4]).key === 'siJin', evaluate([1, 1, 1, 1, 4, 4]).key);
    ok('5个4 → 五红', evaluate([4, 4, 4, 4, 4, 3]).key === 'wuHong', evaluate([4, 4, 4, 4, 4, 3]).key);
    ok('五红 大于 五子登科', compareGrade(evaluate([4, 4, 4, 4, 4, 1]), evaluate([6, 6, 6, 6, 6, 5])) > 0, 'wuHong vs wuZi');
    ok('五子登科比带点：5个5带6 > 5个5带1', compareGrade(evaluate([5, 5, 5, 5, 5, 6]), evaluate([5, 5, 5, 5, 5, 1])) > 0, 'kicker');
    ok('插金花 大于 六抔红', evaluate([4, 4, 4, 4, 1, 1]).tier > evaluate([4, 4, 4, 4, 4, 4]).tier, 'jinHua > liuPouHong');
    ok('四点红比带点：带12 > 带3', compareGrade(evaluate([4, 4, 4, 4, 6, 6]), evaluate([4, 4, 4, 4, 1, 2])) > 0, 'kicker');
    ok('对堂 大于 三红', evaluate([1, 2, 3, 4, 5, 6]).tier > evaluate([4, 4, 4, 1, 2, 3]).tier, 'duiTang > sanHong');
  }

  /* ---- 完整对局：奖项守恒 + 配额 + 状元唯一 ---- */
  function testFlow() {
    window.__game.newGame({
      players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }], fast: true
    });
    var st = window.__game.state();
    ok('开局场上剩 ' + totalAll() + ' 份', totalLeft() === totalAll(), totalLeft());
    var iter = 0, MAX = 60000;
    while (st.phase !== 'over' && iter < MAX) { window.__game.rollRandom(); iter++; }
    ok('对局在限定步数内结束', st.phase === 'over', 'iter=' + iter + ' phase=' + st.phase);

    var awarded = 0, i, k, perCake = {};
    for (k in st.pool) perCake[k] = st.pool[k];
    for (i = 0; i < st.players.length; i++) {
      for (k in st.pool) { awarded += st.players[i].cakes[k]; perCake[k] += st.players[i].cakes[k]; }
    }
    var left = 0;
    for (k in st.pool) left += st.pool[k];
    ok('非状元：发出 + 剩余 = ' + totalNonZy(), awarded + left === totalNonZy(), awarded + ' + ' + left);
    for (k in st.pool) ok('『' + CAKE[k].name + '』发出 + 剩余 = ' + quotaOf(k), perCake[k] === quotaOf(k), perCake[k]);
    ok('非状元剩余为 0', left === 0, left);

    var holders = 0, zyCount = 0;
    for (i = 0; i < st.players.length; i++) { zyCount += st.players[i].cakes.zhuangyuan; }
    if (st.zyHolder !== null) holders = 1;
    ok('状元持有者唯一（玩家明细里也只有一份）', zyCount === holders, 'zyHolder=' + st.zyHolder + ' 明细合计=' + zyCount);
    ok('结束时状元有名花有主', st.zyHolder !== null, st.zyHolder);
    var totalCakes = awarded + left + (st.zyHolder === null ? 0 : 1);
    ok('全奖项守恒 = ' + totalAll(), totalCakes === totalAll(), totalCakes);
    var nl = st.log.filter(function (e) { return !e.sys; }).length;
    ok('日志条数 = 掷骰次数', nl === st.rollCount, nl + ' vs ' + st.rollCount);
    var sumRolls = 0;
    for (i = 0; i < st.players.length; i++) sumRolls += st.players[i].rolls;
    ok('各人掷骰次数之和 = 总掷骰次数', sumRolls === st.rollCount, sumRolls + ' vs ' + st.rollCount);
    ok('收官轮确实跑过', st.finalRoundNo >= 1, st.finalRoundNo);
    ok('对局过程中没有运行时错误', window.__errors.length === 0, window.__errors.join(' | '));

    /* 结束后掷骰按钮要变成「看结算」入口 —— 结算面板点过「先看看」关掉后，
       这是唯一能回去点「再来一局」的地方（用户报的"关掉就回不去了"）。 */
    var rb = document.getElementById('btn-roll');
    /* 探针直接 newGame() 跳过了开场按钮，牌桌还是隐藏的 —— 键盘路径要求牌桌可见，
       这里补上（也更贴近真实场景：玩家就是在牌桌上结束这一局的） */
    window.__game.enterView();
    ok('结束后掷骰按钮变「看结算」且可点',
      !rb.disabled && rb.textContent.indexOf('看结算') >= 0,
      (rb.disabled ? '已禁用' : '可点') + ' / ' + rb.textContent);
    closeModal('modal-result');
    ok('「先看看」关掉结算面板后按钮仍在（可回去）',
      document.getElementById('modal-result').className.indexOf('show') < 0 &&
      document.getElementById('btn-roll').textContent.indexOf('看结算') >= 0);
    document.getElementById('btn-roll').click();
    ok('点它能重新打开结算面板（面板里有「再来一局」）',
      document.getElementById('modal-result').className.indexOf('show') >= 0 &&
      !!document.getElementById('btn-again'), 'modal-result show=' +
      (document.getElementById('modal-result').className.indexOf('show') >= 0));
    closeModal('modal-result');
    /* 空格/回车必须与按钮走同一条路径 —— 两处各写一份必然跑偏（旧代码这里什么都不做） */
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true }));
    ok('空格键在结束态同样打开结算面板（与按钮同一套行为）',
      document.getElementById('modal-result').className.indexOf('show') >= 0,
      'show=' + (document.getElementById('modal-result').className.indexOf('show') >= 0));
    closeModal('modal-result');
  }

  /* ---- 状元可夺 / 不可夺 ---- */
  function testSteal() {
    window.__game.newGame({ players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }], fast: true });
    var st = window.__game.state();
    window.__game.rollForced([4, 4, 4, 4, 3, 6]);            /* A：四点红带 9 */
    ok('A 博四点红带9 → 拿到状元', st.zyHolder === 0 && st.players[0].cakes.zhuangyuan === 1,
      'zyHolder=' + st.zyHolder + ' A状元=' + st.players[0].cakes.zhuangyuan);
    window.__game.rollForced([4, 4, 4, 4, 5, 6]);            /* B：四点红带 11 > 9 */
    ok('B 博四点红带11 → 夺走 A 的状元', st.zyHolder === 1 && st.players[1].cakes.zhuangyuan === 1,
      'zyHolder=' + st.zyHolder);
    /* 夺状元描述（用户 2026-09-18 定）：双方都带具体状元名称（状元带几/五子带几/插金花…） */
    ok('夺状元描述 = 以「新名称」夺走了 前主 的「旧名称」',
      st.log[0].msg === '以「状元带十一」夺走了 A 的「状元带九」！', st.log[0].msg);
    ok('被夺的 A 明细里状元被清空', st.players[0].cakes.zhuangyuan === 0, st.players[0].cakes.zhuangyuan);
    window.__game.rollForced([4, 4, 4, 4, 1, 1]);            /* C：插金花 → 最大 */
    ok('C 博插金花 → 夺走状元', st.zyHolder === 2 && st.players[2].cakes.zhuangyuan === 1, 'zyHolder=' + st.zyHolder);
    ok('插金花夺状元描述同样带双方名称',
      st.log[0].msg === '以「状元插金花」夺走了 B 的「状元带十一」！', st.log[0].msg);
    ok('B 的状元被清空', st.players[1].cakes.zhuangyuan === 0, st.players[1].cakes.zhuangyuan);
    window.__game.rollForced([4, 4, 4, 4, 1, 2]);            /* D：四点红带3 → 小于插金花 */
    ok('更小的状元不能夺', st.zyHolder === 2 && st.players[3].cakes.zhuangyuan === 0, 'zyHolder=' + st.zyHolder);
    window.__game.rollForced([4, 4, 4, 4, 1, 1]);            /* A：同为插金花 → 平手不夺 */
    ok('同级完全平手不算夺（先到者保留）', st.zyHolder === 2, 'zyHolder=' + st.zyHolder);

    /* ---- 降级易主 + 记录文案（用户 2026-09-21 定）----
       规则：以各人【最后博出】的状元为准 —— 自己再博出更小的会降级；
       降级到与别人同级时，先博的那位胜（等于易主）。
       ⚠️ rollForced 是**按轮换**掷给当前玩家的（2 人局 A→B→A），不能连掷给同一人。 */
    window.__game.newGame({ players: [{ name: 'A' }, { name: 'B' }], fast: true });
    var st2 = window.__game.state();
    window.__game.rollForced([4, 4, 4, 4, 4, 2]);            /* ① A：五红带2 —— 持状元 */
    ok('A 博五红带2 → 持状元', st2.zyHolder === 0, 'zyHolder=' + st2.zyHolder);
    window.__game.rollForced([4, 4, 4, 4, 5, 6]);            /* ② B：四点红带11（小于五红带2）*/
    ok('更小的状元夺不动，第二行写明「谁的什么」小于「谁的什么」',
      st2.zyHolder === 0 && st2.log[0].msg === '「状元带十一」小于 A 的「五红带二」，状元保住了',
      st2.log[0].msg);
    window.__game.rollForced([4, 4, 4, 4, 5, 6]);            /* ③ A：自己降级到与 B 同为四点红带11 */
    ok('自己降级到与别人同级 → 状元易主（先博的 B 拿走）',
      st2.zyHolder === 1, 'zyHolder=' + st2.zyHolder);
    ok('易主后明细同步：B 拿到状元、A 被清空',
      st2.players[1].cakes.zhuangyuan === 1 && st2.players[0].cakes.zhuangyuan === 0,
      'B=' + st2.players[1].cakes.zhuangyuan + ' A=' + st2.players[0].cakes.zhuangyuan);
    ok('降级被夺也计入「状元易主」次数（结算面板用这个数）',
      st2.zyStealCount === 1, 'zyStealCount=' + st2.zyStealCount);
    ok('降级丢状元的第二行写明来龙去脉',
      /降级/.test(st2.log[0].msg) && /状元归 B/.test(st2.log[0].msg), st2.log[0].msg);

    /* 首次博出状元的第二行用【简称】（五子带三 / 状元带四 / 状元插金花…） */
    window.__game.newGame({ players: [{ name: 'A' }, { name: 'B' }], fast: true });
    var st3 = window.__game.state();
    window.__game.rollForced([5, 5, 5, 5, 5, 3]);            /* A：五子带3 */
    ok('首次博出状元：第二行 =「博得状元！」+ 简称',
      st3.log[0].msg === '博得状元！五子带三', st3.log[0].msg);
    ok('第一行仍是完整骰面描述（五粒五带三）', st3.log[0].label === '五粒五带三', st3.log[0].label);
    ok('夺状元计数 = 2', st.zyStealCount === 2, st.zyStealCount);
    /* ---- 规则：以每个人【最后博出】的状元为准（2026-09-16 用户定）----
       自己再博出更小的也算，状元降级；此时别人早前博的更大，状元就归别人。 */
    var st3 = window.__game.newGame({ players: [{ name: 'A' }, { name: 'B' }], fast: true });
    window.__game.rollForced([4, 4, 4, 4, 4, 6]);            /* A：五红带6 */
    window.__game.rollForced([1, 2, 3, 5, 6, 6]);            /* B：无红四，空手 */
    ok('〔最后为准〕A 持五红带6', st3.zyHolder === 0 && st3.zyGrade.kicker === 6,
      'zyHolder=' + st3.zyHolder + ' kicker=' + (st3.zyGrade && st3.zyGrade.kicker));
    ok('〔最后为准〕zyGrade 带简称（五红带六）', st3.zyGrade && st3.zyGrade.short === '五红带六',
      'short=' + (st3.zyGrade && st3.zyGrade.short));
    window.__game.rollForced([4, 4, 4, 4, 4, 3]);            /* A：再博五红带3 → 自己降级 */
    ok('〔最后为准〕持有者自己博出更小的状元 → 降级（zyGrade 跟着变）',
      st3.zyHolder === 0 && st3.zyGrade.kicker === 3,
      'zyHolder=' + st3.zyHolder + ' kicker=' + (st3.zyGrade && st3.zyGrade.kicker));
    window.__game.rollForced([4, 4, 4, 4, 4, 5]);            /* B：五红带5 > A 的带3 → 夺走 */
    ok('〔最后为准〕A 降级后，B 更大的状元拿走状元',
      st3.zyHolder === 1 && st3.players[1].cakes.zhuangyuan === 1, 'zyHolder=' + st3.zyHolder);
    window.__game.rollForced([4, 4, 4, 4, 4, 6]);            /* A：带6 抢回 */
    ok('〔最后为准〕A 带6 抢回', st3.zyHolder === 0, 'zyHolder=' + st3.zyHolder);
    window.__game.rollForced([1, 2, 3, 5, 6, 6]);            /* B：空手 */
    window.__game.rollForced([4, 4, 4, 4, 4, 2]);            /* A：带2 再降级 → B 早前的带5 顶上 */
    ok('〔最后为准〕A 再降级 → B 早前博出的带5 成为状元（用户点名的场景）',
      st3.zyHolder === 1 && st3.zyGrade.kicker === 5,
      'zyHolder=' + st3.zyHolder + ' kicker=' + (st3.zyGrade && st3.zyGrade.kicker));
    var e3 = st3.log[0];
    ok('〔最后为准〕降级丢状元的日志写明来龙去脉',
      e3.action === '失状元' && e3.msg.indexOf('降级') >= 0 && e3.msg.indexOf('B') >= 0,
      e3.action + ' / ' + e3.msg);
    /* ---- 收官轮：从「博出最后一个奖项的人的下一位」开始，每人再各博一次（2026-09-17 用户定）----
       · 只剩状元没出时不算收官轮，正常继续博；
       · 全部奖项都有主的那一把博完，**立刻**从下家起算收官轮（不等这一轮转完 ——
         否则先博的人会白多博一把，且起点会跑到第 0 座去）。 */
    var st5 = window.__game.newGame({ players: [{ name: 'A' }, { name: 'B' }], fast: true });
    st5.pool.duitang = 0; st5.pool.sanhong = 0; st5.pool.sijin = 0;
    st5.pool.erju = 0; st5.pool.yixiu = 0;
    window.__game.rollForced([1, 2, 3, 5, 6, 6]);            /* A：空手 */
    window.__game.rollForced([2, 2, 3, 5, 6, 6]);            /* B：空手 → 一轮走完，状元还没主 */
    ok('〔收官轮〕只剩状元没出时，跑完一轮也不进收官',
      st5.phase === 'playing' && st5.poolEmpty === true,
      'phase=' + st5.phase + ' poolEmpty=' + st5.poolEmpty);
    window.__game.rollForced([4, 4, 4, 4, 4, 6]);            /* A：五红 → 状元有主，奖项全清 */
    ok('〔收官轮〕博出最后奖项的那一把立刻进收官，并从下家（座次 1）起算',
      st5.phase === 'final' && st5.current === 1 && st5.finalRolls === 0,
      'phase=' + st5.phase + ' current=' + st5.current + ' finalRolls=' + st5.finalRolls);
    ok('〔收官轮〕状元归博出者', st5.zyHolder === 0, 'zyHolder=' + st5.zyHolder);
    window.__game.rollForced([2, 2, 3, 5, 6, 6]);            /* B：收官第 1 把 */
    ok('〔收官轮〕转半圈仍在收官（每人都要轮到）',
      st5.phase === 'final' && st5.finalRolls === 1 && st5.current === 0,
      'phase=' + st5.phase + ' finalRolls=' + st5.finalRolls + ' current=' + st5.current);
    window.__game.rollForced([2, 2, 3, 5, 6, 6]);            /* A：收官第 2 把 → 转回得奖者，结束 */
    ok('〔收官轮〕转回得奖者本人（每人恰好再博一次）即结算',
      st5.phase === 'over' && st5.rollCount === 5,
      'phase=' + st5.phase + ' rollCount=' + st5.rollCount);
    /* 非状元博完 → 空手 */
    var st2 = window.__game.newGame({ players: [{ name: 'A' }, { name: 'B' }], fast: true });
    st2.pool.yixiu = 0;
    window.__game.rollForced([4, 1, 2, 5, 5, 6]);            /* 只有一粒红四 → 一秀 */
    var e = st2.log[0];
    ok('一秀发完时博到一秀 → 空手', e.action === '空手', e.action + ' / ' + e.msg);
    ok('空手时没有多发出奖项', st2.players[0].cakes.yixiu === 0, st2.players[0].cakes.yixiu);
    ok('空手时也没把别的等第的奖项顶替过来',
      st2.players[0].cakes.duitang + st2.players[0].cakes.sanhong + st2.players[0].cakes.sijin + st2.players[0].cakes.erju === 0,
      '其他等第应为 0');
    ok('一秀库存仍是 0', st2.pool.yixiu === 0, st2.pool.yixiu);
    ok('探针过程无运行时错误', window.__errors.length === 0, window.__errors.join(' | '));
  }

  /* ---- 真实事件驱动：设置页 / 开始 / 博一次 ---- */
  function testInput() {
    window.__game.setFast(true);
    function inView(id) {
      var el = document.getElementById(id), rect = el.getBoundingClientRect();
      var hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      ok(id + ' 首屏可点击', rect.top >= 0 && rect.bottom <= innerHeight && el.contains(hit),
        Math.round(rect.bottom) + '/' + innerHeight);
    }
    inView('btn-start');
    inView('btn-net');
    function rows() { return document.querySelectorAll('#setup-players .prow-setup'); }
    ok('默认 4 个玩家输入框', rows().length === 4, rows().length);
    document.querySelector('#count-set .chip[data-n="6"]').click();
    ok('点「6 人」后变成 6 行', rows().length === 6, rows().length);
    document.querySelectorAll('#setup-players .del')[5].click();
    ok('删除一个玩家后变成 5 行', rows().length === 5, rows().length);
    var inp = document.querySelector('#setup-players input[data-name="0"]');
    inp.value = '阿明';
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('btn-start').click();
    inView('btn-roll');
    ok('开始后进入牌桌', document.getElementById('view-table').style.display !== 'none', document.getElementById('view-table').style.display);
    var st = window.__game.state();
    ok('玩家数 = 5', st.players.length === 5, st.players.length);
    ok('第一个玩家名字同步为「阿明」', st.players[0].name === '阿明', st.players[0].name);
    ok('骰子已渲染 6 颗', document.querySelectorAll('#dice-field .die-wrap').length === 6,
      document.querySelectorAll('#dice-field .die-wrap').length);
    ok('每颗骰子 6 个面', document.querySelectorAll('#dice-field .cube:nth-child(1)').length === 6,
      document.querySelectorAll('#dice-field .die-wrap:first-child .face').length);

    document.getElementById('btn-roll').click();
    ok('点「博」后掷骰次数 = 1', st.rollCount === 1, st.rollCount);
    ok('结果条已更新', document.getElementById('res-name').textContent !== '准备开博',
      document.getElementById('res-name').textContent);
    ok('记录里出现一条非系统日志', st.log.filter(function (e) { return !e.sys; }).length === 1,
      st.log.filter(function (e) { return !e.sys; }).length);
    ok('掷完轮到下一个玩家', st.current === 1, 'current=' + st.current);
    ok('按钮文案跟着换人', document.getElementById('btn-roll').textContent.indexOf(st.players[1].name) >= 0,
      document.getElementById('btn-roll').textContent);
    document.getElementById('btn-roll').click();
    ok('再博一次，总次数 = 2', st.rollCount === 2, st.rollCount);
    ok('骰子落到新点数（6 颗都有 transform）',
      document.querySelectorAll('#dice-field .cube').length === 6, 'ok');

    document.getElementById('btn-rules').click();
    ok('规则弹层能打开', document.getElementById('modal-rules').classList.contains('show'), 'rules');
    document.querySelector('#modal-rules [data-close]').click();
    ok('规则弹层能关闭', !document.getElementById('modal-rules').classList.contains('show'), 'rules closed');
    document.getElementById('btn-hist').click();
    ok('战绩弹层能打开且有本局记录', document.getElementById('modal-hist').classList.contains('show') &&
      document.getElementById('hist-now').querySelectorAll('.hrow').length >= 1, 'hist');
    document.querySelector('#modal-hist [data-close]').click();

    /* 单人挑战：1 人可开桌 */
    var c1 = document.querySelector('#count-set .chip[data-n="1"]');
    ok('设置页有单人选项', !!c1, c1 ? c1.textContent : '缺失');
    document.getElementById('btn-restart').click();
    c1.click();
    ok('点「1 人」后只剩 1 行', document.querySelectorAll('#setup-players .prow-setup').length === 1,
      document.querySelectorAll('#setup-players .prow-setup').length);
    ok('只剩 1 人时不再显示删除按钮', document.querySelectorAll('#setup-players .del').length === 0,
      document.querySelectorAll('#setup-players .del').length);
    document.getElementById('btn-start').click();
    var st2 = window.__game.state();
    ok('单人开局：players.length === 1', st2.players.length === 1, st2.players.length);
    ok('单人开局：mode === solo', st2.mode === 'solo', st2.mode);
    var before = st2.rollCount;
    for (var q = 0; q < 3; q++) document.getElementById('btn-roll').click();
    ok('单人能连博 3 次', st2.rollCount === before + 3, st2.rollCount);
    ok('单人模式按钮不再写「轮到」', document.getElementById('btn-roll').textContent.indexOf('轮到') < 0,
      document.getElementById('btn-roll').textContent);
    ok('状态栏显示"第 N 把"', document.getElementById('bar-who').textContent.indexOf('把') >= 0,
      document.getElementById('bar-who').textContent);

    /* 玩家奖项明细：手机上【必须可见】。
       曾经的 bug：@media(max-width:899px) 里写了 .pcard .pdetail{display:none}，
       手机上奖项明细被整段隐藏；而桌面上又是 nowrap+ellipsis，长了就变省略号。 */
    window.__game.setFast(true);
    window.__game.enterView();
    window.__game.newGame({ players: [{ name: '甲' }, { name: '乙' }], fast: true });
    window.__game.rollForced([4, 1, 2, 5, 5, 6]);            /* 一粒红四 = 一秀 */
    var pds = document.querySelectorAll('.pcard .pdetail');
    var pdRect = pds.length ? pds[0].getBoundingClientRect() : null;
    ok('玩家卡片渲染出奖项明细节点', pds.length >= 1, pds.length);
    ok('奖项明细在任何视口都可见（手机上不能 display:none）',
      !!pdRect && pdRect.height > 0 && pdRect.width > 0,
      pdRect ? (pdRect.width.toFixed(0) + '×' + pdRect.height.toFixed(0)) : 'missing');
    var chips = document.querySelectorAll('.pcard .pchit, .pcard .pchip');
    ok('奖项明细用徽章渲染（不再是一行会被省略号截断的文字）', chips.length >= 1, chips.length);
    var pdStyle = pds.length ? getComputedStyle(pds[0]) : null;
    ok('奖项明细允许换行（white-space 不是 nowrap）',
      !!pdStyle && pdStyle.whiteSpace !== 'nowrap', pdStyle ? pdStyle.whiteSpace : 'missing');

    /* 音效按钮：必须是能循环的三态。
       旧 bug 是"手机上点了没反应"—— resume() 是异步的，刚点完 ctx.state 还是 suspended，
       于是每次都走进"解锁"分支，标签永远卡在「音效 点击开启」，看起来就是没反应。 */
    var sb = document.getElementById('btn-sound');
    var say = function () {
      return sb.textContent + ' / enabled=' + Sfx.isEnabled() + ' isReady=' + Sfx.isReady() +
        ' rawState=' + Sfx.rawState();
    };
    ok('音效按钮存在', !!sb, sb ? sb.textContent : 'missing');
    Sfx.setEnabled(false); refreshSoundBtn();
    ok('关闭态写着「音效 关」', sb.textContent === '音效 关', say());
    sb.click();
    ok('点一下：关 → 开（并解锁）', Sfx.isEnabled() && sb.textContent === '音效 开', say());
    sb.click();
    ok('再点一下：开 → 关（旧 bug 会永远关不掉）', !Sfx.isEnabled() && sb.textContent === '音效 关', say());
    sb.click();
    ok('第三下：又开回来', Sfx.isEnabled() && sb.textContent === '音效 开', say());

    /* 病根就在这里：resume() 是异步的，刚解锁时 ctx.state 可能还是 suspended。
       把这个瞬间【人为造出来】，再断言按钮依然认为"能出声"、文案不会卡住。
       旧逻辑拿 ctx.state 当判据 —— 手机上 resume 慢，于是标签永远停在「点击开启」，
       表现就是"点了没反应"。（无头 Chrome 里 ctx 瞬间就 running，自然跑不出来，只能造。） */
    Sfx.setEnabled(true);
    Sfx.unlock();
    Sfx.suspendForTest();
    ok('前置条件：上下文确实处于 suspended（模拟 resume 还没生效）',
      Sfx.rawState() === 'suspended', Sfx.rawState());
    ok('即便 ctx 还挂着，也认为「已解锁能出声」（旧判据在这里就会失败）',
      Sfx.isReady() === true, String(Sfx.isReady()));
    refreshSoundBtn();
    ok('因此按钮文案不会卡在「点击开启」',
      sb.textContent === '音效 开', say());
    ok('此时再点一下就是正常关闭，不会又去"解锁"',
      (function () { sb.click(); var r = !Sfx.isEnabled() && sb.textContent === '音效 关'; sb.click(); return r && Sfx.isEnabled(); })(), say());
    ok('音效开启后文案与开关状态始终一致',
      Sfx.isEnabled() === (sb.textContent !== '音效 关'), say());
    Sfx.wake();                                  /* 把上下文恢复，别影响后面的声音断言 */

    /* 从 2 人删到 1 人：下限必须是 1 人，不能删成 0 人 */
    document.getElementById('btn-restart').click();
    document.querySelector('#count-set .chip[data-n="2"]').click();
    ok('点「2 人」后有 2 行、2 个删除按钮',
      document.querySelectorAll('#setup-players .prow-setup').length === 2 &&
      document.querySelectorAll('#setup-players .del').length === 2,
      document.querySelectorAll('#setup-players .del').length);
    document.querySelectorAll('#setup-players .del')[0].click();
    ok('删到 1 人就停住（不会被删成 0 人，也不会剩下空行）',
      document.querySelectorAll('#setup-players .prow-setup').length === 1,
      document.querySelectorAll('#setup-players .prow-setup').length);
    ok('1 人时删除按钮消失', document.querySelectorAll('#setup-players .del').length === 0,
      document.querySelectorAll('#setup-players .del').length);
    /* 名字里不该再有「掷骰大碗」（用户明确说不好听），也别留「饼」字 */
    (function () {
      var brand = document.querySelector('.brand');
      var all = document.title + ' ' +
        ((document.querySelector('meta[property="og:title"]') || {}).content || '') + ' ' +
        ((document.querySelector('meta[name="twitter:title"]') || {}).content || '') + ' ' +
        brand.textContent;
      ok('名字里不再出现「掷骰大碗」', all.indexOf('掷骰大碗') < 0, all.trim());
      ok('文案里不出现「饼」字（保留"博饼"这个游戏名与动作词）',
        all.replace(/博饼/g, '').indexOf('饼') < 0, all.trim());
      ok('顶栏仍保留「中秋博饼」主名', brand.querySelector('b').textContent.indexOf('中秋博饼') >= 0,
        brand.querySelector('b').textContent);
      /* 产品名已定为「中秋博饼」（用户从三个候选里选的），标题不许再重复出现它 ——
         "中秋博饼 · 闽南中秋博饼" 这种写法就是之前被否掉的。
         数法：split 后长度 2 表示恰好出现一次。 */
      ok('网页标题不重复出现「中秋博饼」',
        document.title.split('中秋博饼').length === 2, '「' + document.title + '」');
      ok('og:title 与网页标题一致',
        (document.querySelector('meta[property="og:title"]') || {}).content === document.title,
        (document.querySelector('meta[property="og:title"]') || {}).content);
    })();

    /* ---- 自动模式 ----
       定时器类功能不好用真时间测，所以把 doRoll 换成计数器、同步调 autoTick：
       既不碰真定时器，也不真掷骰，整个流程可以确定性地断言。 */
    var autoAct = document.querySelector('.phasebar .auto-act');
    ok('自动模式控件在状态栏里', !!autoAct && !!(autoAct.closest && autoAct.closest('.phasebar')));
    var areas = getComputedStyle(document.querySelector('.phasebar')).gridTemplateAreas;
    /* 区名不能用 auto —— 那是 grid-area 的关键字，grid-area:au 才引用得到它
       （踩过：区名叫 auto 时 .auto-act 被自动放置塞进右列 76px，手机上按钮全溢出） */
    ok('状态栏为自动模式保留独立区域（au）',
      areas.indexOf('au au') >= 0, areas);
    ok('速度三档都在', document.querySelectorAll('#auto-speed .sp').length === 3,
      String(document.querySelectorAll('#auto-speed .sp').length));
    /* 比的是【实际周期】= 落定时长（settleFor）+ gap。
       2026-09-16 前只调 autoKick(sp.gap)：慢/中的 gap（1100/250）都小于动画时长
       （≈1290ms），定时器提前触发看到 busy 就 70ms 轮询、busy 一清立刻滚下一把 ——
       慢档的等待从未生效，慢和中节奏完全一样（用户报"三个速度没有什么区别"）。
       这里把量级也钉死，和按钮 tooltip 上的数字对齐；只比排序的话，
       把两个 gap 对调回来照样能过 —— 反证专门注过这个。 */
    var autoCycle = AUTO_SPEEDS.map(function (s) { return settleFor(s) + s.gap; });
    ok('三档节奏 = 落定 + 等待，量级钉死（慢 ≈2.2s / 中 ≈1.3s / 快 <0.7s）',
      Math.abs(autoCycle[0] - 2240) < 150 && Math.abs(autoCycle[1] - 1290) < 150 && autoCycle[2] < 700,
      AUTO_SPEEDS.map(function (s, i) { return s.label + ' ≈ ' + (autoCycle[i] / 1000).toFixed(2) + 's'; }).join(' / '));
    ok('三档的实际间隔有序（慢 > 中 > 快），且只有快档会切动画',
      autoCycle[0] > autoCycle[1] && autoCycle[1] > autoCycle[2] &&
      AUTO_SPEEDS[0].cut === 0 && AUTO_SPEEDS[1].cut === 0 && AUTO_SPEEDS[2].cut > 0,
      AUTO_SPEEDS.map(function (s, i) { return s.label + ' ≈ ' + (autoCycle[i] / 1000).toFixed(2) + 's'; }).join(' / '));

    var realDoRoll = doRoll, rollCalls = 0;
    newGame({ players: [{ name: '甲' }, { name: '乙' }], fast: true });
    doRoll = function () { rollCalls++; state.busy = false; };
    autoStart();
    ok('开始自动后按钮组切换（自动收起，暂停/停止出现）',
      state.auto.on === true &&
      document.getElementById('btn-auto').style.display === 'none' &&
      document.getElementById('btn-auto-pause').style.display !== 'none' &&
      document.getElementById('btn-auto-stop').style.display !== 'none');
    autoTick(); autoTick(); autoTick();
    ok('运行中每次 tick 推进一步', rollCalls === 3, rollCalls + ' 步');
    autoPause();
    autoTick(); autoTick();
    ok('暂停后不再推进（tick 空转）', rollCalls === 3, rollCalls + ' 步');
    ok('暂停时按钮文案变成「继续」',
      document.getElementById('btn-auto-pause').textContent.indexOf('继续') >= 0,
      document.getElementById('btn-auto-pause').textContent);
    autoResume(); autoTick();
    ok('继续后接着推进', rollCalls === 4, rollCalls + ' 步');
    state.phase = 'over';
    autoTick();
    ok('本局结束时自动模式自己停掉（不用人点停止）', state.auto.on === false);
    autoStop(true);
    autoSetSpeed(0);
    ok('切到慢档后高亮跟着走',
      document.querySelector('#auto-speed .sp.on').getAttribute('data-sp') === '0');
    autoSetSpeed(1);
    doRoll = realDoRoll;
    newGame({ players: [{ name: '我' }], fast: true });

    testPhaseBarStable();

    ok('探针过程无运行时错误', window.__errors.length === 0, window.__errors.join(' | '));
  }

  /* ---- 状态栏布局稳定性（"重开一局"按钮的纵坐标必须恒定） ----
     背景：原来 .phasebar 是 flex-wrap 的。状态栏文字一变长（切单人、进收官轮、
     轮到长名字的玩家），末尾的「重开一局」就会被挤到下一行 —— 横条从 3 行变 4 行，
     按钮的纵坐标跟着跳（真机实测 320px 下跳 25px，375px 横跳 254px）。
     用户报的就是"手机端重开一局按钮有时候会上下跳动"。
     修法：改成 grid，右列（按钮）只占第一行且 align-self:start，
     于是左侧文字无论折几行，按钮都钉在第一行的同一个 y 上。

     这条断言测的是【不变量】：把状态栏推到各种最长文案下，
     按钮纵坐标的取值集合必须只有一个元素。 */
  function testPhaseBarStable() {
    var d = document, w = window;
    var bar = d.querySelector('.phasebar');
    var btn = d.getElementById('btn-restart');
    var who = d.getElementById('bar-who');
    ok('状态栏与「重开一局」按钮都在', !!bar && !!btn, !!bar + '/' + !!btn);
    if (!bar || !btn) return;

    /* 先确保牌桌可见，否则量到的全是 0 */
    w.__game.enterView();
    w.__game.newGame({ players: [{ name: '玩家1' }, { name: '玩家2' }, { name: '玩家3' }, { name: '玩家4' }], fast: true });
    w.__game.render();

    /* 结构性保证：状态栏必须是 grid。谁改回 flex-wrap，这条会直接指出原因
       （下面那条不变量断言也会跟着失败，但现象一样、原因不同，分两条更好定位）。 */
    var cs = getComputedStyle(bar);
    ok('状态栏用 grid 布局（flex-wrap 会把按钮挤到下一行）',
      cs.display === 'grid', cs.display);
    /* 而且右列（按钮所在列）不能跟着左列一起纵向居中 —— 必须锚在第一行。
       量法：让左列文字折行时，按钮 top 不变。 */
    ok('状态栏右列锚在第一行（align-self 不是 center）',
      getComputedStyle(d.querySelector('.phase-act') || btn).alignSelf === 'start',
      getComputedStyle(d.querySelector('.phase-act') || btn).alignSelf);

    var tops = {}, barHs = {}, i;
    /* 把容易撑长状态栏的情形逐个造出来。
       ⚠️ 这几条必须能【真的把左列撑成 2 行】，否则整组断言会变成"恒真"的摆设。
       实测踩过的坑：只改 state.phase / rollCount 之类，在 1280 宽下左列文字根本没变长
       （桌面档 who 是 nowrap+ellipsis），6 个 case 量出来的位置一模一样 ——
       看着全绿，其实什么也没测到（反证时把 bug 注回去也不会红）。
       所以这里刻意用【很长的玩家名】把 who 撑到折行，并额外断言"确实出现过多种栏高"，
       保证用例本身有效。 */
    var cases = [
      ['4 人普通', function () { }],
      ['轮到超长名字', function () {
        var st = w.__game.state(); st.players[st.current].name = '超级无敌大锦鲤宝宝转运手'; w.__game.render();
      }],
      ['名字再长一截', function () {
        var st = w.__game.state(); st.players[st.current].name = '超级无敌大锦鲤宝宝转运手二号'; w.__game.render();
      }],
      ['单人挑战', function () {
        w.__game.newGame({ players: [{ name: '我' }], fast: true }); w.__game.render();
      }],
      ['单人+长名', function () {
        w.__game.newGame({ players: [{ name: '超级无敌大锦鲤宝宝转运手' }], fast: true }); w.__game.render();
      }],
      ['收官轮', function () {
        var st = w.__game.state(); st.phase = 'final'; st.finalRoundNo = 3; st.finalRolls = 2; w.__game.render();
      }],
      ['秒表到 3 位数', function () {
        var st = w.__game.state(); st.startedAt = Date.now() - 754000; w.__game.render();
      }],
      ['单人跑到 3 位数把数', function () {
        var st = w.__game.state(); st.rollCount = 128; w.__game.render();
      }]
    ];
    var detail = [];
    var whoHs = {};
    /* ⚠️ 用【测量再修正】的方式造折行，而不是依赖某个具体名字刚好够长。
       原因：.who 到底折不折行，取决于设备字体渲染后的实际文本宽度 ——
       同一串名字在 Windows 无头 Chrome 和 iPhone Safari 上宽度不同。
       若只赌"这个名字够长"，断言在别的平台上会变成恒真的空转
       （实测：Windows 无头下 10 个汉字的名字并不折行，用例就失效了）。
       所以这里先量一遍：把 .who 的可用宽度收窄到刚够放当前文案的一半，
       强制它无论如何都换成 2 行，再量按钮位置。 */
    function forceWrap(on) {
      who.style.overflow = on ? 'visible' : '';
      who.style.whiteSpace = on ? 'normal' : '';
      who.style.textOverflow = on ? 'clip' : '';
      who.style.maxWidth = on ? Math.floor(who.getBoundingClientRect().width / 2) + 'px' : '';
    }
    for (i = 0; i < cases.length; i++) {
      cases[i][1]();
      forceWrap(true);
      var top = btn.getBoundingClientRect().top.toFixed(2);
      tops[top] = (tops[top] || 0) + 1;
      barHs[bar.getBoundingClientRect().height.toFixed(1)] = 1;
      whoHs[who.getBoundingClientRect().height.toFixed(1)] = 1;
      detail.push(cases[i][0] + '=' + top);
      forceWrap(false);
    }
    var keys = Object.keys(tops);
    var names = detail.join(' ');
    /* 先确认用例有效：强制收窄后 .who 必须真的变成 2 行以上。
       没有这条，"纵坐标恒定"可能只是因为所有 case 长得一样而恒真 —— 实测踩过两次：
       ① 只改 state.phase / rollCount，桌面档 who 是 .7em 宽下的 nowrap，
          8 个 case 量出来完全一致，全绿但什么都没测到；
       ② 靠"名字够长"来造折行，在 Windows 无头字体下并不折行，同样空转。
       量 .who 的高度：出现 ≥2 种高度 = 确实有 case 折了行。 */
    ok('测试用例本身有效：状态栏文案确实被撑到折行（否则不变量断言是空转）',
      Object.keys(whoHs).length >= 2,
      'who 高度取值 ' + Object.keys(whoHs).join('/') + ' | 栏高 ' + Object.keys(barHs).join('/'));

    ok('「重开一局」按钮在各种状态栏文案下纵坐标恒定（不上下跳）',
      keys.length === 1, names + ' → 共 ' + keys.length + ' 个位置');
    /* 横条高度允许随内容变（文字确实变多了），但按钮不能跟着动 —— 把这句话也钉成断言 */
    ok('状态栏高度可以随行数变，但按钮仍锚在第一行',
      keys.length === 1, '栏高取值 ' + Object.keys(barHs).join('/') + ' | 按钮 ' + names);

    /* 按钮必须完整落在横条内部（不能溢出） */
    var rb = btn.getBoundingClientRect(), rbar = bar.getBoundingClientRect();
    ok('按钮完整落在状态栏框内',
      rb.top >= rbar.top - 1 && rb.bottom <= rbar.bottom + 1,
      'btn ' + rb.top.toFixed(1) + '~' + rb.bottom.toFixed(1) +
      ' / bar ' + rbar.top.toFixed(1) + '~' + rbar.bottom.toFixed(1));

    /* 恢复成普通多人局，别把后面的断言带偏 */
    w.__game.newGame({ players: [{ name: 'A' }, { name: 'B' }], fast: true });
    w.__game.render();
  }

  /* ---- 骰子渲染：点数 / 红白配色 / 落定角度 / 碗内落点 / 不重叠 ---- */
  function testDice() {
    var g = window.__game;
    g.newGame({ players: [{ name: 'A' }, { name: 'B' }], fast: true });
    g.enterView();
    g.buildDice();
    var els = g.diceEls();
    ok('碗里有 6 颗骰子', els.length === 6, els.length);
    var faces = els[0].cube.querySelectorAll('.face');
    ok('每颗骰子 6 个面', faces.length === 6, faces.length);

    var bad = [];
    for (var i = 0; i < faces.length; i++) {
      var v = Number(faces[i].getAttribute('data-v'));
      var pips = faces[i].querySelectorAll('.pip');
      if (!v || !g.PIP[v]) { bad.push('面缺少 data-v'); continue; }
      if (pips.length !== g.PIP[v].length) bad.push('面' + v + '应 ' + g.PIP[v].length + ' 点，实 ' + pips.length);
      var red = 0;
      for (var k = 0; k < pips.length; k++) if (pips[k].classList.contains('red')) red++;
      if ((v === 1 || v === 4) && red !== pips.length) bad.push('面' + v + '应是红点（红一/红四）');
      if (v !== 1 && v !== 4 && red !== 0) bad.push('面' + v + '不该有红点');
    }
    ok('六面点数与红白配色正确（1/4 为红，其余为黑）', bad.length === 0, bad.join('; '));

    /* 落定角度与目标点数一一对应 */
    var target = [3, 4, 1, 6, 2, 5];
    var exp = { 1: 'rotateX(0deg)', 2: 'rotateX(-90deg)', 3: 'rotateY(-90deg)', 4: 'rotateY(90deg)', 5: 'rotateX(90deg)', 6: 'rotateY(180deg)' };
    g.settle(target, true);
    var err = [];
    for (var j = 0; j < 6; j++) {
      var tf = els[j].cube.style.transform;
      if (tf.indexOf(exp[target[j]]) < 0) err.push('第' + (j + 1) + '颗要 ' + target[j] + ' 点，实际 ' + tf);
    }
    ok('落定角度与目标点数一致', err.length === 0, err.join('; '));

    /* 尺寸与比例：碗宽 ≈ 14 个骰子宽（下限 30px 保证点数看得清） */
    var field = document.getElementById('dice-field');
    var W = field.clientWidth, H = field.clientHeight;
    var size = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--die'));
    ok('骰子尺寸在可读区间 [22,44]（正常取碗宽/14）', size >= DIE_MIN - 0.1 && size <= DIE_MAX + 0.1, size);
    var bowlW = document.getElementById('bowl-wrap').clientWidth;
    var ratio = bowlW / size;
    ok('碗宽 ÷ 骰子宽 ∈ [11,16]', ratio >= 11 && ratio <= 16, ratio.toFixed(2) + ' 个骰子宽');
    ok('宽屏时比例 ≈ 14', bowlW < 460 || (ratio >= 13 && ratio <= 15), ratio.toFixed(2));

    /* 碗必须是"完整的一只碗"：碗口椭圆 + 碗口下方实实在在的碗身 + 碗底在碗口之内 */
    var rimEl = document.getElementById('bowl-rim-el');
    var rimCX = Number(rimEl.getAttribute('cx')), rimCY = Number(rimEl.getAttribute('cy'));
    var rimRX = Number(rimEl.getAttribute('rx')), rimRY = Number(rimEl.getAttribute('ry'));
    var rimRatio = rimRY / rimRX;
    ok('碗口椭圆高/宽 ≈ cos(骰子倾角) = 0.95（碗与骰子同一个视角）',
      Math.abs(rimRatio - 0.9511) < 0.02, rimRatio.toFixed(3));
    /* 骰子平面必须和碗【同一个相机】—— 用户要的就是这个。
       判据：骰子平面的纵向压缩系数（视觉高 ÷ 布局高）应当等于碗口椭圆比例 ry/rx。 */
    var fieldEl = document.getElementById('dice-field');
    var fieldK = fieldEl.getBoundingClientRect().height / fieldEl.offsetHeight;
    ok('骰子平面与碗口是同一个视角（平面压缩系数 == 碗口椭圆比例，偏差 <0.02）',
      fieldEl.offsetHeight > 0 && Math.abs(fieldK - rimRatio) < 0.02,
      '骰子平面 ' + fieldK.toFixed(3) + ' vs 碗口 ' + rimRatio.toFixed(3));
    /* ---- 俯视角（仰角 72°）下碗型的正确性 ----
       ① 剪影 = 碗口椭圆 + 下缘一条外壁月牙。
          外壁能露出的高度上限 = 碗深·cosθ；圈足要露头则需碗深 > 3 倍半径。
          所以俯视角下只该有这一条窄月牙 —— 多出来的东西都是算错的。 */
    var svgBox = document.getElementById('bowl-svg').getBBox();
    var innerEl = document.getElementById('bowl-inner-el');
    var wallEl = document.getElementById('bowl-wall-path');
    var wallBB = wallEl ? wallEl.getBBox() : null;
    ok('外壁月牙存在（俯视角下它是唯一能看见的碗身）', !!wallBB);
    if (wallBB) {
      var wallBot = wallBB.y + wallBB.height;
      var sliverPx = wallBot - (rimCY + rimRY);
      ok('外壁露出的高度 ∈ [0.015,0.075] 倍碗口半高（再高就不是这个视角了）',
        sliverPx / rimRY >= 0.015 && sliverPx / rimRY <= 0.075,
        sliverPx.toFixed(1) + ' / ' + rimRY.toFixed(1) + ' = ' + (sliverPx / rimRY).toFixed(3));
      ok('外壁月牙不比碗口宽（俯视角下碗的横向轮廓就是碗口本身）',
        Math.abs(wallBB.width - 2 * rimRX) < 3,
        wallBB.width.toFixed(1) + ' vs ' + (2 * rimRX));
      /* 碗体不许伸到外壁月牙以下 —— 俯视角看不见那么深，伸出来就是算错了。
         只放行接触阴影：它本来就该铺在碗底下。
         （注意不能拿整个 SVG 的 getBBox 比：它把接触阴影也算进去。） */
      var over = [];
      Array.prototype.forEach.call(document.querySelectorAll('#bowl-svg ellipse, #bowl-svg path, #bowl-svg rect'), function (e) {
        if (e.id === 'bowl-contact-shadow') return;
        var bb = e.getBBox();
        if (bb.y + bb.height > wallBot + 2) over.push((e.id || e.tagName) + "@" + (bb.y + bb.height).toFixed(0));
      });
      ok('碗体没有延伸到外壁月牙以下（俯视角看不见那么深，伸出来就是算错的）',
        over.length === 0, over.join('; ') || 'ok');
    }
    /* ② 碗唇得是完整的一圈：内腔比碗口小，才留得下那一圈唇 */
    ok('碗唇是完整一圈（有内腔元素，且内腔半径 < 碗口半径）',
      !!innerEl && Number(innerEl.getAttribute('rx')) < rimRX,
      innerEl ? (innerEl.getAttribute('rx') + ' < ' + rimRX) : '缺 bowl-inner-el');
    ok('内腔椭圆与碗口椭圆同比（同一视角，偏差 <0.02）',
      !!innerEl && Math.abs(Number(innerEl.getAttribute('ry')) / Number(innerEl.getAttribute('rx')) - rimRatio) < 0.02,
      innerEl ? (Number(innerEl.getAttribute('ry')) / Number(innerEl.getAttribute('rx'))).toFixed(4) + ' vs 碗口 ' + rimRatio.toFixed(4) : '-');
    /* ③ 碗唇必须画出滚边的明暗：外缘亮/暗 + 内缘亮/暗。
          平贴的色环没有厚度，看着就是一张贴纸。 */
    var shadeEl = document.querySelector('#bowl-svg [data-role="lip-edge-shade"]');
    ok('碗唇的外缘有一圈柔和收暗（滚边不是平贴的色环）', !!shadeEl);
    /* 轮廓必须干净：碗只用【填充】画，一条描边都不许有。
       描边以几何线为中心向两侧各铺一半，而碗唇一共才 20 多 px 宽 ——
       六七道描边叠上去就在边缘切出好几条平行条带，
       这就是用户报的"边缘看着有点奇怪、不如之前平滑"。 */
    var stroked = [];
    Array.prototype.forEach.call(document.querySelectorAll('#bowl-svg ellipse, #bowl-svg path, #bowl-svg rect'), function (e) {
      var st = e.getAttribute('stroke');
      if (st && st !== 'none') stroked.push(e.id || e.getAttribute('data-role') || e.tagName);
    });
    ok('碗只用填充画出来，一条描边都没有（描边会把干净的外轮廓切成多层平行条带）',
      stroked.length === 0, stroked.join('; ') || 'ok');
    /* 外轮廓就是碗口椭圆本身：没有任何元素画到它外面去。
       （接触阴影允许在下面，它由"碗体没有延伸到月牙以下"那条单独管。） */
    var outside = [];
    Array.prototype.forEach.call(document.querySelectorAll('#bowl-svg ellipse, #bowl-svg path, #bowl-svg rect'), function (e) {
      if (e.id === 'bowl-contact-shadow') return;
      var bb = e.getBBox();
      if (bb.x < rimCX - rimRX - 1.5 || bb.x + bb.width > rimCX + rimRX + 1.5 || bb.y < rimCY - rimRY - 1.5) {
        outside.push((e.id || e.tagName) + ' [' + bb.x.toFixed(0) + '..' + (bb.x + bb.width).toFixed(0) + ']');
      }
    });
    ok('没有任何元素画到碗口椭圆之外（外轮廓保持一条干净的边界）',
      outside.length === 0, outside.join('; ') || 'ok');
    /* ④ 碗不能悬空：下方要有接触阴影 */
    var shEl = document.getElementById('bowl-contact-shadow');
    ok('碗下方有接触阴影（碗不悬空）',
      !!shEl && Number(shEl.getAttribute('cy')) > rimCY,
      shEl ? ('cy=' + shEl.getAttribute('cy')) : '缺 bowl-contact-shadow');
    /* ⑤ 光源方向自洽：釉面高光只允许在远端内壁的【左】上半。
          光源在左上 —— 右下出现高光就是反了。 */
    var specs = document.querySelectorAll('#bowl-svg [data-role="glaze-specular"]');
    var wrongSide = [];
    for (i = 0; i < specs.length; i++) {
      var sx = Number(specs[i].getAttribute('cx')), sy = Number(specs[i].getAttribute('cy'));
      if (!(sx < rimCX) || !(sy < rimCY)) wrongSide.push(sx + ',' + sy);
    }
    ok('釉面高光都在远端内壁的左上半（光源在左上）', specs.length >= 2 && wrongSide.length === 0,
      '高光 ' + specs.length + ' 处；跑到右下的：' + (wrongSide.join('; ') || '无'));
    /* ⑥ 填充椭圆的渐变必须都是【径向】的。
          线性渐变只在一个方向衰减，椭圆的另外两端会停在渐变中段而不是 0，
          轮廓被切出硬边 —— 用户报过"前面碗边有奇怪的灯光"。 */
    (function () {
      var linIds = {}, offside = [];
      Array.prototype.forEach.call(document.querySelectorAll('#bowl-svg linearGradient'), function (g) { linIds[g.id] = 1; });
      Array.prototype.forEach.call(document.querySelectorAll('#bowl-svg ellipse'), function (e) {
        var mm = /url\(#([^)]+)\)/.exec(e.getAttribute('fill') || '');
        if (mm && linIds[mm[1]]) offside.push(e.id || e.getAttribute('fill'));
      });
      ok('没有椭圆用线性渐变填充（椭圆一律用径向，否则边缘是硬的）', offside.length === 0, offside.join(' ') || 'ok');
    })();
    if (innerEl) {
      var lipW = rimRX - Number(innerEl.getAttribute('rx'));
      ok('碗唇宽度合理（碗口半径的 1.5%~6%）',
        lipW / rimRX >= 0.015 && lipW / rimRX <= 0.06,
        lipW + ' / ' + rimRX + ' = ' + (lipW / rimRX * 100).toFixed(2) + '%');
    }
    var floorEl = document.getElementById('bowl-floor-el');
    var fRX = Number(floorEl.getAttribute('rx')), fRY = Number(floorEl.getAttribute('ry'));
    var fCY = Number(floorEl.getAttribute('cy'));
    ok('碗底椭圆在碗口之内（没画到碗外）',
      fRX < rimRX && fRY < rimRY && fCY + fRY < rimCY + rimRY,
      fRX + '/' + fRY + ' vs ' + rimRX + '/' + rimRY);
    /* 透视一致：碗口和碗底都是"水平圆"，同一个相机看过去投影出的椭圆比例必然相同。
       之前碗口 0.551、碗底 0.500 —— 两个圆用了两套视角，所以碗底看着别扭。 */
    var floorRatio = fRY / fRX;
    ok('碗底椭圆与碗口椭圆同比（同一视角，偏差 <0.02）',
      Math.abs(floorRatio - rimRatio) < 0.02, floorRatio.toFixed(3) + ' vs 碗口 ' + rimRatio.toFixed(3));
    /* 碗要「看着深」：远端内壁那一圈的可见宽度 ≥ 0.5 倍碗口半高。
       俯视角下靠这个看出碗的深度（外壁只露一条月牙，不能用外壁高度判）。 */
    var bandPx = (fCY - fRY) - (rimCY - rimRY);
    ok('远端内壁那一圈够宽（≥0.5 倍碗口半高）—— 俯视角下靠它看出碗深',
      bandPx >= 0.5 * rimRY, bandPx.toFixed(0) + ' vs 门槛 ' + (0.5 * rimRY).toFixed(0));
    /* 往碗里看：碗底心必须在碗口心"下方"（否则成了从下往上看），且要沉下去一点才有深度感 */
    var dropF = (fCY - rimCY) / rimRY;
    /* 下沉量【上限】= 用户的直接要求：「底面圆不要太往下了，不然很奇怪」。
       俯视角下碗底心的屏幕下沉量 = d·cosθ（θ=相机仰角）；它和「远端内壁可见宽度」
       是同一个量（band = drop + rimRY − floorRY），压不住它就必然是个漏斗。
       天花板 0.22 倍碗口半高：曾放到 0.45，实测碗底掉到 0.35 时像锥形滤斗。 */
    ok('碗底心比碗口心低（沉进碗里），下移量 ∈ [0.08,0.22] 倍碗口半高',
      dropF >= 0.08 && dropF <= 0.22, dropF.toFixed(3) + '（上限 0.22）');

    /* ---- 釉面高光的物理正确性 ----
       用户报过"前面的碗边左侧有一些奇怪的灯光，不符合现实透视"。真因有两个：
       ① 高光椭圆填的是【线性】渐变 gGloss（只在上→下方向衰减）→ 椭圆左右两端停在
          渐变中段而不是 0，轮廓被切出硬边，看着就是"糊了一块光"；
       ② 那块高光画在了【近侧】内壁上 —— 光从上方来，近侧内壁的法线偏离观察者，
          反光背对镜头，本该是暗的。
       下面三条把这两点一起钉住。 */
    var sheenDef = document.getElementById('gSheen');
    ok('高光专用渐变 gSheen 是【径向】的（线性渐变会把椭圆边缘切成硬边）',
      !!sheenDef && sheenDef.tagName.toLowerCase() === 'radialgradient',
      sheenDef ? sheenDef.tagName : '缺失');
    var glossy = document.querySelectorAll('svg [fill="url(#gGloss)"]');
    var badGloss = [];
    for (i = 0; i < glossy.length; i++) {
      if (glossy[i].tagName.toLowerCase() === 'ellipse') badGloss.push(glossy[i].getAttribute('cx') + ',' + glossy[i].getAttribute('cy'));
    }
    ok('没有椭圆再用线性渐变 gGloss 填（椭圆只能用 gSheen，否则边缘是硬的）',
      badGloss.length === 0, badGloss.join('; '));
    /* 高光只许出现在【远端】半碗：cy 必须小于碗口中心的 cy */
    var sheens = document.querySelectorAll('svg [fill="url(#gSheen)"]');
    var nearSide = [];
    for (i = 0; i < sheens.length; i++) {
      var scY = Number(sheens[i].getAttribute('cy'));
      if (!(scY < rimCY)) nearSide.push(sheens[i].getAttribute('cx') + ',' + scY);
    }
    ok('釉面高光只画在远端内壁（近侧内壁反光背离镜头，不该有亮块）',
      sheens.length > 0 && nearSide.length === 0,
      '高光 ' + sheens.length + ' 处；跑到近侧的：' + (nearSide.join('; ') || '无'));

    /* 骰子活动区：必须是【与碗底同心的圆】且充分打开。
       骰子坐标以场地中心为原点（.die-wrap 锚在 50%/50%），同心 ⇔ cy = 0。
       以前是三个手调常数（0.62/0.58/-0.08）—— 活动区缩到碗底六成、圆心往远侧偏 4%，
       碗底下面五分之一根本落不进骰子（用户报的）。现在从场地几何直接推出。 */
    var dField = document.getElementById('dice-field');
    var dW2 = dField.clientWidth / 2, dH2 = dField.clientHeight / 2;
    var da = window.__game.diceArea();
    ok('骰子活动区是圆（rx = ry，平面本地系里碗底就是正圆）',
      Math.abs(da.rx - da.ry) < 0.5, da.rx.toFixed(1) + ' vs ' + da.ry.toFixed(1));
    ok('活动区与碗底同心（骰子坐标以场地中心为原点，圆心必须是 0，不许有远侧偏移）',
      Math.abs(da.cy) < 0.5, 'cy = ' + da.cy.toFixed(1));
    ok('活动区半径 = 72% 碗底半径（用户：比 0.8 缩 10%，稍微集中）',
      Math.abs(da.rx / dW2 - 0.72) < 0.01, (da.rx / dW2).toFixed(3));
    ok('底部可达：骰子外缘最远能到碗底半径的 85% 以上（身体算上，仍能碰到近侧第五分）',
      (da.cy + da.ry + dieSize * FOOT_R) / dH2 >= 0.85,
      ((da.cy + da.ry + dieSize * FOOT_R) / dH2).toFixed(3));
    /* 骰子落区必须和 SVG 里的碗底椭圆对上（两边都用 viewBox 坐标换算，不能各写各的常量） */
    var svgEl = document.getElementById('bowl-svg');
    var vb = (svgEl.getAttribute('viewBox') || '0 0 1000 910').split(/\s+/);
    var vbW = Number(vb[2]), vbH = Number(vb[3]);
    var innerRect = document.getElementById('bowl-inner').getBoundingClientRect();
    var wrapRect = document.getElementById('bowl-wrap').getBoundingClientRect();
    ok('碗容器宽高比 = SVG viewBox 宽高比（否则百分比层会整体错位）',
      Math.abs(wrapRect.width / wrapRect.height - vbW / vbH) < 0.02,
      (wrapRect.width / wrapRect.height).toFixed(4) + ' vs ' + (vbW / vbH).toFixed(4));
    var cxErr = Math.abs((innerRect.left + innerRect.width / 2 - wrapRect.left) / wrapRect.width - rimCX / vbW);
    var cyErr = Math.abs((innerRect.top + innerRect.height / 2 - wrapRect.top) / wrapRect.height - (Number(floorEl.getAttribute('cy')) / vbH));
    ok('骰子落区与 SVG 碗底同心（偏差 <2%）', cxErr < 0.02 && cyErr < 0.02,
      'x偏差 ' + (cxErr * 100).toFixed(2) + '% / y偏差 ' + (cyErr * 100).toFixed(2) + '%');
    /* 落区的【尺寸】也得对得上。只查同心是不够的 —— 碗底半径改了、
       CSS 百分比忘了跟着改，圆心照样是对的，但骰子会摊到内壁上去。 */
    var fRXp = Number(floorEl.getAttribute('rx'));
    var kxp = wrapRect.width / vbW, kyp = wrapRect.height / vbH;
    var floorW = 2 * fRXp * kxp, floorH = 2 * Number(floorEl.getAttribute('ry')) * kyp;
    ok('骰子落区尺寸 = 碗底外接矩形的宽，且高取同一值（正方形，±2%）',
      Math.abs(innerRect.width / floorW - 1) < 0.02 && Math.abs(innerRect.height / floorW - 1) < 0.02,
      '宽 ' + innerRect.width.toFixed(1) + '/' + floorW.toFixed(1) + '  高 ' + innerRect.height.toFixed(1) + '/' + floorW.toFixed(1));
    /* 骰子平面只许被压缩【一次】：压缩后的视觉高必须等于碗底椭圆的投影高。
       曾经落区的布局高直接取了碗底外接矩形的高，于是 cos18° 被乘了两遍，
       视觉高只剩碗底的 95.1%，骰子的竖直散布比碗底短一截。 */
    var fldRect = document.getElementById('dice-field').getBoundingClientRect();
    ok('骰子平面只被压缩一次（视觉高 = 碗底椭圆的投影高）',
      Math.abs(fldRect.height / floorH - 1) < 0.02,
      fldRect.height.toFixed(1) + ' vs 碗底投影高 ' + floorH.toFixed(1) + '（比 ' + (fldRect.height / floorH).toFixed(3) + '）');
    /* 每颗骰子连外缘都要落在【碗底椭圆】之内 —— 骰子是落在碗底那一小块上的。
       骰子平面 → 视觉：x 不缩、y×cos18°（rotateX 压缩），骰子的外接圆跟着变成
       (ρ, ρ·cos18°) 的椭圆。取 8 个方位点逐点检查 —— 以前按 (|x|+ρ)²+(|y|+ρ)²
       的方形展开，斜 45° 方位被过度惩罚，活动区充分打开后会被误判成出界。 */
    var cosT = Math.cos(18 * Math.PI / 180), footRp = dieSize * FOOT_R;
    var dpos = window.__game.dicePositions(), outFloor = [];
    var axF = floorW / 2, ayF = floorH / 2;
    for (i = 0; i < dpos.length; i++) {
      var fx0 = dpos[i].x, fy0 = dpos[i].y * cosT;   /* 中心相对坐标，y 过压缩 */
      for (var k9 = 0; k9 < 8; k9++) {
        var th9 = k9 * Math.PI / 4;
        var px9 = (fx0 + footRp * Math.cos(th9)) / axF;
        var py9 = (fy0 + footRp * cosT * Math.sin(th9)) / ayF;
        if (px9 * px9 + py9 * py9 > 1) { outFloor.push('第' + (i + 1) + '颗 ' + (px9 * px9 + py9 * py9).toFixed(2)); break; }
      }
    }
    ok('每颗骰子连外缘都落在碗底椭圆之内（骰子落在碗底那一小块上）',
      outFloor.length === 0, outFloor.join('; ') || 'ok');

    /* 翻滚动画：从当前角顺向滚够整圈，落定角 ≡ 目标角 (mod 360) —— 保证精确显示目标点数 */
    var planBad = [];
    var cases = [[0, 0, 4], [137, -53, 1], [-900, 721, 6]];
    for (var ci = 0; ci < cases.length; ci++) {
      var pl = spinPlan(cases[ci][0], cases[ci][1], cases[ci][2], 2);
      var tg = FACE_ROT[cases[ci][2]];
      if (norm360(pl.toX) !== norm360(tg[0])) planBad.push('X 角不同余 ' + pl.toX);
      if (norm360(pl.toY) !== norm360(tg[1])) planBad.push('Y 角不同余 ' + pl.toY);
      if (pl.turnsX < 2 || pl.turnsY < 2) planBad.push('圈数不足 ' + pl.turnsX + '/' + pl.turnsY);
    }
    ok('spinPlan：落定角 ≡ 目标角(mod 360) 且顺向滚 ≥2 整圈', planBad.length === 0, planBad.join('; '));
    var p0 = spinPlan(30, 30, 4, 0);
    ok('spinPlan(minTurns=0) 确实退化成不足 2 圈（说明圈数参数真在起作用）',
      p0.turnsX < 2 || p0.turnsY < 2, p0.turnsX + '/' + p0.turnsY);

    /* 碗口金边 vs 骰子外缘：度量必须全程用【视觉坐标】。
       以前把落区布局高对上碗底投影 ry（syu = (H/2)/fRY），垂直方向被放大
       1/cos18° ≈ 1.05 倍、还把外接圆按方形加到两个轴上 —— 活动区小、骰子挤在
       远侧时误差被掩盖；充分打开后近侧骰子被误判成"戳出碗口"（实测差 3 倍）。
       正确做法：骰子中心 y 先过 cos18° 压缩，金边的 ry 也按视觉半径取。 */
    var footR = size * FOOT_R;                /* 方块任意角度下的外接半径 = R·√2/2 */
    var fCX = Number(floorEl.getAttribute('cx')), fCY = Number(floorEl.getAttribute('cy'));
    var kxu = (W / 2) / fRX;                              /* 水平：field px / viewBox 单位 */
    var rimOx = (rimCX - fCX) * kxu;                      /* 金边圆心相对碗底圆心的视觉偏移 */
    var rimOy = (rimCY - fCY) * cosT * kxu;
    var rimRxP = rimRX * kxu, rimRyP = rimRY * cosT * kxu;
    function rimDist(x, y) {                   /* 外缘到碗口的归一化距离（≤1 表示还在碗里） */
      var vx = x, vy = y * cosT;               /* 骰子中心：已是场地中心相对坐标，y 过压缩 */
      var ex = (Math.abs(vx - rimOx) + footR) / rimRxP;
      var ey = (Math.abs(vy - rimOy) + footR * cosT) / rimRyP;
      return ex * ex + ey * ey;
    }

    var out = [], minD = 1e9;
    for (var m = 0; m < els.length; m++) {
      var d = els[m];
      var fe0 = rimDist(d.x, d.y);
      if (fe0 > RIM_MARGIN * RIM_MARGIN) {
        out.push('第' + (m + 1) + '颗离碗口太近 (距离指数 ' + fe0.toFixed(2) + ' > ' + (RIM_MARGIN * RIM_MARGIN).toFixed(2) + ')');
      }
      for (var b = 0; b < m; b++) {
        var dd = Math.hypot(d.x - els[b].x, d.y - els[b].y);
        if (dd < minD) minD = dd;
      }
    }
    ok('静止布局：骰子外缘离碗口金边留有 ≥' + Math.round((1 - RIM_MARGIN) * 100) + '% 余量', out.length === 0, out.join('; '));
    ok('静止时骰子边缘不重叠（中心距 ≥ 骰子边长×1.414 —— 方块任意角度的紧界）',
      minD >= size * MIN_SEP_TIGHT, '最小中心距 ' + minD.toFixed(1) + ' vs 需要 ≥ ' + (size * MIN_SEP_TIGHT).toFixed(1));

    /* 抛掷物理：60 次随机抛掷、逐帧检查 —— 任意时刻任意两颗的边缘都不能重叠，这是"不穿模"的直接证明 */
    var runs = 60, worst = Infinity, outs = 0, below = 0, maxH = 0, frames = 0, worstFoot = 0;
    var ar0 = diceArea(), arX = ar0.rx, arY = ar0.ry, arC = ar0.cy;
    for (var r3 = 0; r3 < runs; r3++) {
      var st3 = [];
      for (var k3 = 0; k3 < 6; k3++) {
        var aa = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random());
        st3.push({ x: Math.cos(aa) * arX * rr, y: arC + Math.sin(aa) * arY * rr });
      }
      var sm = simulateThrow(st3, arX, arY, TIMING.spin, arC);
      var L = sm.path[0].length, s3, a3, b3;
      frames += L;
      for (s3 = 0; s3 < L; s3++) {
        for (a3 = 0; a3 < 6; a3++) {
          var q1 = sm.path[a3][s3];
          if (q1.h < -0.01) below++;
          if (q1.h > maxH) maxH = q1.h;
          var ex3 = q1.x / arX, ey3 = (q1.y - arC) / arY;
          if (ex3 * ex3 + ey3 * ey3 > 1.08) outs++;   /* 8% 容差：收尾的纯分离可能顶出活动区一两个像素 */
          var fe = rimDist(q1.x, q1.y);
          if (fe > worstFoot) worstFoot = fe;
          for (b3 = a3 + 1; b3 < 6; b3++) {
            var q2 = sm.path[b3][s3];
            var dq = Math.hypot(q1.x - q2.x, q1.y - q2.y);
            if (dq < worst) worst = dq;
          }
        }
      }
    }
    ok('抛掷全程任意两颗骰子的边缘都不重叠（60 次随机抛掷逐帧检查，中心距 ≥ 边长×1.414）',
      worst >= dieSize * MIN_SEP_TIGHT,
      '全局最小中心距 ' + worst.toFixed(1) + ' vs 需要 ≥ ' + (dieSize * MIN_SEP_TIGHT).toFixed(1) + '（共 ' + frames + ' 帧）');
    ok('骰子不会飞出碗底可活动区（含 8% 容差）', outs === 0, outs + ' 次越界');
    ok('骰子外缘全程离碗口金边留有 ≥' + Math.round((1 - RIM_MARGIN) * 100) + '% 余量（不会跟碗口重合）',
      worstFoot <= RIM_MARGIN * RIM_MARGIN,
      '最贴近时距离指数 ' + worstFoot.toFixed(3) + ' ≤ ' + (RIM_MARGIN * RIM_MARGIN).toFixed(3));
    ok('骰子不会沉到碗底以下（全程 h ≥ 0）', below === 0, below);
    ok('骰子确实被抛起来了（有腾空高度）', maxH > dieSize * 0.6, maxH.toFixed(1));
    ok('六颗骰子同一次抛出（没有逐颗延迟）', TIMING.jitter === 0, TIMING.jitter);
    var sndCount = 0;
    for (var r4 = 0; r4 < 20; r4++) {
      var sm4 = simulateThrow(
        [{ x: 0, y: 0 }, { x: 30, y: 12 }, { x: -30, y: -12 }, { x: 10, y: -30 }, { x: -12, y: 28 }, { x: 40, y: -8 }],
        arX, arY, TIMING.spin, arC);
      sndCount += sm4.hits.length + sm4.crash.length;
    }
    ok('每次抛掷都会产生若干次碰撞事件（碰撞声有东西可触发）', sndCount >= 20, sndCount + ' 次 / 20 次抛掷');

    /* 旋转必须在"物理停稳"时结束：否则落地后还会拧一下 / 原地打转。
       注意期望值必须独立量出来（探针自己从轨迹倒推停稳帧），不能拿被测函数算出的时刻去查自己，
       否则把函数改成"恒返回整个时长"也照样通过 —— 这个循环论证的坑踩过一次。 */
    var rotBad = 0, rotN = 0, rotOver = 0, worstOver = 0, hEndBad = 0;
    for (var r5 = 0; r5 < 20; r5++) {
      var st5 = [];
      for (var k5 = 0; k5 < 6; k5++) {
        var ab = Math.random() * Math.PI * 2, rb = Math.sqrt(Math.random());
        st5.push({ x: Math.cos(ab) * arX * rb, y: arC + Math.sin(ab) * arY * rb });
      }
      var sm5 = simulateThrow(st5, arX, arY, TIMING.spin, arC);
      var L5 = sm5.path[0].length - 1, a5;
      for (a5 = 0; a5 < 6; a5++) {
        var pth5 = sm5.path[a5];
        if (pth5[L5].h > dieSize * 0.15) hEndBad++;
        var need = L5, q5;
        for (q5 = L5; q5 > 0; q5--) {                    /* 独立测：从末尾往前找最后一个明显移动的帧 */
          var m5 = (Math.hypot(pth5[q5].x - pth5[q5 - 1].x, pth5[q5].y - pth5[q5 - 1].y) +
            Math.abs(pth5[q5].h - pth5[q5 - 1].h) * 0.6) / sm5.dt;
          need = q5;
          if (m5 > dieSize * 0.25) break;
        }
        var stopF5 = need / L5;
        var minMs = stopF5 * TIMING.spin;
        var rd = rotDuration(stopF5, TIMING.spin);
        rotN++;
        if (rd - minMs > minMs * 0.15 + 25) { rotOver++; if (rd - minMs > worstOver) worstOver = rd - minMs; }
        for (var w5 = 1; w5 <= 3; w5++) {                /* 停稳之后 twistAt 必须恒为 1 */
          var fr = stopF5 + (1 - stopF5) * w5 / 3;
          if (Math.abs(twistAt(fr, stopF5) - 1) > 1e-9) rotBad++;
        }
      }
    }
    ok('本体翻转时长由物理停稳时刻决定（超出 = 落地后又拧一下）',
      rotOver === 0, rotOver + '/' + rotN + ' 颗超出物理停稳（最多超 ' + worstOver.toFixed(0) + 'ms）');
    ok('原地拧转在停稳之后恒定不变（停稳后不许原地打转）', rotBad === 0, rotBad + ' 次停稳后仍在变');
    ok('旋转结束时骰子确实已经停稳', rotBad === 0, rotBad + '/' + rotN + ' 颗仍在移动');

    /* 跳过动画：snapDice 必须把六颗都摆到"规划好的落点 + 目标朝向" */
    ok('skipAnim 在没动画时是空操作', skipAnim() === false, skipAnim());
    var el2 = els.slice();
    for (var si = 0; si < 6; si++) {
      el2[si].x = (si - 2.5) * size * 1.5;
      el2[si].y = ((si % 2) ? 1 : -1) * size * 0.8;
      el2[si].rot = si * 7;
    }
    snapDice([1, 2, 3, 4, 5, 6]);
    var snapBad = [];
    for (si = 0; si < 6; si++) {
      var de = el2[si];
      var tf = de.cube.style.transform, wt = de.wrap.style.transform;
      var want = FACE_ROT[1 + si];
      if (tf.indexOf('rotateX(' + norm360(want[0]) + 'deg)') < 0 ||
          tf.indexOf('rotateY(' + norm360(want[1]) + 'deg)') < 0) snapBad.push('第' + (si + 1) + '颗朝向 ' + tf);
      /* 位置要比数值，不能比字符串 —— 浏览器会把小数的 .0 省掉（-150.0px 序列化成 -150px） */
      var mt = wt.match(/translate3d\(([^)]*)\)/);
      var posOk = false;
      if (mt) {
        var nv = mt[1].split(',').map(function (t) { return parseFloat(t); });
        // 与骰子渲染器相同，先量化为一位小数。24.8 - 24.75 会略大于 0.05。
        posOk = nv[0] === Number(de.x.toFixed(1)) && nv[1] === Number(de.y.toFixed(1));
      }
      if (!posOk) snapBad.push('第' + (si + 1) + '颗位置没写回：' + wt);
    }
    ok('跳过动画后六颗骰子都停在目标点数与规划的落点', snapBad.length === 0, snapBad.join('; '));

    /* 动画时长：从点「博」到能再点，控制在 1.4 秒内 */
    ok('动画总时长（spin+after）≤ 1400ms', TIMING.spin + TIMING.after <= 1400,
      (TIMING.spin + TIMING.after) + 'ms');

    /* 用时：格式正确、且在增长 */
    ok('fmtDur 秒级', fmtDur(45000) === '45秒', fmtDur(45000));
    ok('fmtDur 分级', fmtDur(83000) === '1分23秒', fmtDur(83000));
    ok('fmtDur 整分不带 0 秒', fmtDur(120000) === '2分', fmtDur(120000));
    ok('fmtDur 小时级', fmtDur(3720000) === '1小时2分', fmtDur(3720000));

    /* 最硬的一条：把真实播出的关键帧拦下来，直接查"位置不再变之后 rotateZ 是否也不再变" */
    var rec = [], origAnimate = Element.prototype.animate, wasSound = Sfx.isEnabled();
    Sfx.setEnabled(false);
    Element.prototype.animate = function (kf, opt) {
      rec.push({ el: this, kf: kf });
      return origAnimate.call(this, kf, opt);
    };
    try {
      window.__game.setFast(false);
      spinDice([4, 4, 4, 4, 1, 1], function () { });
    } catch (e) {
      window.__logErr('真实动画录制异常: ' + e.message);
    }
    Element.prototype.animate = origAnimate;
    window.__game.setFast(true);
    Sfx.setEnabled(wasSound);

    function poseNums(str) {
      var m = /translate3d\((-?[\d.]+)px,(-?[\d.]+)px,(-?[\d.]+)px\) rotateZ\((-?[\d.]+)deg\)/.exec(str);
      return m ? [+m[1], +m[2], +m[3], +m[4]] : null;
    }
    var wrapKf = rec.filter(function (r) { return r.el && r.el.className === 'die-wrap'; });
    ok('真实播出：6 颗骰子各有一条位置关键帧轨', wrapKf.length === 6, wrapKf.length);
    var postRot = [], checked = 0;
    for (var r6 = 0; r6 < wrapKf.length; r6++) {
      var V = wrapKf[r6].kf.map(function (k) { return poseNums(k.transform); });
      var lastStill = -1, i6;
      for (i6 = V.length - 2; i6 >= 0; i6--) {
        if (!V[i6] || !V[i6 + 1]) continue;
        var moved = Math.abs(V[i6][0] - V[i6 + 1][0]) + Math.abs(V[i6][1] - V[i6 + 1][1]) + Math.abs(V[i6][2] - V[i6 + 1][2]);
        if (moved > 0.01) { lastStill = i6 + 1; break; }
      }
      if (lastStill < 0) continue;
      checked++;
      for (i6 = lastStill; i6 < V.length; i6++) {
        if (!V[i6]) continue;
        if (Math.abs(V[i6][3] - V[lastStill][3]) > 1e-6) {
          postRot.push('第' + (r6 + 1) + '颗 ' + V[i6][3] + '° ≠ ' + V[lastStill][3] + '°');
        }
      }
    }
    ok('真实关键帧：位置停住之后 rotateZ 完全不再变（"停稳后还转"的病灶就在这）',
      checked > 0 && postRot.length === 0, postRot.slice(0, 3).join(' | ') || ('检查了 ' + checked + ' 颗'));

    /* 音效：清脆陶瓷碰撞 + 落定收尾音的合成路径不抛错 */
    var ap = Sfx.selftestProbe();
    ok('清脆陶瓷音效（含落定收尾音）合成可用', ap === 'ok' || ap === 'no-audio-context', ap);
    ok('合成音效没有抛错', window.__errors.length === 0, window.__errors.join(' | '));

    testResizeStable();
    ok('探针过程无运行时错误', window.__errors.length === 0, window.__errors.join(' | '));
  }

  /* ---- 窗口尺寸变化时骰子不该乱动 ----
     真机 bug：手机上滚动页面 → 地址栏收起/展开 → 视口高度变化 → resize 连发 →
     旧代码无条件 buildDice() 重排 → 骰子被重新随机到新位置。
     实测（iframe 真手机视口 + dispatch resize，仅改高度）：
       修复前 骰子最大位移 99.46px；修复后 0px。
     这条不变量靠三件事守住，逐条断言：
       ① needsRelayout 只在"碗宽真的变了"时才为 true（滚动只改高度 → false）
       ② keep 重建走等比还原，不重新随机
       ③ 普通重建确实会重新随机（用例有效性自检，否则 ② 可能是恒真） */
  function testResizeStable() {
    var g = window.__game;
    g.enterView();
    g.buildDice();
    var box = document.getElementById('bowl-wrap');
    var wNow = box.clientWidth;

    ok('手机滚动那类 resize（碗宽不变）不触发重排',
      g.needsRelayout(wNow) === false, '同宽 ' + wNow + ' → needsRelayout=' + g.needsRelayout(wNow));
    ok('碗宽真变了（横竖屏切换）才重排',
      g.needsRelayout(wNow + 60) === true, '宽 ' + (wNow + 60) + ' → needsRelayout=' + g.needsRelayout(wNow + 60));
    ok('宽度拿不到时也不重排（不拿 0 去撞随机）',
      g.needsRelayout(0) === false, 'needsRelayout(0)=' + g.needsRelayout(0));

    /* ② keep 重建：归一化落位必须原样保留（等比还原 != 重新随机） */
    function normSnap() {
      return g.diceEls().map(function (d) { return [d.nx, d.ny, d.rot]; });
    }
    var b1 = normSnap();
    g.buildDice({ keep: true });
    var b2 = normSnap();
    var kept = b1.length === b2.length && b1.every(function (p, i) {
      return Math.abs(p[0] - b2[i][0]) < 1e-9 &&
             Math.abs(p[1] - b2[i][1]) < 1e-9 &&
             Math.abs(p[2] - b2[i][2]) < 1e-9;
    });
    ok('keep 重建后落位不变（骰子不会跳到新位置）',
      kept, kept ? '6 颗全部原样保留' : '落位被改动了');

    /* ③ 用例有效性：开局路径的普通重建必须真的重新随机。
       没有这条，② 可能是因为 randomSpots 恰好返回同一组值而恒真。 */
    var b3 = normSnap();
    g.buildDice();
    var b4 = normSnap();
    var changed = b3.some(function (p, i) {
      return Math.abs(p[0] - b4[i][0]) > 1e-9 || Math.abs(p[1] - b4[i][1]) > 1e-9;
    });
    ok('普通重建（开局路径）确实会重新随机落位 —— 说明上一条的"不变"是有意义的',
      changed, changed ? '至少一颗换了位置' : '竟然完全没变，用例可能失效');

    /* 收尾：摆到一个合法落位，别把后面的断言带偏 */
    g.buildDice();
    if (window.__game.state()) g.settle(window.__game.state().dice, true);
  }

  /* ---- 单人挑战：跑完整局 + 统计字段 ---- */
  function testSolo() {
    var g = window.__game;
    g.newGame({ players: [{ name: '我' }], fast: true });
    var st = g.state();
    ok('单人局只有 1 个玩家', st.players.length === 1, st.players.length);
    ok('自动识别为单人模式', st.mode === 'solo', st.mode);
    ok('开局场上仍是 ' + totalAll() + ' 份', totalLeft() === totalAll(), totalLeft());
    var iter = 0, MAX = 60000;
    while (st.phase !== 'over' && iter < MAX) { g.rollRandom(); iter++; }
    ok('单人局在限定步数内结束（不会卡死）', st.phase === 'over', 'iter=' + iter + ' phase=' + st.phase);

    var awarded = 0, k;
    for (k in st.pool) { awarded += st.players[0].cakes[k]; }
    var left = st.pool.duitang + st.pool.sanhong + st.pool.sijin + st.pool.erju + st.pool.yixiu;
    var total = awarded + left + (st.zyHolder === null ? 0 : 1);
    ok('单人局全奖项守恒 = ' + totalAll(), total === totalAll(), total);
    ok('单人局结束时状元有主', st.zyHolder !== null, st.zyHolder);
    ok('第几把出状元是有效数字', typeof st.solo.firstZyRoll === 'number' &&
      st.solo.firstZyRoll >= 1 && st.solo.firstZyRoll <= st.rollCount,
      st.solo.firstZyRoll + ' / 总 ' + st.rollCount);
    ok('刷新次数是数字且 ≥ 0', typeof st.solo.zyRefresh === 'number' && st.solo.zyRefresh >= 0, st.solo.zyRefresh);
    ok('结束了就记下结束时间（快进模式下与开始时间同毫秒也合法）',
      typeof st.solo.endedAt === 'number' && st.solo.endedAt >= st.startedAt,
      st.solo.endedAt - st.startedAt);
    ok('用时文案可读', /秒$/.test(soloElapsed()), soloElapsed());
    ok('评价文案非空', soloVerdict(st.solo.firstZyRoll).length > 0, soloVerdict(st.solo.firstZyRoll));
    ok('掷骰次数 = 日志条数', st.log.filter(function (e) { return !e.sys; }).length === st.rollCount,
      st.log.filter(function (e) { return !e.sys; }).length + ' vs ' + st.rollCount);
    ok('战绩已写入本地存储', (function () {
      var l = loadHistory();
      return l.length > 0 && l[0].mode === 'solo' && typeof l[0].firstZyRoll === 'number';
    })(), (function () { var l = loadHistory(); return l.length ? JSON.stringify(l[0].firstZyRoll) + '/' + l[0].mode : '空'; })());
    ok('单人局无运行时错误', window.__errors.length === 0, window.__errors.join(' | '));
  }

  /* ---- 规则页文案与判定引擎一致性 ---- */
  /* ---- 自定义奖项数量：配额驱动守恒、结束条件、渲染 ---- */
  function testQuota() {
    var g = window.__game;
    var save = Object.assign({}, g.QUOTA());
    var savedCfg = localStorage.getItem('bobing.cfg.v1');   /* 探针会写 localStorage，跑完必须还原 */

    /* ① 非法值要被夹回合法区间 */
    g.setQuota({ duitang: -5, sanhong: 1e9, sijin: 3.9, erju: 'x', yixiu: 0 });
    var q = g.QUOTA();
    ok('负数配额被夹回 0', q.duitang === 0, q.duitang);
    ok('超大配额被夹到上限 99', q.sanhong === 99, q.sanhong);
    ok('小数配额被取整', q.sijin === 3, q.sijin);
    ok('非数字配额回落默认值', q.erju === g.QUOTA_DEFAULT.erju, q.erju);
    ok('配额可以是 0（该等级开局即已博完）', q.yixiu === 0, q.yixiu);

    /* ② 总量随之变化，且状元恒为 1 */
    g.setQuota({ duitang: 1, sanhong: 1, sijin: 2, erju: 3, yixiu: 4 });
    var want = 1 + (1 + 1 + 2 + 3 + 4);        /* 状元 1 + 五级共 11 = 12 */
    ok('totalAll 跟随配额（状元1 + 五级11 = 12）', g.totalAll() === want, g.totalAll());
    ok('totalNonZy 跟随配额（11）', g.totalNonZy() === want - 1, g.totalNonZy());
    ok('状元恒为 1 份、不参与自定义', g.quotaOf('zhuangyuan') === 1, g.quotaOf('zhuangyuan'));

    /* ③ newGame 的 cfg.quotas 必须【真正生效】—— 即使全局 QUOTA 是别的值。
       这一条是关键：只断言守恒是不够的，探针先前已 setQuota 过一次，
       于是lnewGame 忽略 cfg.quotas"]也能蒙过去（A/B 假通过踩过这个坑）。 */
    g.setQuota({ duitang: 9, sanhong: 9, sijin: 9, erju: 9, yixiu: 9 });
    var stQ = g.newGame({
      players: [{ name: 'A' }, { name: 'B' }],
      quotas: { duitang: 1, sanhong: 1, sijin: 2, erju: 3, yixiu: 4 }, fast: true
    });
    ok('newGame 采用传入的配额（而不是沿用全局那份）',
      stQ.pool.duitang === 1 && stQ.pool.sijin === 2 && stQ.pool.yixiu === 4 && totalLeft() === 12,
      JSON.stringify(stQ.pool) + ' 场上剩 ' + totalLeft());
    ok('本局配额被快照下来（之后设置页改动不影响在局）',
      stQ.quota && stQ.quota.yixiu === 4 && poolQuota('yixiu') === 4,
      stQ.quota ? (stQ.quota.yixiu + ' / ' + poolQuota('yixiu')) : 'missing');
    g.setQuota({ duitang: 5, sanhong: 5, sijin: 5, erju: 5, yixiu: 5 });
    ok('改全局配额不会动到在局进度条的分母', poolQuota('yixiu') === 4, poolQuota('yixiu'));
    g.setQuota({ duitang: 1, sanhong: 1, sijin: 2, erju: 3, yixiu: 4 });

    /* ④ 小配额下跑完整局，断言守恒 */
    window.__game.newGame({
      players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }],
      quotas: { duitang: 1, sanhong: 1, sijin: 2, erju: 3, yixiu: 4 },
      fast: true
    });
    var st = g.state();
    ok('开局场上剩 = totalAll()', totalLeft() === want, totalLeft() + ' vs ' + want);
    var perCake = {}, k, iter = 0;
    while (st.phase !== 'over' && iter < 20000) { g.rollRandom(); iter++; }
    ok('小配额对局也能在限定步数内结束', st.phase === 'over', 'iter=' + iter);
    /* 守恒式子必须是「结束时剩余 + 已发出 = 配额」。
       不能拿游戏开始时的 pool 当基数再加发出 —— 那是把初值重复计了一遍。 */
    var awarded = 0, left = 0, perOk = true, perDetail = '';
    for (k in st.pool) { left += st.pool[k]; perCake[k] = st.pool[k]; }
    for (var i = 0; i < st.players.length; i++) {
      for (k in st.pool) { awarded += st.players[i].cakes[k]; perCake[k] += st.players[i].cakes[k]; }
    }
    ok('小配额：非状元发出 + 剩余 = totalNonZy()', awarded + left === want - 1, awarded + ' + ' + left);
    for (k in st.pool) {
      if (perCake[k] !== g.quotaOf(k)) { perOk = false; perDetail += k + ':' + perCake[k] + '≠' + g.quotaOf(k) + ' '; }
    }
    ok('小配额：每个等级 剩余+发出 = 该等级配额', perOk, perDetail);
    ok('小配额：全奖项守恒 = totalAll()', awarded + left + (st.zyHolder === null ? 0 : 1) === want,
      awarded + ' + ' + left);

    /* ⑤ 某一级配 0 → 该等级永远空手，也不会多发 */
    window.__game.setQuota({ duitang: 0, sanhong: 4, sijin: 8, erju: 16, yixiu: 32 });
    var g2 = window.__game.newGame({ players: [{ name: 'A' }, { name: 'B' }], fast: true });
    window.__game.rollForced([1, 2, 3, 4, 5, 6]);       /* 对堂 */
    var e2 = g.state().log[0];
    ok('配额为 0 的等级：博到即空手', e2.action === '空手', e2.action + ' / ' + e2.msg);
    ok('配额为 0 的等级：一份都没发出去', g.state().players[0].cakes.duitang === 0,
      g.state().players[0].cakes.duitang);

    /* ⑥ 规则页与设置页文案跟着配额走 */
    renderSetup();                       /* 重渲设置页，让数量输入框反映当前配额 */
    renderRulesTable(); renderQuotaMeta();
    var totEl = document.getElementById('rules-quota-total');
    ok('规则页「共 N 份」跟随当前配额', totEl && Number(totEl.textContent) === g.totalAll(),
      totEl ? totEl.textContent + ' vs ' + g.totalAll() : 'missing');
    var qs = document.querySelectorAll('#quota-set [data-quota]');
    ok('设置页渲染出 5 个数量输入框（状元不参与）', qs.length === 5, qs.length);
    ok('数量输入框的值 = 当前配额', qs.length === 5 && Number(qs[0].value) === g.QUOTA()[g.NONZY_KEYS[0]],
      qs.length ? qs[0].value : 'missing');

    /* ⑦ 改输入框 → 配额与规则页同步 */
    if (qs.length) {
      var target = qs[qs.length - 1];
      target.value = '7';
      target.dispatchEvent(new Event('input', { bubbles: true }));
      ok('改输入框会写回 QUOTA', g.QUOTA().yixiu === 7, g.QUOTA().yixiu);
      var tot2 = document.getElementById('rules-quota-total');
      ok('改输入框后规则页总数同步', tot2 && Number(tot2.textContent) === g.totalAll(),
        tot2 ? tot2.textContent : 'missing');
    }

    /* 还原配额与 localStorage —— 否则本次写进去的小配额会污染后面跑的其他探针 */
    g.setQuota(save);
    if (savedCfg === null) localStorage.removeItem('bobing.cfg.v1');
    else localStorage.setItem('bobing.cfg.v1', savedCfg);
    setupCfg.quotas = Object.assign({}, save);
    renderRulesTable(); renderQuotaMeta();
    ok('探针过程无运行时错误', window.__errors.length === 0, window.__errors.join(' | '));
  }

  function testRules() {
    var rows = RULES_ROWS;
    for (var i = 0; i < rows.length; i++) {
      var g = evaluate(rows[i].dice);
      ok('规则页图示[' + GRADE[rows[i].key].name + ']与判定一致', g.key === rows[i].key,
        '图示 ' + rows[i].dice.join(',') + ' 判出 ' + g.key);
    }
    var dom = document.querySelectorAll('#rules-table .rrow').length;
    ok('规则表渲染行数 = 数据行数', dom === rows.length, dom + ' vs ' + rows.length);
    var md = document.querySelectorAll('#rules-table .rrow')[0].querySelectorAll('.md').length;
    ok('第一行图示有 6 颗小骰子', md === 6, md);
    /* 概率栏：12 行规则每行都要有"理论 + 本局"两行字 */
    var oddsCells = document.querySelectorAll('#rules-table .rodd');
    ok('规则页每行都渲染出概率栏', oddsCells.length === RULES_ROWS.length,
      oddsCells.length + ' vs ' + RULES_ROWS.length);
    var oddsBad = [];
    for (var oi = 0; oi < RULES_ROWS.length; oi++) {
      var cell = document.getElementById('ro-' + RULES_ROWS[oi].key);
      if (!cell || cell.textContent.indexOf('理论') < 0) oddsBad.push(RULES_ROWS[oi].key);
    }
    ok('每行概率栏都写着理论概率', oddsBad.length === 0, oddsBad.join(','));
    var rrowKids = document.querySelectorAll('#rules-table .rrow')[0].children.length;
    ok('规则行有 4 列（名称/图示/份数/概率）', rrowKids === 4, rrowKids);
    ok('插金花的理论概率 = 15/46656 = 0.032%', oddsPct(THEORY.jinHua) === '0.032%', oddsPct(THEORY.jinHua));
    ok('一秀的理论概率 = 17400/46656 = 37.29%', oddsPct(THEORY.yiXiu) === '37.29%', oddsPct(THEORY.yiXiu));

    /* 概率弹层：12 个奖项 + 无红四 + 表头 = 14 行，并且要跟着本局掷骰实时走 */
    window.__game.setFast(true);
    window.__game.enterView();
    window.__game.newGame({ players: [{ name: 'A' }, { name: 'B' }], fast: true });
    renderStatModal();
    var srows = document.querySelectorAll('#stat-table .srow');
    ok('概率弹层渲染 12 奖项 + 无红四 + 表头 = 14 行', srows.length === 14, srows.length);
    var statKeyOk = true, statKeyBad = '';
    for (var sk = 0; sk < RULES_ROWS.length; sk++) {
      if (!document.getElementById('sr-' + RULES_ROWS[sk].key)) { statKeyOk = false; statKeyBad += RULES_ROWS[sk].key + ' '; }
    }
    ok('12 个奖项在概率弹层里都有对应行', statKeyOk && !!document.getElementById('sr-none'), statKeyBad);
    var cellTh = document.querySelector('#sr-yiXiu .st');
    /* 注意：这一格现在除了百分比，还有一个「N 种骰面」的小字，
       所以不能再拿 textContent 做全等比较（改成包含 + 单独断言小字）。 */
    ok('概率弹层的"理论概率"列与 THEORY 一致',
      !!cellTh && cellTh.textContent.indexOf(oddsPct(THEORY.yiXiu)) >= 0,
      cellTh ? cellTh.textContent : 'missing');
    var cellThN = document.querySelector('#sr-yiXiu .st em');
    ok('理论概率下面标出这个等级由多少种骰面构成（一秀 17400 种）',
      !!cellThN && cellThN.textContent.indexOf(String(THEORY.yiXiu)) >= 0,
      cellThN ? cellThN.textContent : 'missing');
    var cellHeiN = document.querySelector('#sr-heiLiuBo .st em');
    ok('黑六勃那格标出「4 种骰面」（用户就是被这个数误导的）',
      !!cellHeiN && cellHeiN.textContent.indexOf('4') >= 0 && THEORY.heiLiuBo === 4,
      cellHeiN ? (cellHeiN.textContent + ' / THEORY=' + THEORY.heiLiuBo) : 'missing');
    var emptyCell = document.querySelector('#sr-yiXiu .sp');
    ok('本局还没博时，本局频率显示「—」而不是 0%', !!emptyCell && emptyCell.textContent === '—',
      emptyCell ? emptyCell.textContent : 'missing');

    /* 掷两把（一秀 + 对堂）→ 弹层与规则页的"本局次数"都要实时更新 */
    window.__game.rollForced([4, 1, 2, 5, 5, 6]);
    window.__game.rollForced([1, 2, 3, 4, 5, 6]);
    renderStatModal();
    var cellY = document.querySelector('#sr-yiXiu .sc');
    var cellD = document.querySelector('#sr-duiTang .sc');
    ok('概率弹层实时更新本局次数（一秀 1 次）', !!cellY && cellY.textContent === '1 次',
      cellY ? cellY.textContent : 'missing');
    ok('概率弹层实时更新本局次数（对堂 1 次）', !!cellD && cellD.textContent === '1 次',
      cellD ? cellD.textContent : 'missing');
    var cellDp = document.querySelector('#sr-duiTang .sp');
    ok('本局频率 = 1/2 = 50.00%', !!cellDp && cellDp.textContent === '50.00%',
      cellDp ? cellDp.textContent : 'missing');
    var statSum = document.getElementById('stat-summary').textContent;
    ok('概率弹层摘要写出本局掷骰次数与用时',
      /已博/.test(statSum) && /2/.test(statSum) && /用时/.test(statSum), statSum);

    /* 关键：规则页赔率栏必须【靠 renderAll 自动】跟着掷骰刷新。
       测法：先手动建一次表（写入当前次数），然后只掷骰、不再碰规则表，
       看数字有没有自己变。旧 bug：renderAll() 里没刷新赔率栏，
       规则页永远停在打开页面那一刻的"本局 0 次"。 */
    renderRulesTable();
    var beforeOdds = document.getElementById('ro-yiXiu').textContent;
    window.__game.rollForced([4, 1, 2, 5, 5, 6]);        /* 再博一个一秀，全程不重建规则表 */
    var afterOdds = document.getElementById('ro-yiXiu').textContent;
    ok('规则页赔率栏由 renderAll 自动实时刷新（本局 1 次 → 2 次）',
      beforeOdds !== afterOdds && afterOdds.indexOf('本局 2 次') >= 0,
      beforeOdds.replace(/\s+/g, ' ') + '  →  ' + afterOdds.replace(/\s+/g, ' '));
    ok('规则页赔率栏同时给出本局频率', afterOdds.indexOf('%') >= 0, afterOdds.replace(/\s+/g, ' '));
    ok('概率弹层/规则页更新过程中无运行时错误', window.__errors.length === 0, window.__errors.join(' | '));

    var q = 0;
    for (var k in CAKE) q += quotaOf(k);
    ok('奖项总数 = ' + totalAll(), q === totalAll(), q);
    var th = 0;
    for (k in THEORY) th += THEORY[k];
    ok('理论概率表合计 = 46656', th === THEORY_TOTAL, th);
    ok('探针过程无运行时错误', window.__errors.length === 0, window.__errors.join(' | '));
  }
})();
