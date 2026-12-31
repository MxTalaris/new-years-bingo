import test from 'node:test';
import assert from 'node:assert/strict';
import * as g from '../js/game.js';
import { IDEAS } from '../js/ideas.js';
import { encodeCard, decodeCard } from '../js/cards.js';

function room(n) {
  const r = g.createRoom({ code: 'BCDF', pid: 'p0', name: 'P0' });
  for (let i = 1; i < n; i++) g.addPlayer(r, `p${i}`, `P${i}`);
  return r;
}
function write(r) {
  r.players.forEach((p) => assert.ok(g.submitCards(r, p.pid,
    Array.from({ length: p.quota }, (_, i) => (i === 1 ? { surprise: true } : { text: `${p.name} does ${i}`, comment: 'why' })))));
}

test('activities per player follow the player count, and can be lowered', () => {
  const r = room(5);
  assert.equal(g.perPlayer(r), 4);
  assert.equal(g.viewFor(r, 'p0').placeholders, 4);
  g.setPer(r, 2);
  assert.equal(g.viewFor(r, 'p0').placeholders, 14);
  g.setPer(r, 99);
  assert.equal(g.perPlayer(r), 4);
  g.addPlayer(r, 'p5', 'x'); g.addPlayer(r, 'p6', 'x');
  assert.equal(g.perPlayer(r), 3);
  assert.equal(r.players.at(-1).name, 'x 2');
});

test('there are enough unique ideas', () => {
  assert.ok(IDEAS.length >= 60);
  assert.equal(new Set(IDEAS.map((t) => t.toLowerCase())).size, IDEAS.length);
  assert.ok(IDEAS.every((t) => t.length <= g.TEXT_MAX));
});

for (const n of [1, 2, 5, 7, 23, 24]) {
  test(`a full game with ${n} players gives everyone the same activities in 24 cells`, () => {
    const r = room(n);
    g.startWriting(r);
    assert.equal(g.startCeremony(r, IDEAS), false);
    write(r);
    assert.ok(g.startCeremony(r, IDEAS));
    const total = r.total;
    let clicks = 0;
    while (r.phase === 'ceremony') { g.advance(r, IDEAS); assert.ok(++clicks <= 25); }
    assert.equal(clicks, total + 1);
    const shared = r.drawn.map((c) => c.id).sort();
    for (const p of r.players) {
      assert.equal(p.board.filter(Boolean).length, 24);
      assert.equal(new Set(p.board.map((c) => c.text)).size, 24);
      assert.ok(p.board.every((c) => c.text));
      assert.deepEqual(p.board.filter((c) => c.color >= 0).map((c) => c.id).sort(), shared);
    }
  });
}

test('latecomers only get what still fits, and catch up mid-ceremony', () => {
  const r = room(5);
  g.startWriting(r);
  assert.equal(g.addPlayer(r, 'late', 'Late').quota, 4);
  assert.equal(g.addPlayer(r, 'later', 'Later').quota, 0);
  write(r);
  g.startCeremony(r, IDEAS);
  g.advance(r, IDEAS); g.advance(r, IDEAS); g.advance(r, IDEAS);
  assert.equal(g.addPlayer(r, 'last', 'Last').board.filter(Boolean).length, 2);
});

test('bad submissions and removed players are refused', () => {
  const r = room(12);
  g.startWriting(r);
  assert.equal(g.submitCards(r, 'p1', [{ text: 'a' }]), false);
  assert.equal(g.submitCards(r, 'p1', [{ text: 'a' }, { text: '   ' }]), false);
  assert.equal(g.submitCards(r, 'p1', 'nope'), false);
  assert.equal(g.submitCards(r, 'p1', [{ text: 'a'.repeat(500) }, { surprise: true }]), true);
  assert.equal(g.findPlayer(r, 'p1').cards[0].text.length, g.TEXT_MAX);
  g.removePlayer(r, 'p2', true);
  assert.equal(g.addPlayer(r, 'p2', 'again').error, 'removed');
});

test('views never leak player ids or other cards', () => {
  const r = room(3);
  g.startWriting(r); write(r);
  const seen = JSON.stringify(g.viewFor(r, 'p1'));
  assert.ok(!seen.includes('"p0"') && !seen.includes('P0 does'));
});

test('lines use the bonus space', () => {
  const cells = Array.from({ length: 24 }, () => ({ doneAt: 0 }));
  assert.equal(g.completedLines(cells).length, 0);
  [10, 11, 12, 13].forEach((i) => { cells[i].doneAt = 1; });
  assert.deepEqual(g.completedLines(cells), [[10, 11, 12, 13, 14]]);
});

test('a backup link restores the whole card, and rejects rubbish', async () => {
  const card = {
    id: 'abc', year: 2027, owner: 'Zoë 🎉',
    cells: Array.from({ length: 24 }, (_, i) => ({ text: `Do ${i} ção`, comment: 'c', by: 'Ana', color: i % 6, surprise: i === 3, doneAt: i === 2 ? 1700000000000 : 0, note: i === 2 ? 'fun' : '' })),
  };
  assert.deepEqual(await decodeCard(await encodeCard(card)), card);
  assert.deepEqual(await decodeCard(`look: https://x.io/#card=${await encodeCard(card)} bye`), card);
  assert.equal(await decodeCard('hello'), null);
  assert.equal(await decodeCard('zAAAA'), null);
  assert.equal(await decodeCard(''), null);
});
