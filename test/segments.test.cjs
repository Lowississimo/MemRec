const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../src/core/segments.js');

let n = 0;
const opts = (extra = {}) => ({ now: 1000, makeId: () => 'id' + ++n, ...extra });
const ranges = (list) => list.map((s) => [s.start, s.end, s.status]);

test('paint adds a segment to an empty timeline', () => {
  const { segments, segment } = S.paint([], { start: 10, end: 20, status: 'learned' }, opts());
  assert.deepEqual(ranges(segments), [[10, 20, 'learned']]);
  assert.equal(segment.plays, 0);
  assert.equal(segment.createdAt, 1000);
});

test('paint swaps reversed bounds and clamps to the video', () => {
  const { segment } = S.paint([], { start: 130, end: 110 }, opts({ duration: 120 }));
  assert.deepEqual([segment.start, segment.end, segment.status], [110, 120, 'new']);
});

test('paint rejects ranges that are too short or invalid', () => {
  assert.throws(() => S.paint([], { start: 5, end: 5.1 }, opts()), RangeError);
  assert.throws(() => S.paint([], { start: 'x', end: 9 }, opts()), RangeError);
  assert.throws(() => S.paint([], { start: 1, end: 9, status: 'blue' }, opts()), TypeError);
});

test('painting over the end of a segment trims it', () => {
  let list = S.paint([], { start: 10, end: 20, status: 'learned' }, opts()).segments;
  list = S.paint(list, { start: 15, end: 25, status: 'shaky' }, opts()).segments;
  assert.deepEqual(ranges(list), [
    [10, 15, 'learned'],
    [15, 25, 'shaky'],
  ]);
});

test('painting over the start of a segment trims it', () => {
  let list = S.paint([], { start: 10, end: 20, status: 'learned' }, opts()).segments;
  list = S.paint(list, { start: 5, end: 12, status: 'new' }, opts()).segments;
  assert.deepEqual(ranges(list), [
    [5, 12, 'new'],
    [12, 20, 'learned'],
  ]);
});

test('painting inside a segment splits it and gives the right half a new id', () => {
  let list = S.paint([], { start: 0, end: 60, status: 'new' }, opts()).segments;
  const originalId = list[0].id;
  const res = S.paint(list, { start: 20, end: 30, status: 'learned' }, opts());
  assert.deepEqual(ranges(res.segments), [
    [0, 20, 'new'],
    [20, 30, 'learned'],
    [30, 60, 'new'],
  ]);
  const [left, , right] = res.segments;
  assert.equal(left.id, originalId);
  assert.notEqual(right.id, originalId);
  assert.equal(new Set(res.segments.map((s) => s.id)).size, 3);
});

test('painting over whole segments replaces them', () => {
  let list = S.paint([], { start: 10, end: 20, status: 'learned' }, opts()).segments;
  list = S.paint(list, { start: 30, end: 40, status: 'shaky' }, opts()).segments;
  list = S.paint(list, { start: 5, end: 45, status: 'new' }, opts()).segments;
  assert.deepEqual(ranges(list), [[5, 45, 'new']]);
});

test('slivers shorter than MIN_LENGTH are dropped', () => {
  let list = S.paint([], { start: 10, end: 20, status: 'learned' }, opts()).segments;
  list = S.paint(list, { start: 10.1, end: 19.9, status: 'shaky' }, opts()).segments;
  assert.deepEqual(ranges(list), [[10.1, 19.9, 'shaky']]);
});

test('paint never leaves overlaps (randomized)', () => {
  const statuses = S.STATUSES;
  let list = [];
  let seed = 42;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  for (let i = 0; i < 500; i++) {
    const a = rand() * 300;
    const b = a + 0.3 + rand() * 40;
    list = S.paint(list, { start: a, end: b, status: statuses[i % 3] }, opts({ duration: 300 })).segments;
    for (let j = 1; j < list.length; j++) {
      assert.ok(list[j - 1].end <= list[j].start + 1e-9, 'overlap after step ' + i);
    }
    for (const s of list) assert.ok(s.end - s.start >= S.MIN_LENGTH - 1e-9);
    assert.equal(new Set(list.map((s) => s.id)).size, list.length);
  }
});

