/* ============================================================================
   ① 配置：奖项 / 等级 / 概率
   ============================================================================ */
var CAKE_ORDER = ['zhuangyuan', 'duitang', 'sanhong', 'sijin', 'erju', 'yixiu'];
var CAKE = {
  zhuangyuan: { name: '状元', quota: 1,  cn: '状元' },
  duitang:    { name: '对堂', quota: 2,  cn: '对堂' },
  sanhong:    { name: '三红', quota: 4,  cn: '三红' },
  sijin:      { name: '四进', quota: 8,  cn: '四进' },
  erju:       { name: '二举', quota: 16, cn: '二举' },
  yixiu:      { name: '一秀', quota: 32, cn: '一秀' }
};
/* 非状元 5 级 + 状元。份数可在设置页自定义，总数随之变化。
   状元固定 1 份不可改 —— "状元唯一、随时可被更大的状元夺走"是核心规则。 */
var NONZY_KEYS = ['duitang', 'sanhong', 'sijin', 'erju', 'yixiu'];
/* 奖池的 key（小写连写）↔ 等级表的 key —— 统计本局各等级次数时要用 */
var CAKE_GRADE = { duitang: 'duiTang', sanhong: 'sanHong', sijin: 'siJin', erju: 'erJu', yixiu: 'yiXiu' };
var QUOTA_DEFAULT = { duitang: 2, sanhong: 4, sijin: 8, erju: 16, yixiu: 32 };
var QUOTA = Object.assign({}, QUOTA_DEFAULT);         /* 当前生效的一份（单一真源） */
var GRADE_KEYS = ['jinHua', 'liuPouHong', 'bianDiJin', 'heiLiuBo', 'wuHong', 'wuZi',
                  'siDianHong', 'duiTang', 'sanHong', 'siJin', 'erJu', 'yiXiu', 'none'];
/* 理论概率：6^6 = 46656 种组合里各等级出现多少次。
   这张表由 ?selftest=exhaustive 逐项与真穷举结果比对，所以不会悄悄漂。 */
var THEORY = { jinHua: 15, liuPouHong: 1, bianDiJin: 1, heiLiuBo: 4, wuHong: 30, wuZi: 150,
               siDianHong: 360, duiTang: 720, sanHong: 2500, siJin: 1875, erJu: 9300,
               yiXiu: 17400, none: 14300 };
var THEORY_TOTAL = 46656;
function quotaOf(k) { return k === 'zhuangyuan' ? 1 : QUOTA[k]; }
function sumQuota() { var t = 0, i; for (i = 0; i < NONZY_KEYS.length; i++) t += QUOTA[NONZY_KEYS[i]]; return t; }
function totalAll() { return 1 + sumQuota(); }
function totalNonZy() { return sumQuota(); }
/* 归一化一次配额（越界/非法一律回落到默认值），返回实际生效的值 */
function setQuota(q) {
  for (var i = 0; i < NONZY_KEYS.length; i++) {
    var k = NONZY_KEYS[i], raw = q ? q[k] : undefined;
    /* 没给 / 非数字 → 回落默认；给了数字就夹到 [0,99] 并取整（负数和超大值都算越界） */
    if (raw === undefined || raw === null || raw === '' || !isFinite(Number(raw))) {
      QUOTA[k] = QUOTA_DEFAULT[k];
    } else {
      QUOTA[k] = Math.max(0, Math.min(99, Math.floor(Number(raw))));
    }
  }
  return QUOTA;
}
function quotaSummary() {
  var out = ['状元 1'];
  for (var i = 0; i < NONZY_KEYS.length; i++) {
    var k = NONZY_KEYS[i];
    out.push(CAKE[k].name + ' ' + QUOTA[k]);
  }
  return out.join(' · ');
}
/* 理论概率 → 可读百分比 */
function oddsPct(cnt, total) {
  var p = (cnt / (total || THEORY_TOTAL)) * 100;
  if (!(p > 0)) return '0%';
  /* 小于 1% 要多给一位小数，否则"插金花 0.03%"这种把最关键的差别抹掉了 */
  return p >= 1 ? p.toFixed(2) + '%' : p.toFixed(3) + '%';
}

/* 等级表：tier 数字越大越高级；zy=状元级；cake=对应奖项 */
var GRADE = {
  jinHua:     { key: 'jinHua',     name: '状元插金花', tier: 100, zy: true,  cake: 'zhuangyuan' },
  liuPouHong: { key: 'liuPouHong', name: '六抔红',     tier: 99,  zy: true,  cake: 'zhuangyuan' },
  bianDiJin:  { key: 'bianDiJin',  name: '遍地锦',     tier: 98,  zy: true,  cake: 'zhuangyuan' },
  heiLiuBo:   { key: 'heiLiuBo',   name: '黑六勃',     tier: 97,  zy: true,  cake: 'zhuangyuan' },
  wuHong:     { key: 'wuHong',     name: '五红（五王）', tier: 96, zy: true, cake: 'zhuangyuan' },
  wuZi:       { key: 'wuZi',       name: '五子登科',   tier: 95,  zy: true,  cake: 'zhuangyuan' },
  siDianHong: { key: 'siDianHong', name: '四点红',     tier: 94,  zy: true,  cake: 'zhuangyuan' },
  duiTang:    { key: 'duiTang',    name: '对堂',       tier: 80,  zy: false, cake: 'duitang' },
  sanHong:    { key: 'sanHong',    name: '三红',       tier: 70,  zy: false, cake: 'sanhong' },
  siJin:      { key: 'siJin',      name: '四进',       tier: 60,  zy: false, cake: 'sijin' },
  erJu:       { key: 'erJu',       name: '二举',       tier: 50,  zy: false, cake: 'erju' },
  yiXiu:      { key: 'yiXiu',      name: '一秀',       tier: 40,  zy: false, cake: 'yixiu' },
  none:       { key: 'none',       name: '无',         tier: 0,   zy: false, cake: null }
};

var CN = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'];
function cn(n) { return CN[n] || String(n); }
