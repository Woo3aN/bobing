import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomDO } from './src/worker.js';
import { frame, record } from './src/turn.mjs';

async function setup(quotas) {
  const messages = [];
  const clients = ['A', 'B'].map(pid => ({
    deserializeAttachment: () => ({ pid }),
    send: data => messages.push(JSON.parse(data))
  }));
  const room = new RoomDO({
    getWebSockets: () => clients,
    storage: { async put() {}, async deleteAlarm() {} }
  }, {});
  const r = room.rec = { v: 2, host: 'A', roster: [{id:'A'}, {id:'B'}], events: [] };
  const send = (i, m) => room.webSocketMessage(clients[i], JSON.stringify(m));
  await send(0, { t:'start', quotas });
  return {r, clients, messages, send};
}
const roll = { t:'roll', gen:0, turn:0, s:0 };

test('无点数请求可掷骰，服务器忽略客户端指定的点数', async () => {
  const {r, send, messages} = await setup({yixiu: 7, erju: -3});
  assert.equal(r.pool.yixiu, 7);
  assert.equal(r.pool.erju, 16);
  await send(0, roll);
  await send(1, {...roll, turn:1, s:1, d:[99]});
  assert.equal(r.events.length, 2);
  for (const e of r.events) {
    assert.equal(e.d.length, 6);
    assert.ok(e.d.every(x => Number.isInteger(x) && x >= 1 && x <= 6));
  }
  const last = messages.at(-1);
  assert.equal(last.t, 'delta');
  assert.equal(last.from, 1);
  assert.equal(last.r.events, undefined);
  assert.deepEqual(last.event.d, r.events[1].d);
  await send(1, {t:'sync'});
  assert.equal(messages.at(-1).r.events.length, 2);
});

test('乱序、越座、重复与旧局请求不推进回合', async () => {
  const {r, send} = await setup();
  await send(1, {...roll, s:1});
  await send(1, roll);
  assert.equal(r.events.length, 0);
  await Promise.all([send(0, roll), send(0, roll)]);
  assert.equal(r.events.length, 1);
  await send(0, {t:'reset'});
  assert.equal(r.phase, undefined);
  assert.equal(r.pool, undefined);
  await send(0, {t:'start'});
  await send(0, roll);
  assert.equal(r.events.length, 0);
  await send(0, {...roll, gen:1});
  assert.equal(r.events.length, 1);
});

test('观战只读，跳过也占一个回合', async () => {
  const {r, clients, send} = await setup();
  clients[0].deserializeAttachment = () => ({pid:'A',spec:true});
  await send(0, roll);
  assert.equal(r.events.length, 0);
  r.lastAct[0] -= 20000;
  await send(1, {...roll, t:'skip'});
  assert.deepEqual(r.events, [{s:0,skip:true}]);
  assert.equal(r.current, 1);
});

test('奖池发完且状元出现后，每人再博一把，结束后拒绝续掷', async () => {
  const {r, send} = await setup({duitang:1,sanhong:0,sijin:0,erju:0,yixiu:0});
  record(r, {s:0,d:[1,2,3,4,5,6]});
  assert.equal(r.phase, 'playing');
  record(r, {s:1,d:[4,4,4,4,1,1]});
  assert.equal(r.phase, 'final');
  await send(0, {...roll,turn:2});
  assert.equal(r.remaining, 1);
  await send(1, {...roll,s:1,turn:3});
  assert.equal(r.phase, 'over');
  await send(0, {...roll,turn:4});
  assert.equal(r.events.length, 4);
});

test('增量帧不随历史长度线性增长', async () => {
  const {r} = await setup();
  r.events = Array.from({length:250}, (_,i) => ({s:i%2,d:[1,2,3,4,5,6]}));
  const full = Buffer.byteLength(frame(r,false));
  const delta = Buffer.byteLength(frame(r,true));
  console.log({full,delta});
  assert.ok(delta < full / 10);
});
