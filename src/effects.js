/* ============================================================================
   ⑧ 特效
   ============================================================================ */
var fxTimer = null;
function playFx(grade, entry) {
  if (!grade.zy && !(entry && entry.action === '夺状元')) return;
  var fx = document.getElementById('fx');
  var title = document.getElementById('fx-title');
  var tip = document.getElementById('fx-tip');
  title.textContent = grade.name;
  if (entry && entry.action === '夺状元') tip.textContent = entry.msg;
  else if (entry && entry.action === '得状元') tip.textContent = '状元到手！' + grade.label;
  else tip.textContent = grade.label;
  var old = fx.querySelectorAll('.conf');
  for (var i = 0; i < old.length; i++) old[i].remove();
  var n = grade.tier >= 100 ? 90 : (grade.tier >= 97 ? 70 : 50);
  for (var k = 0; k < n; k++) {
    var s = document.createElement('span');
    s.className = 'conf';
    var a = Math.random() * Math.PI * 2, dist = 120 + Math.random() * 380;
    s.style.setProperty('--dx', (Math.cos(a) * dist).toFixed(0) + 'px');
    s.style.setProperty('--dy', (Math.sin(a) * dist - 80 + Math.random() * 260).toFixed(0) + 'px');
    s.style.setProperty('--rot', (Math.random() * 900 - 450).toFixed(0) + 'deg');
    s.style.setProperty('--delay', (Math.random() * 0.35).toFixed(2) + 's');
    s.style.setProperty('--dur', (1.1 + Math.random() * 0.9).toFixed(2) + 's');
    s.style.background = Math.random() < 0.45
      ? 'linear-gradient(160deg,#ffe9b0,#e8b84b)'
      : 'linear-gradient(160deg,#ffb1b1,var(--red))';
    fx.appendChild(s);
  }
  fx.classList.remove('show'); void fx.offsetWidth; fx.classList.add('show');
  clearTimeout(fxTimer);
  fxTimer = setTimeout(function () { fx.classList.remove('show'); }, 2300);
}

function toast(msg) {
  var t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(t.__t);
  t.__t = setTimeout(function () { t.classList.remove('show'); }, 2200);
}
