import { evaluate, QUOTA_DEFAULT } from './rules.generated.mjs';

// 新版房间在首帧协商。旧房间的回放格式保持不变。
function dice() {
  const result = [];
  const bytes = new Uint8Array(8);
  while (result.length < 6) {
    crypto.getRandomValues(bytes);
    for (const x of bytes) {
      if (x < 252) result.push(x % 6 + 1); // 252 是 6 的倍数，避免取模偏差
      if (result.length === 6) break;
    }
  }
  return result;
}

export function prepare(r, m, pid, spectator, send) {
  if (!m || typeof m !== 'object') return false;
  if (m.t === 'sync') {
    send(JSON.stringify({ t: 'room', r }));
    return false;
  }
  if (spectator) return false;
  if (r.v !== 2) return true;
  const seat = r.roster.findIndex(p => p.id === pid);
  if (seat < 0) return false;
  if (m.t === 'start') {
    if (pid !== r.host || r.started || r.roster.length < 2) return false;
    const q = m.quotas || QUOTA_DEFAULT;
    r.quotas = { ...QUOTA_DEFAULT };
    for (const k of Object.keys(r.quotas)) {
      if (Number.isInteger(q[k]) && q[k] >= 0 && q[k] <= 99) r.quotas[k] = q[k];
    }
    r.pool = { ...r.quotas };
    r.phase = 'playing';
    r.current = 0;
    r.hasWinner = false;
    return true;
  }
  if (m.t === 'bye') {
    if (r.phase !== 'over') m.done = false;
    return true;
  }
  if (m.t !== 'roll' && m.t !== 'skip') return true;
  if (!r.started || r.phase === 'over' || m.gen !== (r.gen || 0) ||
      m.turn !== r.events.length || m.s !== r.current) {
    send(JSON.stringify({ t: 'room', r }));
    return false;
  }
  if (m.t === 'roll') {
    if (seat !== m.s) m.a = 1;
    m.d = dice(); // 永远忽略请求中的点数
  }
  return true;
}

export function record(r, event) {
  r.events.push(event);
  if (r.v !== 2) return;
  r.current = (event.s + 1) % r.roster.length;
  if (r.phase === 'final') {
    if (--r.remaining === 0) r.phase = 'over';
    return;
  }
  if (event.skip) return;
  const grade = evaluate(event.d);
  if (grade.zy) r.hasWinner = true;
  else if (r.pool[grade.cake] > 0) r.pool[grade.cake]--;
  if (r.hasWinner && Object.values(r.pool).every(n => n === 0)) {
    r.phase = 'final';
    r.remaining = r.roster.length;
  }
}

export function clearRound(r) {
  if (r.v !== 2) return;
  for (const key of ['phase', 'pool', 'remaining', 'quotas', 'hasWinner', 'current']) {
    delete r[key];
  }
}

export function frame(r, incremental) {
  if (r.v !== 2 || !incremental) return JSON.stringify({ t: 'room', r });
  const { events, ...meta } = r;
  return JSON.stringify({ t: 'delta', from: events.length - 1, event: events.at(-1), r: meta });
}
