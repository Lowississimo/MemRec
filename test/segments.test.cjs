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

const at = (now) => opts({ now });

test('a new part goes on top and leaves the one underneath whole', () => {
  let list = S.paint([], { start: 10, end: 20, status: 'learned' }, at(1)).segments;
  list = S.paint(list, { start: 15, end: 25, status: 'shaky' }, at(2)).segments;
  assert.deepEqual(ranges(list), [
    [10, 20, 'learned'],
    [15, 25, 'shaky'],
  ]);
  assert.equal(S.at(list, 17).status, 'shaky'); // the newer one shows
  assert.equal(S.at(list, 12).status, 'learned');
  assert.deepEqual(
    S.visible(list).map((p) => [p.start, p.end, p.status]),
    [
      [10, 15, 'learned'],
      [15, 25, 'shaky'],
    ]
  );
});

test('changing a status does not change the layer order', () => {
  let list = S.paint([], { start: 0, end: 60, status: 'new' }, at(1)).segments;
  list = S.paint(list, { start: 20, end: 30, status: 'learned' }, at(2)).segments;
  const bottom = list[0].id;
  list = S.setStatus(list, bottom, 'learned', 3);
  assert.equal(S.at(list, 25).id, list[1].id);
  assert.equal(list.length, 2); // nothing merged
  assert.deepEqual(S.toPercent(list, 100).map((p) => p.id), [bottom, list[1].id]);
});

test('resize keeps the layer and does not cut neighbours', () => {
  let list = S.paint([], { start: 0, end: 10, status: 'new' }, at(1)).segments;
  list = S.paint(list, { start: 10, end: 20, status: 'learned' }, at(2)).segments;
  const id = list[1].id;
  list = S.resize(list, id, 8, 20, at(3)).segments;
  assert.deepEqual(ranges(list), [
    [0, 10, 'new'],
    [8, 20, 'learned'],
  ]);
  assert.equal(S.find(list, id).createdAt, 2);
  assert.equal(S.at(list, 9).id, id);
});

test('stats count overlapping time once, by the top part', () => {
  let list = S.paint([], { start: 0, end: 30, status: 'learned' }, at(1)).segments;
  list = S.paint(list, { start: 20, end: 40, status: 'new' }, at(2)).segments;
  const st = S.stats(list, 100);
  assert.equal(st.learned, 20);
  assert.equal(st.new, 20);
  assert.equal(st.marked, 40);
  assert.equal(st.count, 2);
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

test('nearest finds the part to loop even off a part', () => {
  let list = S.paint([], { start: 10, end: 20 }, opts()).segments;
  list = S.paint(list, { start: 40, end: 50 }, opts()).segments;
  assert.equal(S.nearest(list, 15).start, 10); // on a part
  assert.equal(S.nearest(list, 20).start, 10); // just marked: playhead at its end
  assert.equal(S.nearest(list, 35).start, 10); // the last part heard
  assert.equal(S.nearest(list, 5).start, 10); // before every part: the first one
  assert.equal(S.nearest(list, 99).start, 40);
  assert.equal(S.nearest([], 5), null);
});

test('a chain skips the gaps between parts', () => {
  const parts = [
    { id: 'a', start: 10, end: 20, status: 'new' },
    { id: 'b', start: 30, end: 40, status: 'new' },
    { id: 'c', start: 60, end: 70, status: 'new' },
  ];
  assert.equal(S.gapJump(parts, 15), null); // inside a part
  assert.equal(S.gapJump(parts, 20), 30); // end of a: on to b
  assert.equal(S.gapJump(parts, 45), 60);
  assert.equal(S.gapJump(parts, 5), null); // before the first part
  assert.equal(S.gapJump(parts, 75), null); // after the last: the loop ends there
  assert.equal(S.gapJump(parts.slice(0, 1), 25), null);
  assert.equal(S.heardLength(parts), 30);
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
