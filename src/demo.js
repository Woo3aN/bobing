/* ============================================================================
   ⑭ 便捷参数：?demo=N —— 直接开一桌 4 人并先博 N 次（预览/截图用）
   ============================================================================ */
(function () {
  var d = /[?&]demo=([0-9]*)/.exec(location.search);
  if (!d) return;
  var n = Number(d[1] || 0);
  window.addEventListener('load', function () {
    setTimeout(function () {
      if (/[?&]solo=1/.test(location.search)) {   /* ?demo=0&solo=1 直接进单人挑战 */
        var chip = document.querySelector('#count-set .chip[data-n="1"]');
        if (chip) chip.click();
      }
      document.getElementById('btn-start').click();
      window.__game.setFast(true);
      for (var i = 0; i < n; i++) window.__game.rollRandom();
      settle(state.dice, true);
      window.__game.setFast(false);   /* ⚠️ 预卷完必须恢复 —— FAST 是全局的，不恢复的话
                                         谁打开带 ?demo 的链接，整局都没有掷骰动画 */
      if (state.log.length) showResult(evaluate(state.dice), state.log[0]);
      var o = /[?&]open=([a-z]+)/.exec(location.search);
      if (o === null) return;
      if (o[1] === 'rules') document.getElementById('btn-rules').click();
      else if (o[1] === 'hist') document.getElementById('btn-hist').click();
      else if (o[1] === 'stat') document.getElementById('btn-stat').click();
      else if (o[1] === 'result') { state.phase = 'over'; showResultModal(); }
    }, 60);
  });
})();
