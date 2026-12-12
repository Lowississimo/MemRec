/*
 * A ten-minute "video" without a video file: a real <video> element whose
 * currentTime, duration, paused, play() and pause() are driven by a clock,
 * with the picture drawn on a canvas (a lyrics screen). MEMREC talks to it
 * exactly as it talks to a video on YouTube.
 */
(function () {
  'use strict';
  const DURATION = 600;
  const video = document.querySelector('#movie_player video');
  const canvas = document.getElementById('screen');
  const ctx = canvas.getContext('2d');
  const bar = document.querySelector('.ytp-progress-bar');
  const played = document.querySelector('.ytp-play-progress');
  const scrubber = document.querySelector('.ytp-scrubber-container');
  const timeText = document.getElementById('time');
  const playBtn = document.getElementById('play');

  let t = 0;
  let playing = false;
  let seeking = false;
  let last = performance.now();
  let lastUpdate = 0;
  let rate = 1; // the recorder speeds up long stretches

  const fire = (type) => video.dispatchEvent(new Event(type));

  Object.defineProperties(video, {
    duration: { get: () => DURATION },
    currentTime: {
      get: () => t,
      set: (v) => {
        t = Math.min(DURATION, Math.max(0, Number(v) || 0));
        seeking = true;
        fire('seeking');
        setTimeout(() => {
          seeking = false;
          fire('seeked');
          fire('timeupdate');
        }, 30);
      },
    },
    paused: { get: () => !playing },
    ended: { get: () => t >= DURATION },
    seeking: { get: () => seeking },
    readyState: { get: () => 4 },
    play: {
      value: () => {
        playing = true;
        fire('play');
        return Promise.resolve();
      },
    },
    pause: {
      value: () => {
        playing = false;
        fire('pause');
      },
    },
  });

  // ----- picture: one lyric line every 6 seconds
  const WORDS = ['morning', 'river', 'light', 'paper', 'window', 'quiet', 'garden', 'echo', 'silver', 'road', 'ember', 'harbour'];
  function line(i) {
    const a = WORDS[i % WORDS.length];
    const b = WORDS[(i * 5 + 3) % WORDS.length];
    const c = WORDS[(i * 7 + 1) % WORDS.length];
    return `the ${a} and the ${b}, the ${c}`;
  }
  function fmt(sec) {
    const s = Math.floor(sec);
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  function draw() {
    const w = canvas.width;
    const h = canvas.height;
    const hue = 200; // a still background keeps the GIFs small
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, `hsl(${hue} 45% 18%)`);
    g.addColorStop(1, `hsl(${(hue + 60) % 360} 50% 10%)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const i = Math.floor(t / 6);
    const verse = Math.floor(i / 4) + 1;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.font = '600 30px "Bricolage Grotesque", sans-serif';
    ctx.fillText(`Verse ${verse} · line ${(i % 4) + 1}`, w / 2, h / 2 - 70);
    ctx.fillStyle = '#fff';
    ctx.font = '800 58px "Bricolage Grotesque", sans-serif';
    ctx.fillText(line(i), w / 2, h / 2 + 10);
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.font = '600 34px "Bricolage Grotesque", sans-serif';
    ctx.fillText(line(i + 1), w / 2, h / 2 + 80);
    // how far through the line: a thin bar under it
    const k = (t % 6) / 6;
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.fillRect(w / 2 - 240, h / 2 + 30, 480 * k, 4);
  }

  function paintControls() {
    const p = (t / DURATION) * 100;
    played.style.width = p + '%';
    scrubber.style.left = p + '%';
    timeText.textContent = fmt(t) + ' / ' + fmt(DURATION);
    playBtn.classList.toggle('playing', playing);
  }

  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (playing && !seeking) {
      t = Math.min(DURATION, t + dt * rate);
      if (t >= DURATION) {
        playing = false;
        fire('ended');
      }
      if (now - lastUpdate > 250) {
        lastUpdate = now;
        fire('timeupdate');
      }
    }
    draw();
    paintControls();
    requestAnimationFrame(frame);
  }

  // ----- seeking with the left button on the bar, like any player
  function seekTo(e) {
    const r = bar.getBoundingClientRect();
    video.currentTime = (Math.min(r.width, Math.max(0, e.clientX - r.left)) / r.width) * DURATION;
  }
  let dragging = false;
  bar.parentElement.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || e.altKey || e.defaultPrevented) return;
    dragging = true;
    seekTo(e);
  });
  window.addEventListener('mousemove', (e) => dragging && seekTo(e));
  window.addEventListener('mouseup', () => (dragging = false));

  function toggle() {
    if (playing) video.pause();
    else video.play();
  }
  canvas.addEventListener('click', toggle);
  playBtn.addEventListener('click', toggle);
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' || e.code === 'KeyK') {
      e.preventDefault();
      toggle();
    }
  });

  // Driven from the recorder: window.demo.at(61) etc.
  window.demo = {
    at(sec, play = true) {
      video.currentTime = sec;
      if (play) video.play();
      else video.pause();
    },
    rate(r) {
      rate = r;
    },
    barPoint(sec) {
      const r = bar.getBoundingClientRect();
      return { x: r.left + (sec / DURATION) * r.width, y: r.top + r.height / 2 };
    },
  };

  setTimeout(() => fire('durationchange'), 0);
  requestAnimationFrame(frame);
})();
