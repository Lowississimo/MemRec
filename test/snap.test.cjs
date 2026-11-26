const test = require('node:test');
const assert = require('node:assert/strict');
const { edgeTargets, snap, grabEdge } = require('../src/core/snap.js');

const segs = [
  { id: 'a', start: 10, end: 20 },
  { id: 'b', start: 30, end: 40 },
];

test('edgeTargets lists video bounds and segment edges, sorted and unique', () => {
  assert.deepEqual(edgeTargets(segs, 100), [0, 10, 20, 30, 40, 100]);
});

test('edgeTargets can leave out the dragged segment and add extra times', () => {
  assert.deepEqual(edgeTargets(segs, 100, { excludeId: 'a', extra: [55, NaN] }), [0, 30, 40, 55, 100]);
});

test('edgeTargets works without a known duration', () => {
  assert.deepEqual(edgeTargets([], 0), [0]);
});

test('snap moves to the nearest target inside the threshold', () => {
  assert.deepEqual(snap(29.6, [20, 30], 0.5), { time: 30, target: 30 });
  assert.deepEqual(snap(20.3, [20, 20.5], 1), { time: 20.5, target: 20.5 });
});

test('snap leaves the time alone when nothing is close', () => {
  assert.deepEqual(snap(25, [20, 30], 0.5), { time: 25, target: null });
});

test('snap is off with a zero or invalid threshold', () => {
  assert.deepEqual(snap(29.9, [30], 0), { time: 29.9, target: null });
  assert.deepEqual(snap(29.9, [30], NaN), { time: 29.9, target: null });
});

test('grabEdge picks the closest edge within the threshold', () => {
  assert.deepEqual(grabEdge(segs, 20.2, 0.5), { id: 'a', which: 'end' });
  assert.deepEqual(grabEdge(segs, 29.9, 0.5), { id: 'b', which: 'start' });
});

test('grabEdge falls back to the nearer edge of the segment under the time', () => {
  assert.deepEqual(grabEdge(segs, 12, 0.5), { id: 'a', which: 'start' });
  assert.deepEqual(grabEdge(segs, 18, 0.5), { id: 'a', which: 'end' });
});

test('grabEdge returns null on empty space', () => {
  assert.equal(grabEdge(segs, 25, 0.5), null);
});
