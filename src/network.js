/* ============================================================================
   ⑫½ 联机模式（2026-09-16 起）
   ----------------------------------------------------------------------------
   架构：**事件回放**。新版房间维护奖池和轮次并推送增量事件，所有客户端从同一
   序列出发各自跑本地规则引擎（doRoll），结果必然一致。
   - 每把恰好一条事件 {s: 座次, d: 六颗点数}；动画/音效/结算全部本地播
   - 传输层可替换：
     Local —— localStorage，同机多标签页互博（开发/演示/自测用）
     TCB  —— CloudBase 免费环境（跨设备联机）。NET_TCB_ENV 填了环境 ID 才启用；
             纪律：每把恰好一次数据库写，绝不轮询主通道
   - 断线重连 = 重新加入 + 把事件序列静默回放一遍
   ============================================================================ */
var NET_TCB_ENV = 'woosan-d7gj0igeyb8289479';   /* CloudBase 环境 ID（新版平台） */
var NET_TCB_REGION = 'ap-shanghai';             /* 环境地域 */
var NET_TCB_AK = 'eyJhbGciOiJSUzI1NiIsImtpZCI6IjlkMWRjMzFlLWI0ZDAtNDQ4Yi1hNzZmLWIwY2M2M2Q4MTQ5OCJ9.eyJpc3MiOiJodHRwczovL3dvb3Nhbi1kN2dqMGlnZXliODI4OTQ3OS5hcC1zaGFuZ2hhaS50Y2ItYXBpLnRlbmNlbnRjbG91ZGFwaS5jb20iLCJzdWIiOiJhbm9uIiwiYXVkIjoid29vc2FuLWQ3Z2owaWdleWI4Mjg5NDc5IiwiZXhwIjo0MDkzMjYwNjkwLCJpYXQiOjE3ODk1Nzc0OTAsIm5vbmNlIjoiSU9feU9RR01USWFZX1J6X0hhSFFLdyIsImF0X2hhc2giOiJJT195T1FHTVRJYVlfUnpfSGFIUUt3IiwibmFtZSI6IkFub255bW91cyIsInNjb3BlIjoiYW5vbnltb3VzIiwicHJvamVjdF9pZCI6Indvb3Nhbi1kN2dqMGlnZXliODI4OTQ3OSIsIm1ldGEiOnsicGxhdGZvcm0iOiJQdWJsaXNoYWJsZUtleSJ9LCJ1c2VyX3R5cGUiOiIiLCJjbGllbnRfdHlwZSI6ImNsaWVudF91c2VyIiwiaXNfc3lzdGVtX2FkbWluIjpmYWxzZX0.EUih-RjGPOxaBWxVUN3dhsfi8veySkbPe7Fi2szhz4rNfSbSO5u_XBYSOorAMlr-d4P1-pog4d5BrmZa1_dnJeak8sJWRlkcEbAob94hYi93DYNd7PB-o1h5iwZi7dVM8bt0pL6o1x28vD4ePJqMjp1P7UppIFC4-lh8y2g2vRuSjAz2h2FoGuxo4so9q0c2a1PCu7x1rBveXAwdL2lYTUZhKqVRThn4rUrOBDWEk3r03lANHKPz62Q33na-cibKH0o5c2PGpiw-Kqs73t9E1XcOwfwNdLdl0KctXWe2D2j_5R8q988piiRSe9Z0zZucqz29ThpfDJ9WfE-ggWaj2Q';  /* 匿名访问令牌 accessKey */
var NET_TCB_URL = '';                 /* ← 静态托管部署后填默认域名完整地址（如 https://xxx.ap-shanghai.app.tcloudbase.com），GitHub Pages 入口跳转用 */
var NET_WS_URL = 'wss://woo3an.top/ws';  /* 自建 WebSocket 房间服务（Cloudflare Worker + Durable Object）。留空 = 同源 /ws */
var NET_APPLY = false;                /* 回放远端事件时置 true：放行回合守卫、且不再发送 */
var CODE_RE = /^\d{4}$/;             /* 房间号：4 位数字 */
var NET = (function () {
  /* 身份：顶层窗口存 sessionStorage —— 刷新后仍是同一个玩家（已开局的房间才回得去）。
     ⚠️ sessionStorage 在**同一标签页内的多个 iframe 之间共享**！探针用两个 iframe 模拟两个
     玩家，若都用 sessionStorage 就会拿到同一个身份（加入方被当成"已在名单里"，开不了局）。
     所以被嵌在 iframe 里时，每个文档给一个临时身份。 */
  var PEER = (function () {
    var embedded = false;
    try { embedded = window.top !== window.self; } catch (e) { embedded = true; }
    if (embedded) return 'p' + Math.random().toString(36).slice(2, 10);
    try {
      var k = sessionStorage.getItem('bbnet_peer');
      if (!k) { k = 'p' + Math.random().toString(36).slice(2, 10); sessionStorage.setItem('bbnet_peer', k); }
      return k;
    } catch (e) { return 'p' + Math.random().toString(36).slice(2, 10); }
  })();
  var pollTimer = null, subCode = null, lastSnap = '', onRoomCb = null;
  var cur = null;                     /* 当前传输层 'local' | 'tcb' */

  /* 连接状态回显：断线时把掷骰按钮换成「重连中…」，别让玩家对着一个点了没反应的按钮干瞪眼
     （掉线时 send 会静默丢弃，没有提示的话看起来就是"游戏卡死了"）。
     大厅里的「开始游戏」同理 —— 在大厅等人时锁屏掉线，按钮也是点了没反应。
     统一在这里广播状态，curLink 去重（每条房间消息都会调 setLink('ok')，不能每次都通知 UI）。 */
  var curLink = 'ok', linkCb = null;
  function setLink(v) {
    if (curLink !== v) {
      curLink = v;
      if (linkCb) linkCb(v);
    }
    if (state && state.online && state.online.link !== v) {
      state.online.link = v;
      if (typeof updateRollButton === 'function') updateRollButton();
    }
  }

  /* ---------- 传输层 A2：WebSocket 房间服务（Cloudflare Worker + Durable Object） ----------
     一个房间号 = 一个 Durable Object；WebSocket 常驻推送，**不需要轮询**（CloudBase 版是
     1.2s 轮询；新版按事件推送，额度见 docs/operations.md）。
     地址：NET_WS_URL 优先（跨站指向自建服务）；留空 = 同源 /ws。
     协议：连上即收 {t:'room', r:房间记录}；新版上行 {t:'roll',s,gen,turn} / {t:'start'} / {t:'bye'}。
     房间记录 shape 与 Local/TCB 完全一致 → onRoom(r) 回放逻辑零改动。 */
  var WS = {
    name: 'ws', sock: null, lastRec: null, lastSnap: '', onCb: null,
    retry: 0, wantClose: false, codeNow: null, nameNow: null, pingTimer: null,
    ready: function () { return location.protocol === 'https:' || location.protocol === 'http:'; },
    ep: function (code, op, name) {
      return this.baseUrl() + '?v=2&code=' + code + '&op=' + op + '&name=' + encodeURIComponent(name) + '&pid=' + PEER;
    },
    baseUrl: function () {
      var base = NET_WS_URL || ((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
      var ov = location.search.match(/[?&]ws=([^&]+)/);
      if (ov) base = decodeURIComponent(ov[1]);
      return base;
    },
    httpBase: function () { return this.baseUrl().replace(/^ws/, 'http'); },
    /* 建连。cb(err, rec)：err 为字符串 = 失败；失败细节服务端放在 HTTP 状态里（4xx），
       浏览器拿不到 status，所以靠"能否收到首帧 room"判定成败。
       ?wstimeout=毫秒 可覆盖超时（自测专用：虚拟时钟环境下 8 秒会被瞬间跳过） */
    open: function (code, op, name, cb, timeoutMs) {
      var self = this, settled = false, s;
      self.aborted = false;    /* 本轮连接已作废（超时）：迟到的 onclose 不许再叠一层 reconnect */
      /* 旧 socket 先收摊：wake() 立即重连可能与 reconnect() 的 3 秒定时器撞车，
         不关旧的会双开连接，旧连接迟到的 onclose 还会再叠一层重连。 */
      if (self.sock) {
        try { self.sock.onclose = null; self.sock.onmessage = null; self.sock.close(); } catch (e) {}
      }
      var tov = location.search.match(/[?&]wstimeout=(\d+)/);
      var effTo = tov ? parseInt(tov[1], 10) : (timeoutMs || 8000);
      try { s = new WebSocket(self.ep(code, op, name)); } catch (e) { cb('房间服务地址无效'); return; }
      self.sock = s; self.wantClose = false;
      /* 保活：服务器用 WebSocket Auto-Response 直接回 pong（不唤醒 DO、不增加活跃时长）。
         移动网络会掐掉长时间空闲的 TCP，进大厅等人时最容易中招。 */
      if (self.pingTimer) clearInterval(self.pingTimer);
      self.pingTimer = setInterval(function () {
        try { if (s.readyState === 1) s.send('{"t":"ping"}'); } catch (e) {}
      }, 45000);
      var to = setTimeout(function () {
        if (!settled) { settled = true; self.aborted = true; try { s.close(); } catch (e) {} cb('连接房间服务超时'); }
      }, effTo);
      s.onmessage = function (ev) {
        var m; try { m = JSON.parse(ev.data); } catch (e) { return; }
        if (m.t === 'delta') {
          var prev = self.lastRec;
          if (!settled || !prev || prev.code !== m.r.code ||
              (prev.gen || 0) !== (m.r.gen || 0) || prev.events.length !== m.from) {
            s.send(JSON.stringify({ t: 'sync' }));
            return;
          }
          m.r.events = prev.events.concat([m.event]);
          m.t = 'room';
        }
        if (m.t !== 'room' || !m.r) return;
        if (state && state.online && state.online.waiting &&
            (m.r.events.length !== state.rollCount || !m.r.started)) {
          state.online.waiting = null;
          updateRollButton();
        }
        self.lastRec = m.r;
        setLink('ok');                 /* 收到房间帧 = 连接是活的（curLink 去重，不会刷 UI） */
        if (!settled) {
          settled = true; clearTimeout(to); self.retry = 0;
          cb(null, m.r);
          /* 首帧也派发给已注册的 onRoom（重连走的是这条分支：cb 只判断 err）。
             A/B 实测：当前服务端握手后还会再广播一次，所以这处并非"修了某个 bug"，
             但保留它更自洽 —— 任何收到的 room 帧都一定送到 onRoom，不依赖服务端多发一次。 */
          if (self.onCb) { self.lastSnap = ''; self.deliver(m.r); }
          return;
        }
        self.deliver(m.r);
      };
      s.onclose = function () {
        if (self.aborted) return;   /* 超时作废的连接：别再叠一层 reconnect（retry 会被双速烧完） */
        if (!settled) { settled = true; clearTimeout(to); cb('连不上房间服务'); return; }
        if (self.wantClose || !self.lastRec || self.lastRec.closed) return;
        setLink('down');
        self.reconnect();
      };
      s.onerror = function () { /* onclose 兜底 */ };
    },
    deliver: function (r) {
      var now = JSON.stringify(r);
      if (now !== this.lastSnap) { this.lastSnap = now; this.onCb && this.onCb(r); }
    },
    /* 意外掉线：3 秒后重连（最多 5 次）。重连成功后服务端会重推完整记录，
       客户端 onRoom → 过期快照防护 + applyRemoteEvents 自动补齐漏掉的事件 = 断线恢复 */
    reconnect: function () {
      var self = this;
      if (self.wantClose) return;
      if (self.retry >= 5) {
        /* 重试耗尽：明确告诉用户，别让他对着"等 XX 博…"干瞪眼 */
        if (self.pingTimer) { clearInterval(self.pingTimer); self.pingTimer = null; }
        setLink('dead');
        toast('与房间服务断开，请点「退出房间」后重新加入');
        return;
      }
      self.retry++;
      setTimeout(function () {
        if (self.wantClose || !self.codeNow) return;
        self.open(self.codeNow, 'join', self.nameNow, function (err) {
          if (!err) { setLink('ok'); return; }   /* 连回来了（漏掉的事件由首帧快照派发补齐） */
          /* 重连失败：先查一次服务端原因——若已被移出（掉线超 2 分钟）/ 房间已散，
             重连没有任何意义，直接停手 + 明确告知 + 回设置页，
             不要一直停在「重连中…」吊着用户（2026-09-19 用户实测反馈）。 */
          self.checkGone(function (gone, why) {
            if (!gone) { self.reconnect(); return; }
            if (self.pingTimer) { clearInterval(self.pingTimer); self.pingTimer = null; }
            setLink('dead');
            toast(why);
            if (self.forgetRoom) self.forgetRoom();       /* 清掉「回到房间」记忆，避免反复白试 */
            if (typeof exitToSetup === 'function') exitToSetup();
          });
        });
      }, 3000);
    },
    /* 重连前问服务端：这个座次是不是已经没救了（被移出 / 房间散了）？
       cb(gone, reason)。网络查不通时按"没被移出"处理（继续常规重连）。 */
    checkGone: function (cb) {
      var self = this;
      if (!self.codeNow || !self.httpBase) { cb(false, ''); return; }
      fetch(self.httpBase() + '?code=' + self.codeNow).then(function (r) { return r.json(); }).then(function (j) {
        if (!j || !j.exists) { cb(true, '房间已经散了'); return; }
        if (j.closed) { cb(true, '房间已经散了'); return; }
        var lim = j.offlineMs || 120000, i;
        for (i = 0; i < (j.roster || []).length; i++) {
          if (j.roster[i].id === PEER) {
            var a = (j.auto || {})[i];
            var t0 = a ? (a.at || 0) : 0;
            var la = (j.lastAct || {})[i] || 0;
            if (t0 && la && la < t0) t0 = la;               /* 与 kicked 判定一致：取更早的活动时间 */
            if (t0 && Date.now() - t0 >= lim) { cb(true, '你掉线太久，本局已被移出（等下一局重新加入即可）'); return; }
            break;
          }
        }
        cb(false, '');
      }).catch(function () { cb(false, ''); });
    },
    /* 切回前台唤醒（用户 2026-09-18 实测：切出去看个微信，回来还是掉线，两边不同步）：
       iOS/安卓切后台几秒就把 WebSocket 掐了 —— 回来后 3 秒定时器重连太慢，
       后台期间定时器被冻结还可能把 5 次重试耗尽直接进 dead。
       回前台 = 用户主动回来了，给满血重试：retry 清零 + 立即重连，不等定时器。
       漏掉的事件由重连首帧全量快照补齐，两端自然重新同步。 */
    wake: function () {
      var self = this;
      if (self.wantClose || !self.codeNow || !self.lastRec || self.lastRec.closed) return;
      var st = self.sock ? self.sock.readyState : 3;
      if (st === 0 || st === 1) {
        /* 连接还在/正在握手：交给既有链路（ping 保活 / open 超时兜底），别叠加 */
        if (self.retry) self.retry = 0;
        return;
      }
      self.retry = 0;
      self.open(self.codeNow, 'join', self.nameNow, function (err) {
        if (err) { self.reconnect(); return; }
        setLink('ok');
      });
    },
    create: function (name, cb) {
      var self = this, tries = 0;
      (function attempt() {
        var code = String(1000 + Math.floor(Math.random() * 9000));
        self.open(code, 'create', name, function (err, r) {
          if (!err) { self.codeNow = code; self.nameNow = name; cb(null, r); return; }
          /* 失败可能是房间号撞车，也可能是服务不可达：换个号再试，最多 3 次 */
          if (++tries < 3 && err !== '房间服务地址无效') { attempt(); return; }
          cb(err, null);
        }, 5000);
      })();
    },
    join: function (code, name, cb) {
      var self = this;
      self.open(code, 'join', name, function (err, r) {
        if (!err) { self.codeNow = code; self.nameNow = name; cb(null, r); return; }
        if (err !== '连不上房间服务') { cb(err, null); return; }
        /* 连不上 ≠ 房间不存在：问一下服务端到底为什么（4xx 的正文浏览器拿不到）。
           查询口带回 roster/off/auto：据此区分「这局已经开始了」和「你已掉线太久被移出」。
           ⚠️ 字段名是 `auto`（{cnt,at} 结构），不是 autoAt —— 名字对不上就永远判不出"被移出"，
           于是所有人都看到"这局已经开始了"（2026-09-19 实测踩过）。
           ⚠️ 判据与服务端 kicked() 完全一致：只看 auto[i].at 超时，**不看 off**（假死的 socket 还活着）。 */
        fetch(self.httpBase() + '?code=' + code).then(function (res) { return res.json(); }).then(function (j) {
          if (!j.exists) cb('没有这个房间号', null);
          else if (j.closed) cb('这局已经散了', null);
          else if (j.started && j.roster && j.auto) {
            var lim = j.offlineMs || 120000, kickedSelf = false, i;
            for (i = 0; i < j.roster.length; i++) {
              var isMe = j.roster[i].id === PEER || j.roster[i].name === name;
              var a = j.auto[i];
              var t0 = a ? (a.at || 0) : 0;
              if (isMe && t0 && Date.now() - t0 >= lim) { kickedSelf = true; break; }
            }
            cb(kickedSelf ? '你掉线太久，已被移出本局（可等下一局）' : '这局已经开始了', null);
          }
          else if (j.started) cb('这局已经开始了', null);
          else cb('连不上房间服务，请重试', null);
        }).catch(function () { cb('连不上房间服务，请重试', null); });
      });
    },
    /* 掉线跳过：把「轮到的玩家掉线」这一把跳过去（服务端校验后广播给所有人） */
    action: function (t, seat, auto) {
      if (!state || !state.online || !this.sock || this.sock.readyState !== 1) return;
      var online = state.online;
      if (online.waiting || state.busy || this.lastRec.events.length !== state.rollCount) return;
      this.sock.send(JSON.stringify({ t: t, s: seat, a: auto ? 1 : undefined,
        gen: online.gen, turn: state.rollCount }));
      if (t === 'roll' && !auto) {
        var token = online.waiting = {};
        updateRollButton();
        var self = this;
        setTimeout(function () {
          if (!state || state.online !== online || online.waiting !== token) return;
          online.waiting = null;
          updateRollButton();
          if (self.sock && self.sock.readyState === 1) self.sock.send(JSON.stringify({t:'sync'}));
        }, 3500);
      }
    },
    skip: function (seat) {
      if (this.lastRec && this.lastRec.v === 2) return this.action('skip', seat);
      try { this.sock.send(JSON.stringify({ t: 'skip', s: seat })); } catch (e) {}
    },
    /* 取消托管（本人专用）：服务端删该座次代博状态并广播 */
    cancel: function (seat) {
      try { this.sock.send(JSON.stringify({ t: 'cancel', s: seat })); } catch (e) {}
    },
    /* 再来一局：房主清空事件回到大厅，原班人马接着开下一局 */
    reset: function (code, cb) {
      try { this.sock.send(JSON.stringify({ t: 'reset' })); } catch (e) { cb && cb('发送失败'); return; }
      cb && cb(null);
    },
    start: function (code, cb) {
      try { this.sock.send(JSON.stringify({ t: 'start', quotas: QUOTA })); } catch (e) {}
      cb && cb(null);
    },
    addEvent: function (code, evt, cb) {
      if (this.lastRec && this.lastRec.v === 2) return this.action('roll', evt.s, evt.a);
      try { this.sock.send(JSON.stringify({ t: 'roll', s: evt.s, d: evt.d, a: evt.a })); } catch (e) { cb && cb('发送失败'); return; }
      cb && cb(null);
    },
    leave: function (code, started, done) {
      this.wantClose = true;
      var s = this.sock;
      /* done=本局已打完：只把自己从名单摘掉，不解散房间（别人可能还在看结算/点再来一局） */
      try { s.send(JSON.stringify({ t: 'bye', done: !!done })); } catch (e) {}
      setTimeout(function () { try { s && s.close(); } catch (e) {} }, 200);
      if (this.pingTimer) { clearInterval(this.pingTimer); this.pingTimer = null; }
      this.codeNow = null; this.onCb = null;
    },
    read: function (code, cb) {
      if (typeof cb === 'function') { cb(this.lastRec); return; }
      return this.lastRec;   /* 同步返回最近快照：与 Local 语义一致（NET.join 里会无 cb 调用） */
    },
    watch: function (code, cb) {
      this.onCb = cb;
      this.lastSnap = '';
      if (this.lastRec) this.deliver(this.lastRec);   /* 首帧立即推：重连回放靠它触发 */
    },
    unwatch: function () {
      this.onCb = null;
      /* 收摊就断连接：房间解散 / 主动退出后不该再把长连接挂着
         （wantClose 已为 true = leave 走过来了，那边会延迟关闭以便把 bye 发出去） */
      if (this.sock && !this.wantClose) { this.wantClose = true; try { this.sock.close(); } catch (e) {} }
      if (this.pingTimer) { clearInterval(this.pingTimer); this.pingTimer = null; }
    },
    tick: function () {}
  };

  /* ---------- 传输层 A：localStorage（同机多标签页） ---------- */
  function lkey(code) { return 'bbnet_' + code; }
  function lread(code) { try { return JSON.parse(localStorage.getItem(lkey(code)) || 'null'); } catch (e) { return null; } }
  function lwrite(r) { localStorage.setItem(lkey(r.code), JSON.stringify(r)); }
  var Local = {
    name: 'local',
    create: function (name, cb) {
      var code, r;
      do { code = String(1000 + Math.floor(Math.random() * 9000)); } while (localStorage.getItem(lkey(code)));
      r = { code: code, host: PEER, started: false, closed: false, roster: [{ id: PEER, name: name }], events: [] };
      lwrite(r); cb(null, r);
    },
    join: function (code, name, cb) {
      var r = lread(code);
      if (!r || r.closed) { cb('没有这个房间号'); return; }
      var mine = null;
      for (var i = 0; i < r.roster.length; i++) if (r.roster[i].id === PEER) mine = r.roster[i];
      if (r.started && !mine) {
        /* 与 WS 层同步：页面被杀后 PEER 丢 → 按名字认领同名座次回房。
           Local 是同机演示，记录里没有可靠的在线标记（off 是 WS 服务端维护的），
           所以这里放宽为「同名即认领」——本机演示场景没有真正的冒名风险。 */
        var idx = -1;
        for (var j = 0; j < r.roster.length; j++)
          if (r.roster[j].name === name) { idx = j; break; }
        if (idx < 0) { cb('这局已经开始了'); return; }
        r.roster[idx].id = PEER; lwrite(r);
      } else if (!mine) { r.roster.push({ id: PEER, name: name }); lwrite(r); }
      cb(null, r);
    },
    start: function (code, cb) {
      var r = lread(code);
      if (!r) { cb('房间不存在'); return; }
      if (r.roster.length < 2) { cb('至少要 2 个玩家'); return; }
      r.started = true; lwrite(r); cb(null, r);
    },
    addEvent: function (code, evt, cb) {
      var r = lread(code); if (!r) { cb && cb('房间不存在'); return; }
      r.events.push(evt); lwrite(r); cb && cb(null, r);
    },
    /* 再来一局（与 Worker 版同语义：清空事件回大厅，名单保留）。
       缺了它，同机演示模式下房主点「再来一局」只会得到"当前模式不支持" */
    reset: function (code, cb) {
      var r = lread(code); if (!r) { cb && cb('房间不存在'); return; }
      r.gen = (r.gen || 0) + 1;   /* 世代号：客户端据此识别"新一局" */
      r.events = []; r.started = false; lwrite(r); cb && cb(null);
    },
    leave: function (code, started, done) {
      var r = lread(code); if (!r) return;
      /* 与 Worker 版一致：主动退出要留下"谁走了"，否则别人那边毫无提示 */
      var me = null;
      for (var i = 0; i < r.roster.length; i++) if (r.roster[i].id === PEER) me = r.roster[i];
      r.leftSeq = (r.leftSeq || 0) + 1;
      r.left = { seq: r.leftSeq, name: me ? me.name : '有人', done: !!done };
      if (!started || done) {          /* 未开局 / 本局已打完：只把自己摘掉 */
        r.roster = r.roster.filter(function (p) { return p.id !== PEER; });
        if (!r.roster.length) { localStorage.removeItem(lkey(code)); return; }
        if (!r.roster.some(function (p) { return p.id === r.host; })) r.host = r.roster[0].id;
        lwrite(r);
      }
      else { r.closed = true; lwrite(r); }   /* 中途退场 = 解散，大家都回设置页 */
    },
    read: function (code) { return lread(code); },
    watch: function (code, cb) {
      subCode = code; onRoomCb = cb; lastSnap = null;   /* 置 null：紧跟着的 watchTick 必须把当前快照推出去（重连回放靠它触发） */
      if (pollTimer) clearInterval(pollTimer);
      pollTimer = setInterval(watchTick, 350);
      window.addEventListener('storage', watchStorage);
      watchTick();   /* 立即推一次当前快照：重连回放靠这一帧触发 */
    },
    unwatch: function () {
      if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
      window.removeEventListener('storage', watchStorage);
    },
    tick: watchTick
  };
  function watchTick() {
    if (!subCode || !onRoomCb) return;
    var r = lread(subCode); if (!r) return;
    var now = JSON.stringify(r);
    if (now !== lastSnap) { lastSnap = now; onRoomCb(r); }
  }
  function watchStorage(e) {
    /* ⚠️ 别信 e.newValue！storage 事件是"每次写入都发一条"，而浏览器要到当前 JS 执行完才派发 ——
       短时间内连续多次写入（探针一次跑 14 把、或某个标签页连掷）会排成一队，逐条带着
       **当时那一刻的旧值**到达：先到的那几条记录里 rollCount 是 1、2、3…（比本端落后十几把）。
       盲信它就等于把整局往回回滚（实测：探针里 14 把被拽回 2 把）。
       正解：收到通知就重新读一遍当前值，再用 lastSnap 去重 —— 低延迟照旧，且永远是最新。 */
    if (e.key === lkey(subCode) && e.newValue) watchTick();
  }

  /* ---------- 传输层 B：CloudBase（跨设备，新版平台 2026-09 接入） ----------
     ⚠️ 未对齐 2026-09-17 的联机语义：无 skip（掉线跳过发不出去）、无 left（退出不点名）、
     无防冒名/幂等/事件上限、房主退出不顺位。当前 pick() 里 NET_WS_URL 恒有值 → TCB 实际不可达；
     若将来要启用（NET_WS_URL 置空 + tcloudbase 域名），必须先把这四项补齐，否则跨设备会悄悄坏。
     新版平台差异（实测结论，别改回旧版写法）：
     · SDK 无 UMD 打包 → 用自托管 tcb_sdk.js（esbuild 打包，与页面同目录部署）
     · init 必须带 accessKey（匿名访问令牌），光有环境 ID 会静默登录失败
     · doc().get() 与按 _id 查询在 v3 SDK 上是坏的 → 所有读走 where({code})
     · 无实时 watch（INIT_WATCH_FAIL）→ 1.2s 轮询 + 快照比对，首帧立即推
     · 网关 CORS 只放行托管域名与 localhost；file:// null 源被拦 → pick() 里直接短路
  -------------------------------------------------------------------------- */
  var TCB = {
    name: 'tcb', app: null, db: null, cmd: null, pollTimer: null, pollCode: null, pollLast: null,
    ready: function () { return !!NET_TCB_ENV; },
    init: function (done) {
      var self = this;
      if (self.db) { done(null); return; }
      var s = document.createElement('script');
      s.src = 'tcb_sdk.js';
      s.onload = function () {
        try {
          var d = window.CloudbaseV3 && (CloudbaseV3.default || CloudbaseV3);
          var initFn = d && (typeof d.init === 'function' ? d : d.cloudbase);
          if (!initFn) { done('SDK 包不完整'); return; }
          self.app = initFn.init({ env: NET_TCB_ENV, region: NET_TCB_REGION, accessKey: NET_TCB_AK });
          self.app.auth({ persistence: 'local' }).signInAnonymously().then(function () {
            self.db = self.app.database();
            self.cmd = self.db.command;
            done(null);
          }).catch(function (e) { done('匿名登录失败: ' + String((e && e.message) || JSON.stringify(e)).slice(0, 80)); });
        } catch (e) { done('SDK 初始化失败: ' + ((e && e.message) || e)); }
      };
      s.onerror = function () { done('tcb_sdk.js 加载失败（需与页面同目录部署）'); };
      document.head.appendChild(s);
    },
    col: function () { return this.db.collection('bbnet_rooms'); },
    docOf: function (code) { return this.col().doc('r' + code); },
    create: function (name, cb) {
      var self = this, code = String(1000 + Math.floor(Math.random() * 9000));
      self.col().add({ _id: 'r' + code, code: code, host: PEER, started: false, closed: false,
        roster: [{ id: PEER, name: name }], events: [] })
        .then(function () { cb(null, { code: code, roster: [{ id: PEER, name: name }], started: false, events: [] }); })
        .catch(function (e) { cb('建房间失败: ' + ((e && e.message) || e)); });
    },
    join: function (code, name, cb) {
      var self = this;
      self.col().where({ code: code }).get().then(function (res) {
        var r = res.data && res.data[0];
        if (!r || r.closed) { cb('没有这个房间号'); return; }
        var mine = null;
        for (var i = 0; i < r.roster.length; i++) if (r.roster[i].id === PEER) mine = r.roster[i];
        if (r.started && !mine) {
          /* 与 WS 层同步：按名字认领同名座次（TCB 记录无可靠在线标记，放宽为同名即认领） */
          var idx = -1;
          for (var j = 0; j < r.roster.length; j++)
            if (r.roster[j].name === name) { idx = j; break; }
          if (idx < 0) { cb('这局已经开始了'); return; }
          r.roster[idx].id = PEER;
          self.docOf(code).update({ roster: r.roster }).then(function () { cb(null, null); })
            .catch(function (e) { cb('加入失败: ' + ((e && e.message) || e)); });
          return;
        }
        if (!mine) {
          self.docOf(code).update({ roster: self.cmd.addToSet({ id: PEER, name: name }) }).then(function () {
            cb(null, null);   /* roster 以轮询回调为准 */
          }).catch(function (e) { cb('加入失败: ' + ((e && e.message) || e)); });
        } else cb(null, null);
      }).catch(function (e) { cb('没有这个房间号'); });
    },
    start: function (code, cb) { this.docOf(code).update({ started: true }).then(function () { cb(null); }).catch(function (e) { cb((e && e.message) || e); }); },
    /* 再来一局（与 Worker 版同语义） */
    reset: function (code, cb) {
      this.docOf(code).update({ events: [], started: false, gen: this.cmd.inc(1) })
        .then(function () { cb && cb(null); })
        .catch(function (e) { cb && cb('重置失败: ' + ((e && e.message) || e)); });
    },
    addEvent: function (code, evt, cb) {
      this.docOf(code).update({ events: this.cmd.push(evt) }).then(function () { cb && cb(null); }).catch(function (e) { cb && cb(((e && e.message) || e)); });
    },
    leave: function (code, started, done) {
      var self = this;
      if (!started || done) { self.docOf(code).update({ roster: self.cmd.pull({ id: PEER }) }).catch(function () {}); }
      else { self.docOf(code).update({ closed: true }).catch(function () {}); }
    },
    read: function (code, cb) {
      /* Local.read 是同步返回；NET.join 里 `r || cur.read(code)` 会不带 cb 调用本方法
         —— 异步版必须在这里挡住，否则 .then 里 cb(undefined) 直接抛 TypeError */
      if (typeof cb !== 'function') return null;
      this.col().where({ code: code }).get().then(function (res) { cb(res.data && res.data[0] || null); }).catch(function () { cb(null); });
    },
    /* 轮询版 watch：接口语义与 Local.watch 一致（首帧必须立即推，重连回放靠它触发）。
       ⚠️ 额度意识：文档库 200 点/万次调用，免费档 3000 点/月。固定 1.2s 轮询
       = 每人每分钟 1 点，一场 4 人局能烧掉半个月配额。改为自适应节奏：
       - 等别人出骰（对局中、非我回合）→ 1.2s（实时性优先）
       - 轮到我且空闲 → 4s（我roll之前不可能有新事件，只留慢心跳看解散）
       - 大厅等开局 → 2.5s（进人低频）
       - 本局已结束 → 5s（只看解散） */
    watch: function (code, cb) {
      var self = this;
      self.pollCode = code; self.pollLast = null;
      function delay() {
        if (state && state.online) {
          if (state.phase === 'over') return 15000;   /* 打完忘关页面：只留慢心跳看解散 */
          if (state.current === state.online.seat && !state.busy) return 4000;
          return 1200;
        }
        return 2500;   /* 大厅（含刚进房未开局） */
      }
      function loop() {
        if (!self.pollCode) return;
        self.read(self.pollCode, function (r) {
          if (!r) return;
          var now = JSON.stringify(r);
          if (now !== self.pollLast) { self.pollLast = now; cb(r); }
        });
        if (!self.pollCode) return;
        self.pollTimer = setTimeout(loop, delay());
      }
      if (self.pollTimer) clearTimeout(self.pollTimer);
      self.pollTimer = setTimeout(loop, 0);
      self.read(code, function (r) {   /* 首帧立即推 */
        if (r && self.pollCode) { self.pollLast = JSON.stringify(r); cb(r); }
      });
    },
    unwatch: function () {
      this.pollCode = null;
      if (this.pollTimer) { clearTimeout(this.pollTimer); this.pollTimer = null; }
    },
    tick: function () {}
  };

  /* ---------- 游戏侧状态 ---------- */
  var seat = -1, codeNow = null, startedSeen = false, lobbyCb = null;
  var wantFast = false;

  /* 记住"我在哪个房间"：刷新页面后能一键回到房间。
     双保险（用户 2026-09-18：iOS 上 sessionStorage 不可靠——微信等 WebView 切后台被杀后
     重建页面就丢了，安卓在、iOS 不在）：sessionStorage（本标签页精确）+ URL hash（#r=1234，
     刷新/WebView 重建/复制链接都还在，丢了 sessionStorage 时兜底）。 */
  function saveSession(code) {
    try { sessionStorage.setItem('bbnet_room', code); } catch (e) {}
    try { history.replaceState(null, '', '#r=' + code); } catch (e) {}
  }
  function readSession() {
    try { var s = sessionStorage.getItem('bbnet_room'); if (s) return s; } catch (e) {}
    var m = (location.hash || '').match(/[#&]r=(\d{4})/);
    return m ? m[1] : '';
  }
  function clearSession() {
    try { sessionStorage.removeItem('bbnet_room'); } catch (e) {}
    try {
      if (/(^|[&#])r=\d{4}/.test(location.hash || ''))
        history.replaceState(null, '', location.pathname + location.search);
    } catch (e) {}
  }

  function pick() {
    /* 探针必须确定性（同步 tick 驱动，不碰网络）；file:// 的 null 源被网关 CORS
       硬拦（实测 403），走 TCB 只会白等几秒再回退 —— 两处都直接短路进同机演示。
       其余情况优先自建 WS 房间服务（推送，按账户配额计量）；CloudBase 托管域名上用它自己
       的数据库（同源白名单天然放行），WS 作为兜底链的下级。 */
    if (location.search.indexOf('selftest') >= 0) return Local;
    if (location.protocol === 'file:') return Local;
    if (NET_WS_URL || location.hostname.indexOf('tcloudbase.com') < 0) return WS.ready() ? WS : Local;
    return TCB.ready() ? TCB : Local;
  }

  function exitToSetup() {
    gameAborted = true;    /* 牌桌被收掉：在飞的最后一博落地时别再弹结算/记战绩 */
    disarmIdle();          /* 离开牌桌：代博/自动跳过计时器必须停 */
    /* 收掉可能开着的弹层（房间解散时结算层若还开着，会盖在设置页上） */
    if (typeof closeModal === 'function') {
      closeModal('modal-result');
    }
    document.getElementById('view-table').style.display = 'none';
    document.getElementById('view-setup').style.display = '';
    var rb = document.getElementById('btn-restart');
    if (rb) rb.textContent = '重开一局';       /* 回到单机语义 */
    if (state) state.online = null;
    lastRoom = null;
    seat = -1; codeNow = null; startedSeen = false;
  }

  /* 在线状态落盘 + 按需重渲染掷骰按钮。
     ⚠️ 掉线是"没有新事件的快照"，不主动重渲染的话「跳过这一把」永远不出现 ——
     那正是这个功能要解决的死锁（轮到的玩家掉线，其余人按钮一直停在"等 XX 博…"）。
     ⚠️ 同理 auto/cancelled（托管/取消）也是"没有新事件的快照状态"：代博开始、计数变化、
     本人点取消 → off 往往**不变**（假死场景恒 false），必须按签名比对主动刷按钮
     （2026-09-19 用户实测：点了取消按钮不切换、被托管时看不到取消入口，都是这里漏刷）。 */
  var lastAutoSig = '';
  var allSkippingToasted = false;   /* 「全员掉线已停止」只提示一次 */
  function applyOff(arr, autoSig) {
    if (!state || !state.online) return;
    arr = arr || [];
    var sig = arr.join(',');
    if (autoSig !== undefined) {
      if (autoSig === lastAutoSig && state.online.offSig === sig) return;
      lastAutoSig = autoSig;
    } else if (state.online.offSig === sig) return;
    state.online.offSig = sig;
    state.online.off = arr;
    if (typeof updateRollButton === 'function') updateRollButton();
  }

  /* 本地收摊（不发网络消息）：断开房间、清掉"回到房间"记忆、复位联机态 */
  function localLeave() {
    if (cur && cur.unwatch) cur.unwatch();
    startedSeen = false; seat = -1; codeNow = null;
    if (state) state.online = null;
    clearSession();
    leftArmed = false;                 /* 换房间要重新做"谁走了"的基线 */
    var m = document.getElementById('net-modal'); if (m) m.classList.remove('show');
  }

  /* 「托管满 2 分钟 → 我已被移出」的**到点自检**（2026-09-19 用户反馈"两分钟好像有延迟"）：
     这个时刻是纯时间流逝，没有任何事件/广播来触发界面刷新 —— 不加定时器的话，
     按钮要等下一次别人动作（可能又过几十秒）才变成「你已掉线太久」，看起来就是"延迟"。
     每 3 秒查一次，到点立刻刷按钮 + 提示一次。 */
  var goneNotifiedSeat = -1;
  var lastAutoRunningFlag = null;   /* 我端自动循环是否在跑（变化时刷按钮文案） */
  setInterval(function () {
    if (!state || !state.online || state.phase === 'over') return;
    /* 「全员掉线 · 本局已停止」用**独立提示**给出，不依赖按钮文案 ——
       因为我自己也被托管时，按钮优先显示「取消自动跳过 · 我回来了」（用户 2026-09-19 反馈
       "只看到取消按钮、没看到停止提示"）。 */
    if (allSkipping()) {
      if (!allSkippingToasted) {
        allSkippingToasted = true;
        toast('全员掉线，本局已停止推进（2 分钟后自动解散）');
        pushSystemLog('⏸ 全员掉线，本局已停止推进（2 分钟后自动解散）');
      }
    } else allSkippingToasted = false;
    /* 自动循环的启停也是"没有事件的状态变化"：切后台回来计时器被冻结/恢复时，
       按钮文案要从「点此跳过」切回「自动跳过中…」（反之亦然）——签名比对后主动重渲染。
       同时顺手把停掉的循环恢复（wake() 里也做，这里是第二道保险）。 */
    var ar = !!idleTimer;
    if (ar !== lastAutoRunningFlag) {
      lastAutoRunningFlag = ar;
      /* 循环停了 → 立刻恢复（不管是"不是我的回合"还是"我取消托管后没人推进"）：
         armIdle 内部自己判断该不该跑，这里只管把计时器补起来。 */
      if (!ar) armIdle();
      if (typeof updateRollButton === 'function') updateRollButton();
      return;
    }
    if (typeof NET === 'undefined' || !NET.autoCount) return;
    var me = state.online.seat;
    if (!(NET.autoCount(me) > 0)) return;
    var t0 = NET.goneAtOf ? NET.goneAtOf(me) : 0;
    if (!t0 || Date.now() - t0 < OFFLINE_MS) return;
    if (typeof updateRollButton === 'function') updateRollButton();
    if (goneNotifiedSeat !== me) {
      goneNotifiedSeat = me;
      toast('你掉线太久，本局已被移出 · 现在只能观战（下一局可正常参与）');
    }
  }, 3000);

  /* 「谁退出了房间」——记录里带 left{seq,name}，按 seq 只提示一次。
     ⚠️ 首个快照只做基线（否则刚进房就会把历史上的"某人已退出"当成刚发生）。 */
  var seenLeftSeq = 0, leftArmed = false;
  function takeLeaver(r) {
    if (!leftArmed) { leftArmed = true; seenLeftSeq = (r.left && r.left.seq) || 0; return null; }
    if (r.left && r.left.seq !== seenLeftSeq) { seenLeftSeq = r.left.seq; return r.left; }
    return null;
  }

  function onRoom(r) {
    if (!r) return;
    /* 过期快照防护（只对【同一局】生效）：storage 事件/轮询在极端时序下会把【旧快照】迟到派发过来
       （实测：本地已经博到第 14 把，却收到一张只有 2 把的旧快照）。盲信它会导致 beginGame 把整局回滚重开。
       ⚠️ 判据必须带世代号 gen：房主「再来一局」会把事件清零，若只比事件数，
       掉线的玩家重连时会把手里【新一局】的快照当旧快照永久丢弃 → 整局冻死在旧视图（实测过的场景）。
       异世代且已开局 = 房间已重开（我们错过了 reset+start）→ 按新事件序列整局重建。 */
    if (state && state.online && r.started && !r.closed) {
      if ((r.gen || 0) !== (state.online.gen || 0)) {
        leftArmed = false;              /* 新一局：重新做"谁走了"的基线 */
        beginGame(r, seat, true, true);
        return;
      }
      if (r.events.length < state.rollCount) return;   /* 同一局里的旧快照 → 丢 */
    }
    lastRoom = r;
    if (state && state.online) applyOff(r.off,
      JSON.stringify(r.auto || {}) + '|' + JSON.stringify(r.cancelled || {}));   /* off + 托管状态都变化时刷按钮 */
    var leaver = takeLeaver(r);                       /* 主动退出 / 超时被移出的人（takeLeaver 返回 left 对象） */
    var leaverName = leaver ? (leaver.name || '有人') : null;
    var leaverKicked = !!(leaver && leaver.kicked);
    if (r.closed) {                                   /* 房间解散（房主关房 / 中途有人退出） */
      if (state && state.online) {
        localLeave();                                 /* 收拾干净：断连接、清"回到房间"记忆 */
        toast(leaver ? (leaverName + (leaverKicked ? ' 掉线太久被移出，本局解散' : ' 退出了房间，本局解散')) : '房间已解散');
        exitToSetup();
      } else if (lobbyCb) lobbyCb(r);
      return;
    }
    /* 房间还在但人少了 = 本局已打完时有人退出（大厅里退出也走这里）→ 必须说一声，
       否则其他人完全看不出人少了（用户报的问题） */
    if (leaver) toast(leaverKicked ? (leaverName + ' 掉线太久，已被移出本局') : (leaverName + ' 离开了房间'));
    if (!r.started) {
      var fromGame = startedSeen;                     /* 房主点了「再来一局」：从牌桌回大厅 */
      startedSeen = false; seat = -1;
      if (state && state.online) state.online = null;
      if (lobbyCb) lobbyCb(r, fromGame);
      return;
    }
    if (!startedSeen) {
      startedSeen = true;
      var mine = -1;
      for (var i = 0; i < r.roster.length; i++) if (r.roster[i].id === PEER) mine = i;
      if (mine < 0) return;
      beginGame(r, mine, r.events.length > 0);   /* 房间里已有事件 = 重连，静默回放 */
    } else applyRemoteEvents(r);
  }

  function beginGame(r, mySeat, resync, quiet) {
    if (resync) {
      /* 重建时按身份重查座次：名单可能因有人退出而缩短，沿用旧下标会张冠李戴 */
      mySeat = -1;
      for (var mi = 0; mi < r.roster.length; mi++) if (r.roster[mi].id === PEER) mySeat = mi;
      if (mySeat < 0) { localLeave(); toast('你已不在房间里'); exitToSetup(); return; }
    }
    seat = mySeat; codeNow = r.code;
    var ps = r.roster.map(function (p) { return { name: p.name }; });
    document.getElementById('view-setup').style.display = 'none';
    document.getElementById('net-modal').classList.remove('show');
    document.getElementById('view-table').style.display = '';
    newGame({ players: ps, roomQuotas: r.quotas, mode: r.roster.length === 1 ? 'solo' : 'local', fast: wantFast });
    buildDice();
    state.online = { seat: seat, code: r.code, kind: cur && cur.name, gen: r.gen || 0, off: r.off || [], offSig: (r.off || []).join(',') };
    setLink('ok');
    var rb0 = document.getElementById('btn-restart');
    if (rb0) rb0.textContent = '退出房间';   /* 联机时它就是"退房"（中途退出 = 本局解散） */
    if (resync) {
      NET_APPLY = true;
      REPLAY_QUIET = true;   /* 静默回放：不逐把刷日志/响音效，只定位到最新状态（用户 2026-09-19 定） */
      try {
        for (var i = 0; i < r.events.length; i++) {
          if (r.events[i].skip) doSkip(true); else doRoll(r.events[i].d, true);
        }
      } catch (e) {
        /* 整局重建失败 = 房间数据与本地规则对不上，只能退出（别留一个半截的牌桌）。
           ⚠️ 必须记进 __errors：静默吞掉的话，线上只会看到"牌桌突然清空"，无法定位。 */
        NET_APPLY = false;
        REPLAY_QUIET = false;
        if (window.__logErr) window.__logErr('联机整局回放失败: ' + ((e && e.stack) || e));
        localLeave(); toast('同步失败，请重新加入'); exitToSetup(); return;
      }
      finally { NET_APPLY = false; REPLAY_QUIET = false; }
      /* 只呈现"你在哪"：清掉回放期间可能漏进的系统行，补一条汇总（applyRoll 的结果日志被静默了） */
      if (r.events.length > 0)
        pushSystemLog('⏩ 已同步到第 ' + r.events.length + ' 把 —— 错过的 ' + r.events.length + ' 把已自动处理完毕');
      if (!quiet) toast('已重新加入房间 ' + r.code + '，同步了 ' + r.events.length + ' 把');
    } else {
      toast('联机开局！你是 ' + r.roster[seat].name + (seat === 0 ? '（房主）' : ''));
    }
    renderAll();
    armIdle();     /* 开局/重连重建完成 → 给当前座次起代博计时 */
  }

  var lastRoom = null;                /* 最近一次房间快照：busy 期间挂起的事件靠它重试 */
  function applyRemoteEvents(r) {
    if (!state || !state.online) return;
    /* 积压 >1 把（典型：断线重连一口气补错过的把次）→ 静默快速回放，直接定位到最新
       （2026-09-19 用户实测：逐把带动画"快速播已经博过的轮次"看不懂也不必要）；
       只差 1 把（对手刚博的常规时序）→ 照常有动画有日志。 */
    var backlog = r.events.length - state.rollCount;
    var quiet = backlog > 1;
    var base = state.rollCount;
    if (quiet) REPLAY_QUIET = true;
    var guard = 0;
    while (state.rollCount < r.events.length && guard++ < 1000) {
      var ev = r.events[state.rollCount];
      if (!ev) break;
      if (state.current !== ev.s) {
        /* 座次对不上 = 本端与房间失步（重复跳过之类的竞态已由服务端去重）。
           ⚠️ 直接按事件序列把整局重建，比"退出重进"体验好得多，**也不会连累别人**
           （旧实现在这里调 NET.leave()，一个人的失步会把整局解散掉）。 */
        REPLAY_QUIET = false;
        toast('正在重新同步…');
        beginGame(r, seat, true, true);
        return;
      }
      /* ⚠️ 本端动画没落定时绝不能把事件丢掉 —— 回合制下对手手快是完全正常的时序。
         挂起：把快照存下来，重试定时器 300ms 后再试（本地计算，零数据库开销）。 */
      if (state.busy) { lastRoom = r; REPLAY_QUIET = false; return; }
      var before = state.rollCount;
      NET_APPLY = true;
      try {
        if (ev.skip) doSkip(true);       /* 提示统一由 doSkip 出（一条），彻底断线者静默 */
        else doRoll(ev.d, quiet);        /* quiet：跳过动画（日志/音效由 REPLAY_QUIET 静默） */
      } finally { NET_APPLY = false; }
      if (state.rollCount === before) break;          /* 事件没能推进本局（如已结束）→ 别空转 */
      if (state.online) state.online.skipSeat = -1;   /* 事件已落地 → 清掉"跳过中"占位 */
    }
    REPLAY_QUIET = false;
    if (quiet && state.rollCount > base)
      pushSystemLog('⏩ 已快速同步 ' + (state.rollCount - base) + ' 把错过的对局');
    lastRoom = r;
  }
  setInterval(function () {
    if (state && state.online && lastRoom && state.rollCount < lastRoom.events.length)
      applyRemoteEvents(lastRoom);
  }, 300);

  /* ---------- 对外 API ---------- */
  return {
    peerId: function () { return PEER; },
    kind: function () { return cur && cur.name; },   /* 返回**名字**（'ws'/'local'/'tcb'）：面板按它判断要不要显示"同机演示"提示 */
    seat: function () { return seat; },
    code: function () { return codeNow; },
    tcbReady: function () { return TCB.ready(); },
    create: function (name, cb) {
      var self = this;
      cur = pick();
      /* 降级链：自建 WS 失败 → CloudBase → 同机演示（网络不通也绝不让玩家卡死） */
      function toTcbOrLocal(errMsg) {
        if (TCB.ready()) {
          cur = TCB;
          TCB.init(function (err) {
            if (err) { cur = Local; cb(errMsg || err, null, 'local'); return; }
            TCB.create(name, function (e2, r) {
              if (e2) { cur = Local; cb(e2, null, 'local'); return; }
              self._afterCreate(r, cb);
            });
          });
          return;
        }
        cur = Local;
        Local.create(name, function (err, r) { self._afterCreate(r, cb); });
        if (errMsg) toast(errMsg + '，已改用同机演示');
      }
      if (cur === WS) {
        WS.create(name, function (err, r) {
          if (err) { toTcbOrLocal(err); return; }
          self._afterCreate(r, cb);
        });
      } else if (cur === TCB) {
        TCB.init(function (err) {
          if (err) { cur = Local; cb(err, null, 'local'); return; }
          TCB.create(name, function (err2, r) {
            if (err2) { cur = Local; cb(err2, null, 'local'); return; }
            self._afterCreate(r, cb);
          });
        });
      } else { Local.create(name, function (err, r) { self._afterCreate(r, cb); }); }
    },
    _afterCreate: function (r, cb) {
      codeNow = r.code; seat = 0;
      saveSession(r.code);
      /* 注意：这里不能重新 pick() —— 降级链已经把 cur 定成"实际成功的那个传输层" */
      cur.watch(r.code, onRoom);
      cb(null, r, cur.name);
    },
    join: function (code, name, cb) {
      var self = this;
      if (!CODE_RE.test(code)) { cb('房间号是 4 位数字'); return; }
      cur = pick();
      var go = function () {
        cur.join(code, name, function (err, r) {
          if (err) { cb(err, null, cur.name); return; }
          codeNow = code;
          saveSession(code);
          cur.watch(code, onRoom);
          cb(null, r || cur.read(code), cur.name);
        });
      };
      if (cur === WS) {
        /* 加入失败 = 房间不存在/已开局（业务错误），不降级——降级会给出误导性提示 */
        WS.join(code, name, function (err, r) {
          if (err) { cb(err, null, 'ws'); return; }
          codeNow = code;
          saveSession(code);
          cur.watch(code, onRoom);
          cb(null, r || WS.read(code), 'ws');
        });
        return;
      }
      if (cur === TCB) TCB.init(function (err) { if (err) { cur = Local; cb('CloudBase 连不上，已改用同机演示', null, 'local'); return; } go(); });
      else go();
    },
    start: function (a, b) {                       /* start(cb) 或 start(fast, cb) */
      var fast = typeof a === 'boolean' ? a : false;
      var cb = typeof a === 'function' ? a : b;
      wantFast = fast;
      cur.start(codeNow, function (err) { cb && cb(err); });
    },
    roster: function () { return cur ? cur.read(codeNow) : null; },
    serverDice: function () { return cur === WS && WS.lastRec && WS.lastRec.v === 2; },
    sendRoll: function (s, dice, auto) { cur.addEvent(codeNow, { s: s, d: dice, a: auto ? 1 : undefined }, null); },
    sendSkip: function (seat) { if (cur && cur.skip) cur.skip(seat); },
    /* 取消代博/跳过（本人专用，2026-09-19）：发 cancel → 服务端删代博状态并广播 → 全端停止托管。
       ⚠️ 必须走传输层 `cur.cancel(seat)`（与 sendSkip 同款）——早前写成 `this.sock.send(...)`，
       NET 对象根本没有 sock → 异常被 catch 静默吞掉 → **消息从未发出**，只有本地乐观置位生效，
       表现为"点了取消按钮变正常、一秒后又被广播打回取消状态"（2026-09-19 用户实测两轮）。
       ⚠️ 同时乐观置位本地 cancelled + 删 auto：不等广播回来按钮就立即切回正常。 */
    sendCancel: function (seat) {
      if (cur && cur.cancel) cur.cancel(seat);
      if (lastRoom) {
        lastRoom.cancelled = lastRoom.cancelled || {};
        lastRoom.cancelled[seat] = Date.now();
        lastRoom.auto = lastRoom.auto || {};
        delete lastRoom.auto[seat];       /* 乐观删除：本地立即视为已取消 */
      }
    },
    /* 某座次本轮代博把数（服务端 auto 状态机计数，快照广播带下来）——
       「代博满 5 把改自动跳过」的判据，全端一致 */
    autoCount: function (s) {
      return (lastRoom && lastRoom.auto && lastRoom.auto[s] && lastRoom.auto[s].cnt) || 0;
    },
    /* 最近一次房间快照（未回放事件的积压量判断用） */
    lastRoomSnap: function () { return lastRoom; },
    /* 某座次首次被代博的时刻（0 = 还没开始）—— 2 分钟"彻底断线"判定的起点 */
    autoAt: function (s) {
      return (lastRoom && lastRoom.auto && lastRoom.auto[s] && lastRoom.auto[s].at) || 0;
    },
    /* 某座次本人最后活动时刻（快照带下来；跳过不算活动）。
       目前只作诊断/调试用（判定统一走 goneAtOf = 首次代博）。 */
    lastActOf: function (s) {
      return (lastRoom && lastRoom.lastAct && lastRoom.lastAct[s]) || 0;
    },
    /* 「彻底断线」起算点 = **该座次第一次被代博的时刻**（用户 2026-09-19 确认口径）。
       与服务端 goneAt/kicked 完全一致。 */
    goneAtOf: function (s) {
      return this.autoAt(s);
    },
    /* 某座次是否已被本人取消托管 —— 返回**取消时刻的时间戳**（0 = 未取消）；
       宽限期（15 秒）内正常自己博，宽限过后若仍没动会重新进入托管 */
    cancelled: function (s) {
      return (lastRoom && lastRoom.cancelled && lastRoom.cancelled[s]) || 0;
    },
    /* 再来一局（联机）：房主清空事件回到大厅，原班人马接着开下一局 */
    rematch: function (cb) {
      var r = cur && cur.read ? cur.read(codeNow) : null;
      var isHost = !!(r && r.host === PEER);
      if (!isHost) { cb && cb('等房主开新局'); return; }
      if (cur && cur.reset) cur.reset(codeNow, cb);
      else cb && cb('当前模式不支持');
    },
    savedRoom: function () { return readSession(); },
    forgetRoom: function () { clearSession(); },   /* 房间已不存在/已散：别再显示「回到房间 XXXX」 */
    onLink: function (cb) { linkCb = cb; },        /* 连接状态（ok/down/dead）→ 面板提示用 */
    isHost: function () { var r = cur && cur.read ? cur.read(codeNow) : null; return !!(r && r.host === PEER); },
    leave: function () {
      var wasStarted = startedSeen;
      /* 本局已打完 → 只把自己摘出名单，不解散房间（别人可能还在看结算 / 等着再来一局） */
      var wasDone = !!(state && state.online && state.phase === 'over');
      if (cur && codeNow) cur.leave(codeNow, wasStarted, wasDone);
      localLeave();
    },
    onLobby: function (cb) { lobbyCb = cb; },
    canRoll: function () {
      return !!(state && state.online && state.phase !== 'over' &&
        state.current === state.online.seat && !state.busy);
    },
    /* 远端事件应用 + 本地自测钩子 */
    _applyRemote: applyRemoteEvents,
    _adoptPeer: function (code, rosterIdx) {     /* 自检专用：接管某个座次的身份（模拟老成员重连） */
      var r = Local.read(code);
      if (r && r.roster[rosterIdx]) PEER = r.roster[rosterIdx].id;
    },
    _fast: function (v) { wantFast = !!v; },
    _tick: function () { if (cur && cur.tick) cur.tick(); },
    _local: Local,
    _tcb: TCB,
    _ws: function () { return WS; }                                     /* 测试钩子：断线重连状态可观测 */
  };
  /* 切回前台立即唤醒连接（仅 WS 传输层）：iOS/安卓切后台（看微信）几秒就把 WebSocket 掐了，
     回前台后不等 3 秒定时器，立即重连 + 全量快照补齐（见 WS.wake）。
     TCB 轮询的 setInterval 会在回前台后自行恢复、按快照 diff 补齐，无需处理。 */
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) return;
      if (cur === WS) WS.wake();
      /* 切后台会冻结 JS 定时器 → 自动代博/跳过循环停摆。回前台立刻恢复它，
         用户不用去点那个"点此跳过"兜底按钮（2026-09-19 用户反馈：本该全自动）。 */
      if (typeof armIdle === 'function') armIdle();
    });
  }
})();

/* ---------- 联机面板 UI ---------- */
var NET_BUILD = 'v2026.12.15e';   /* 版本号显示在联机面板底部：用户可对照确认 WebView 没有跑旧缓存 */
var NETUI = (function () {
  /* 玩家名跨会话记住（localStorage）：断线「按名字认领」重连靠它（2026-09-18）——
     页面被杀后 PEER 身份丢了，服务端靠「同名 + 原座次离线」认人，名字必须与原先一致 */
  var myName = '';
  try { myName = localStorage.getItem('bbnet_name') || ''; } catch (e) {}
  var linkState = 'ok';       /* 连接状态：ok / down（重连中）/ dead（已放弃） */
  var lobbyRoom = null;       /* 最近一次大厅快照：连接状态变化时用它重渲染 */
  function el(id) { return document.getElementById(id); }
  function open() {
    var inp = el('net-name');
    if (inp && inp.value.trim()) myName = inp.value.trim();
    if (!myName) myName = '玩家' + Math.floor(10 + Math.random() * 90);
    el('net-modal').classList.add('show');
    /* 已经在某个房间里（典型：刚点完「再来一局」回大厅）→ 直接显示大厅面板，
       别退回"创建/加入"菜单，让人以为掉线了 */
    var room = NET.code() ? NET.roster() : null;
    if (room && room.code === NET.code() && !room.closed && !room.started) {
      renderLobby(room, NET.kind());
      return;
    }
    renderMenu('');
  }
  function close() { el('net-modal').classList.remove('show'); }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'); }

  function renderMenu(err) {
    var sr = NET.savedRoom && NET.savedRoom();
    el('net-body').innerHTML =
      '<h3 style="margin:0 0 10px;color:var(--gold-l)">联机对战</h3>' +
      (err ? '<p class="net-err">' + esc(err) + '</p>' : '') +
      (sr ? '<button class="btn-primary" id="net-rejoin" style="width:100%;margin-bottom:10px">↩︎ 回到房间 ' + esc(sr) + '</button>' + '<div class="net-or">—— 或 ——</div>' : '') +
      '<label class="net-lb">你的昵称</label>' +
      '<input class="net-input" id="net-name" maxlength="8" value="' + esc(myName) + '">' +
      '<button class="btn-primary" id="net-do-create" style="width:100%;margin-top:14px">创建房间</button>' +
      '<div class="net-or">—— 或 ——</div>' +
      '<div style="display:flex;gap:8px">' +
      '  <input class="net-input" id="net-join-code" inputmode="numeric" maxlength="4" placeholder="房间号" style="flex:1">' +
      '  <button class="btn-ghost" id="net-do-join" style="flex:1">加入</button>' +
      '</div>' +
      '<p class="net-note">同机演示：本浏览器开两个标签页即可互博。<br>跨设备联机：把房间号发给朋友，各自打开本页输入即可。</p>' +
      '<button class="btn-ghost" id="net-close" style="width:100%;margin-top:10px">返回</button>' +
      '<p class="net-note" style="opacity:.45;text-align:center;margin:8px 0 0;font-size:10px">博饼联机 ' + NET_BUILD + '</p>';
    if (sr) el('net-rejoin').onclick = function () { doJoin(sr); };
    el('net-do-create').onclick = function () { doCreate(); };
    el('net-do-join').onclick = function () { doJoin(el('net-join-code').value.trim()); };
    el('net-close').onclick = close;
  }

  function renderLobby(r, kindName) {
    lobbyRoom = r;
    var isHost = r.roster.length && r.roster[0].id === NET.peerId();
    var off = r.off || [];
    var list = r.roster.map(function (p, i) {
      return '<span class="net-seat">' + (i + 1) + '. ' + esc(p.name) +
        (p.id === NET.peerId() ? '（你' + (i === 0 ? '，房主' : '') + '）' : '') +
        (off[i] ? ' <span style="opacity:.6">· 掉线</span>' : '') + '</span>';
    }).join('');
    el('net-body').innerHTML =
      '<h3 style="margin:0 0 6px;color:var(--gold-l)">房间已建好</h3>' +
      '<div class="net-code" id="net-code">' + esc(r.code) + '</div>' +
      '<button class="btn-ghost" id="net-copy" style="width:100%;margin:6px 0 12px">复制房间号</button>' +
      '<div class="net-roster">' + list + '</div>' +
      (kindName === 'local' ? '<p class="net-note">同机演示模式：另开一个本页标签页，用房间号加入。</p>' : '') +
      (linkState === 'ok' ? '' :
        '<p class="net-note" style="text-align:center;color:#ff9d8a">' +
        (linkState === 'dead' ? '与房间服务的连接已断开 —— 请退出房间后重新加入'
                              : '网络波动，正在重连…（这时点开始不会有反应）') + '</p>') +
      (isHost
        ? '<button class="btn-primary" id="net-do-start" style="width:100%;margin-top:12px">开始游戏（' + r.roster.length + ' 人）</button>'
        : '<p class="net-note" style="text-align:center">等待房主开始…</p>') +
      '<button class="btn-ghost" id="net-leave" style="width:100%;margin-top:10px">退出房间</button>';
    el('net-copy').onclick = function () {
      var t = el('net-code').textContent;
      if (navigator.clipboard) navigator.clipboard.writeText(t).then(function () { toast('房间号已复制'); }, function () {});
      else toast('房间号：' + t);
    };
    if (isHost) el('net-do-start').onclick = function () {
      /* 服务端要求至少 2 人；先在这里挡住并说明原因，否则点了像没反应 */
      if (r.roster.length < 2) { toast('至少要有 2 个玩家才能开局'); return; }
      if (linkState !== 'ok') { toast('还没连上房间服务，稍等一下'); return; }
      NET.start(function (err) { if (err) toast(err); });
    };
    if (isHost && linkState !== 'ok') el('net-do-start').disabled = true;
    el('net-leave').onclick = function () { NET.leave(); close(); };
  }

  /* GitHub Pages 入口桥：跨设备联机必须走 CloudBase 托管地址（网关 CORS 拦 github.io），
     但收藏夹/二维码可以永远指向 GitHub Pages —— 在那边点「创建/加入」就带着昵称与房间号
     跳到托管地址接着走，用户不用记第二个网址。NET_TCB_URL 填了才启用。 */
  function maybeJump(intent, val) {
    if (!NET_TCB_URL) return false;
    if (location.href.indexOf(NET_TCB_URL) === 0) return false;
    if (location.hostname.indexOf('github.io') < 0 && location.protocol !== 'file:') return false;
    location.href = NET_TCB_URL + '?' + intent + (val ? '=' + encodeURIComponent(val) : '') +
      '&n=' + encodeURIComponent(myName);
    return true;
  }

  function saveName() { try { localStorage.setItem('bbnet_name', myName); } catch (e) {} }
  function doCreate() {
    myName = el('net-name').value.trim() || myName;
    if (maybeJump('create')) return;
    el('net-body').innerHTML = '<p class="net-note" style="text-align:center;padding:30px 0">正在创建房间…</p>';
    NET.create(myName, function (err, r, kindName) {
      if (err) { renderMenu(err); return; }
      saveName();
      renderLobby(r, kindName);
    });
  }
  function doJoin(code) {
    myName = el('net-name') ? (el('net-name').value.trim() || myName) : myName;
    if (!code) { renderMenu('先填房间号'); return; }
    if (maybeJump('join', code)) return;
    el('net-body').innerHTML = '<p class="net-note" style="text-align:center;padding:30px 0">正在加入…</p>';
    NET.join(code, myName, function (err, r, kindName) {
      if (err) {
        /* 房间已经不存在/已散 → 清掉"回到房间 XXXX"记忆，否则这个按钮会一直挂在那儿，
           点一次错一次（用户会以为是自己操作有问题）。
           「这局已经开始了」不清 —— 房间还在，等认领条件满足（改回原名）还能回。 */
        if (/没有这个房间号|这局已经散了/.test(err) && NET.forgetRoom) NET.forgetRoom();
        renderMenu(err); return;
      }
      saveName();
      renderLobby(r || NET._local.read(code) || { code: code, roster: [{ id: '', name: '?' }] }, kindName);
    });
  }

  /* 托管地址带意图参数落地：?create=1 / ?join=1234 / ?n=昵称 —— 自动接着走 */
  (function () {
    if (location.protocol === 'file:' || location.search.indexOf('selftest') >= 0) return;
    var q = location.search.match(/[?&](create|join)(?:=([^&]*))?/);
    if (!q) return;
    var nm = location.search.match(/[?&]n=([^&]*)/);
    if (nm) { myName = decodeURIComponent(nm[1]); }
    setTimeout(function () {
      open();
      if (q[1] === 'join') doJoin(decodeURIComponent(q[2] || ''));
      else doCreate();
    }, 300);
  })();

  /* 连接状态变化：大厅面板要跟着变 —— 在大厅等人时锁屏掉线是最常见的场景，
     不提示的话面板照旧显示「开始游戏」，点下去石沉大海 */
  NET.onLink(function (v) {
    linkState = v;
    if (el('net-modal').classList.contains('show') && lobbyRoom && NET.code() &&
        lobbyRoom.code === NET.code() && !lobbyRoom.closed && !lobbyRoom.started)
      renderLobby(lobbyRoom, NET.kind());
  });

  /* 房间快照变化：大厅刷新 / 开局 / 从牌桌回大厅（房主点了再来一局） */
  NET.onLobby(function (r, fromGame) {
    if (r && r.closed) {
      /* 房间没了：把面板换成明确提示，别继续显示一个已经失效的名册 */
      if (el('net-modal').classList.contains('show')) {
        el('net-body').innerHTML =
          '<h3 style="margin:0 0 8px;color:var(--gold-l)">房间已解散</h3>' +
          '<p class="net-note" style="text-align:center">房主或其中一位玩家退出了，本局结束。<br>可以重新创建房间再来。</p>' +
          '<button class="btn-ghost" id="net-close2" style="width:100%;margin-top:10px">知道了</button>';
        el('net-close2').onclick = close;
      }
      return;
    }
    if (fromGame) exitTableToLobby();                 /* 房主开了新局：牌桌收回，回大厅等开始 */
    var shown = el('net-modal').classList.contains('show');
    if (!r.started) {
      if (shown || fromGame) { el('net-modal').classList.add('show'); renderLobby(r, NET.kind()); }
      return;
    }
    close();   /* 开局了就收面板；开局/事件应用由 NET.onRoom 内部处理 */
  });

  /* 从牌桌退回设置页（结算页不动，用户自己关） */
  function exitTableToLobby() {
    if (typeof autoStop === 'function') autoStop(true);
    if (typeof closeModal === 'function') closeModal('modal-result');
    var t = document.getElementById('view-table'), st = document.getElementById('view-setup');
    if (t) t.style.display = 'none';
    if (st) st.style.display = '';
    if (typeof renderSetup === 'function') renderSetup();
  }

  function bind() {
    el('btn-net').addEventListener('click', function () { Sfx.wake(); open(); });
    el('net-close-x').addEventListener('click', function () { close(); });
  }
  return { bind: bind, open: open };
})();
NETUI.bind();   /* 面板按钮绑定 —— 必须在模块定义之后调用，否则 NET/NETUI 还是 undefined */