test('resize moves bounds and trims neighbours', () => {
  let list = S.paint([], { start: 0, end: 10, status: 'new' }, opts()).segments;
  list = S.paint(list, { start: 10, end: 20, status: 'learned' }, opts()).segments;
  const id = list[1].id;
  list = S.resize(list, id, 8, 20, opts()).segments;
  assert.deepEqual(ranges(list), [
    [0, 8, 'new'],
    [8, 20, 'learned'],
  ]);
  assert.equal(S.find(list, id).start, 8);
});

test('setStatus, nextStatus, addPlay and remove', () => {
  let list = S.paint([], { start: 0, end: 10, status: 'new' }, opts()).segments;
  const id = list[0].id;
  list = S.setStatus(list, id, 'shaky', 5);
  assert.equal(list[0].status, 'shaky');
  assert.equal(S.nextStatus('new'), 'shaky');
  assert.equal(S.nextStatus('shaky'), 'learned');
  assert.equal(S.nextStatus('learned'), 'new');
  list = S.addPlay(S.addPlay(list, id), id);
  assert.equal(list[0].plays, 2);
  assert.deepEqual(S.remove(list, id), []);
  assert.throws(() => S.setStatus(list, id, 'nope'), TypeError);
});

test('at finds the segment under a time (end exclusive)', () => {
  const list = S.paint([], { start: 10, end: 20 }, opts()).segments;
  assert.equal(S.at(list, 10).start, 10);
  assert.equal(S.at(list, 19.99).start, 10);
  assert.equal(S.at(list, 20), null);
  assert.equal(S.at(list, 5), null);
});

test('stats totals statuses, learned share and coverage', () => {
  let list = S.paint([], { start: 0, end: 30, status: 'learned' }, opts()).segments;
  list = S.paint(list, { start: 30, end: 40, status: 'shaky' }, opts()).segments;
  list = S.paint(list, { start: 40, end: 60, status: 'new' }, opts()).segments;
  const st = S.stats(list, 120);
  assert.equal(st.learned, 30);
  assert.equal(st.shaky, 10);
  assert.equal(st.new, 20);
  assert.equal(st.marked, 60);
  assert.equal(st.learnedShare, 0.5);
  assert.equal(st.coverage, 0.5);
  assert.equal(S.stats([], 0).coverage, null);
  assert.equal(S.stats([], 0).videoShare, null);
  assert.equal(S.stats([{ id: 'a', start: 0, end: 30, status: 'learned' }], 120).videoShare, 0.25);
});

test('toPercent maps segments onto a bar', () => {
  const list = S.paint([], { start: 30, end: 60, status: 'learned' }, opts()).segments;
  const [p] = S.toPercent(list, 120);
  assert.equal(p.left, 25);
  assert.equal(p.width, 25);
  assert.deepEqual(S.toPercent(list, NaN), []);
});

test('formatTime and parseTime', () => {
  assert.equal(S.formatTime(65.34), '1:05.3');
  assert.equal(S.formatTime(59.96), '1:00.0');
  assert.equal(S.formatTime(3725), '1:02:05.0');
  assert.equal(S.formatTime(65.34, { tenths: false }), '1:05');
  assert.equal(S.formatTime(-3), '0:00.0');
  assert.equal(S.parseTime('1:05.3'), 65.3);
  assert.equal(S.parseTime('1:05,3'), 65.3);
  assert.equal(S.parseTime('90'), 90);
  assert.equal(S.parseTime('1:02:03'), 3723);
  assert.ok(Number.isNaN(S.parseTime('abc')));
  assert.ok(Number.isNaN(S.parseTime('1:2:3:4')));
});
