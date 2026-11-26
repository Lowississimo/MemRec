const test = require('node:test');
const assert = require('node:assert/strict');
const { createLooper, pauseMs, SEEK_GUARD_MS } = require('../src/core/looper.js');

function fakeVideo(duration = 100) {
  return {
    currentTime: 0,
    duration,
    paused: true,
    ended: false,
    play() {
      this.paused = false;
      return Promise.resolve();
    },
    pause() {
      this.paused = true;
    },
  };
}

const SEG = { id: 's1', start: 10, end: 20 };

function setup(pause = 5000) {
  const video = fakeVideo();
  const events = [];
  const passes = [];
  const looper = createLooper({
    video,
    onChange: (snap) => events.push(snap),
    onPass: (id) => passes.push(id),
  });
  looper.start(SEG, pause, 0);
  return { video, looper, events, passes };
}

test('start seeks to the segment start and plays', () => {
  const { video, looper } = setup();
  assert.equal(video.currentTime, 10);
  assert.equal(video.paused, false);
  assert.equal(looper.state, 'playing');
  assert.equal(looper.segmentId, 's1');
});

test('reaching the end pauses, counts down, then replays', () => {
  const { video, looper, passes } = setup(5000);
  video.currentTime = 15;
  looper.tick(1000);
  assert.equal(looper.state, 'playing');

  video.currentTime = 20;
  looper.tick(2000);
  assert.equal(looper.state, 'waiting');
  assert.equal(video.paused, true);
  assert.deepEqual(passes, ['s1']);

  looper.tick(4000);
  assert.equal(looper.snapshot().remainingMs, 3000);
  assert.equal(looper.state, 'waiting');

  looper.tick(7000);
  assert.equal(looper.state, 'playing');
  assert.equal(video.currentTime, 10);
  assert.equal(video.paused, false);
  assert.equal(looper.snapshot().passes, 1);
});

test('with no pause the segment restarts immediately', () => {
  const { video, looper } = setup(0);
  video.currentTime = 20;
  looper.tick(1000);
  assert.equal(looper.state, 'playing');
  assert.equal(video.currentTime, 10);
});

test('pressing play during the pause starts the next pass right away', () => {
  const { video, looper } = setup(5000);
  video.currentTime = 20;
  looper.tick(1000);
  assert.equal(looper.state, 'waiting');
  video.play();
  looper.tick(1100);
  assert.equal(looper.state, 'playing');
  assert.equal(video.currentTime, 10);
});

test('skipWait replays immediately', () => {
  const { video, looper } = setup(5000);
  video.currentTime = 20;
  looper.tick(1000);
  looper.skipWait(1200);
  assert.equal(looper.state, 'playing');
  assert.equal(video.currentTime, 10);
});

test('seeking away from the segment stops the loop', () => {
  const { video, looper } = setup();
  video.currentTime = 50;
  assert.equal(looper.tick(SEEK_GUARD_MS + 10), 'stopped');
  assert.equal(looper.state, 'idle');
});

test('position checks are ignored right after our own seek', () => {
  const { video, looper } = setup();
  video.currentTime = 50; // stale position reported just after seeking
  assert.equal(looper.tick(100), null);
  assert.equal(looper.state, 'playing');
});

test('small drift around the segment does not stop the loop', () => {
  const { video, looper } = setup();
  video.currentTime = 9.5;
  looper.tick(SEEK_GUARD_MS + 10);
  assert.equal(looper.state, 'playing');
});

test('a segment ending at the video end stops just before it', () => {
  const video = fakeVideo(30);
  const looper = createLooper({ video });
  looper.start({ id: 'end', start: 25, end: 30 }, 1000, 0);
  video.currentTime = 29.7;
  looper.tick(SEEK_GUARD_MS + 10);
  assert.equal(looper.state, 'waiting');
});

test('updateSegment changes the bounds of the active loop', () => {
  const { video, looper } = setup(0);
  looper.updateSegment({ id: 's1', start: 12, end: 18 });
  video.currentTime = 18;
  looper.tick(SEEK_GUARD_MS + 10);
  assert.equal(video.currentTime, 12);
  looper.updateSegment({ id: 'other', start: 0, end: 1 });
  assert.equal(looper.snapshot().segmentId, 's1');
});

test('onPass may stop the loop; the video then stays where it is', () => {
  const video = fakeVideo();
  let looper;
  looper = createLooper({ video, onPass: () => looper.stop() });
  looper.start({ id: 'a', start: 10, end: 20 }, 1000, 0);
  video.currentTime = 20;
  assert.equal(looper.tick(1000), null);
  assert.equal(looper.state, 'idle');
  assert.equal(video.currentTime, 20);
});

test('stop returns to idle and tick does nothing', () => {
  const { video, looper } = setup();
  looper.stop();
  video.currentTime = 20;
  assert.equal(looper.tick(5000), null);
  assert.equal(looper.state, 'idle');
});

test('pauseMs follows the pause settings', () => {
  const seg = { start: 10, end: 18 };
  assert.equal(pauseMs(seg, { pauseMode: 'auto', pauseMultiplier: 1 }), 8000);
  assert.equal(pauseMs(seg, { pauseMode: 'auto', pauseMultiplier: 1.5 }), 12000);
  assert.equal(pauseMs(seg, { pauseMode: 'fixed', pauseSeconds: 3 }), 3000);
  assert.equal(pauseMs(seg, { pauseMode: 'off' }), 0);
  assert.equal(pauseMs({ start: 0, end: 1000 }, { pauseMode: 'auto', pauseMultiplier: 1 }), 120000);
  assert.equal(pauseMs(seg, { pauseMode: 'fixed', pauseSeconds: -4 }), 0);
});
