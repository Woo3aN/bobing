/* ============================================================================
   ② 判定引擎
   ============================================================================ */
function evaluate(dice) {
  var c = [0, 0, 0, 0, 0, 0, 0], sum = 0, i;
  for (i = 0; i < dice.length; i++) { c[dice[i]]++; sum += dice[i]; }
  var k4 = c[4];
  var isSeq = (c[1] === 1 && c[2] === 1 && c[3] === 1 && c[4] === 1 && c[5] === 1 && c[6] === 1);
  function sixOf(ex) { for (var f = 1; f <= 6; f++) { if (ex.indexOf(f) < 0 && c[f] === 6) return f; } return 0; }
  function fiveOf(ex) { for (var f = 1; f <= 6; f++) { if (ex.indexOf(f) < 0 && c[f] === 5) return f; } return 0; }
  function fourOf(ex) { for (var f = 1; f <= 6; f++) { if (ex.indexOf(f) < 0 && c[f] === 4) return f; } return 0; }
  function G(key, kicker, label, short) {
    var g = Object.create(GRADE[key]);
    g.kicker = kicker || 0;
    g.label = label || g.name;
    g.short = short || g.name;   /* 简称：夺状元描述用（用户 2026-09-18 定：「以五子带三夺走了 XX 的状元带四」） */
    return g;
  }
  // ---- 状元级，由高到低 ----
  if (k4 === 4 && c[1] === 2) return G('jinHua', 0, '四粒红四带两粒红一', '状元插金花');
  if (k4 === 6) return G('liuPouHong', 0, '六粒红四·满堂通红', '六抔红');
  if (c[1] === 6) return G('bianDiJin', 0, '六粒红一', '遍地锦');
  var f6 = sixOf([1, 4]);
  if (f6) return G('heiLiuBo', f6, '六粒' + cn(f6) + '·六六大顺', '黑六勃');
  if (k4 === 5) { var kk = sum - 20; return G('wuHong', kk, '五粒红四带' + cn(kk), '五红带' + cn(kk)); }
  var f5 = fiveOf([4]);
  if (f5) { var k5 = sum - 5 * f5; return G('wuZi', k5, '五粒' + cn(f5) + '带' + cn(k5), '五子带' + cn(k5)); }
  if (k4 === 4) { var kd = sum - 16; return G('siDianHong', kd, '状元带' + cn(kd), '状元带' + cn(kd)); }
  // ---- 非状元 ----
  if (isSeq) return G('duiTang', 0, '一二三四五六各一点');
  if (k4 === 3) return G('sanHong', 0, '三粒红四');
  var f4 = fourOf([4]);
  if (f4) return G('siJin', f4, '四粒' + cn(f4));
  if (k4 === 2) return G('erJu', 0, '两粒红四');
  if (k4 === 1) return G('yiXiu', 0, '一粒红四');
  return G('none', 0, '无红四');
}

/* 同等级比大小：a 与 b 都是 {tier, kicker}，返回 1/-1/0 */
function compareGrade(a, b) {
  if (!a) return -1;
  if (!b) return 1;
  if (a.tier !== b.tier) return a.tier > b.tier ? 1 : -1;
  if ((a.kicker || 0) !== (b.kicker || 0)) return (a.kicker || 0) > (b.kicker || 0) ? 1 : -1;
  return 0;
}
