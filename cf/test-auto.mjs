import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomDO } from './src/worker.js';

const socket = { deserializeAttachment: () => ({ pid: 'A' }), send() {} };

function makeRoom(auto) {
  const ctx = { getWebSockets: () => [socket], storage: { async put() {} } };
  const room = new RoomDO(ctx, { OFFLINE_MS: 10000 });
  room.rec = { started: true, roster: [{ id: 'A' }, { id: 'B' }], events: [], auto };
  return room;
}

for (const seat of [0, 1]) {
  test('仅座位 ' + seat + ' 托管时保留实际次数', () => {
    const room = makeRoom({ [seat]: { cnt: 1, at: Date.now() } });
    room.markOffline();
    assert.equal(room.rec.auto[seat].cnt, 1);
  });
}

test('全员托管才补满，重复结算不再改变状态', () => {
  const room = makeRoom({ 0: { cnt: 1 }, 1: { cnt: 3 } });
  assert.equal(room.settleAllAuto(), true);
  assert.deepEqual(Object.values(room.rec.auto).map(a => a.cnt), [5, 5]);
  assert.equal(room.settleAllAuto(), false);
});

test('全员托管时忽略跳过请求', async () => {
  const at = Date.now();
  const room = makeRoom({ 0: { cnt: 1, at }, 1: { cnt: 2, at } });
  await room.webSocketMessage(socket, JSON.stringify({ t: 'skip', s: 1 }));
  assert.deepEqual(room.rec.events, []);
});

test('仍有自由玩家时按配置的超时时间标记移出', async () => {
  const room = makeRoom({ 1: { cnt: 5, at: Date.now() - 20000 } });
  await room.webSocketMessage(socket, JSON.stringify({ t: 'skip', s: 1 }));
  assert.deepEqual(room.rec.events, [{ s: 1, skip: true }]);
  assert.equal(room.rec.left.kicked, true);
});
