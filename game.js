/* Lock Picking — PewPlay original. One-button timing: tap when the spinning
   triangular pick lines up with the star pin. Graphics and sounds from code. */
(function () {
  'use strict';

  var MODES = {
    gentle:  { label: 'Gentle',  pins: 4, picks: 3, base: 52,  step: 6,  cap: 125, zone: 16,   zoneMin: 11,  perfect: 3,   decoyFrom: 3, mult: 1 },
    classic: { label: 'Classic', pins: 5, picks: 2, base: 72,  step: 8,  cap: 175, zone: 12.5, zoneMin: 8.5, perfect: 2.5, decoyFrom: 2, mult: 1 },
    master:  { label: 'Master',  pins: 7, picks: 2, base: 92,  step: 8,  cap: 215, zone: 10.5, zoneMin: 7,   perfect: 2.5, decoyFrom: 2, mult: 1.5, refill: false }
  };
  var DECOY_HALF = 8;

  function $(id) { return document.getElementById(id); }
  function store(k, v) { try { if (v === undefined) return localStorage.getItem('lock-picking:' + k); localStorage.setItem('lock-picking:' + k, v); } catch (e) { return null; } }
  function angDiff(a, b) { var d = (a - b) % 360; if (d > 180) d -= 360; if (d < -180) d += 360; return d; }
  function norm(a) { return ((a % 360) + 360) % 360; }
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var mode = MODES[store('mode')] ? store('mode') : 'classic';
  var muted = store('muted') === '1';
  var best = {};
  try { best = JSON.parse(store('best') || '{}') || {}; } catch (e) { best = {}; }
  var locksTotal = parseInt(store('locks') || '0', 10) || 0;

  var S = null;            // run state
  var raf = 0, lastT = 0, frozen = false, overlayKind = null;

  /* ---------- sound (WebAudio, from code) ---------- */
  var AC = null;
  function beep(freq, dur, type, vol, delay, slide) {
    if (muted) return;
    try {
      AC = AC || new (window.AudioContext || window.webkitAudioContext)();
      if (AC.state === 'suspended') AC.resume();
      var t = AC.currentTime + (delay || 0);
      var o = AC.createOscillator(), g = AC.createGain();
      o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
      g.gain.setValueAtTime(vol || 0.12, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g); g.connect(AC.destination);
      o.start(t); o.stop(t + dur + 0.02);
    } catch (e) { /* no audio */ }
  }
  function sndSet() { beep(880, 0.09, 'triangle', 0.14); beep(1320, 0.12, 'sine', 0.1, 0.05); }
  function sndPerfect() { [1046, 1318, 1568].forEach(function (f, i) { beep(f, 0.14, 'triangle', 0.13, i * 0.06); }); }
  function sndMiss() { beep(180, 0.22, 'sawtooth', 0.08, 0, 110); }
  function sndAlarm() { beep(620, 0.12, 'square', 0.07); beep(620, 0.12, 'square', 0.07, 0.16); }
  function sndOpen() { beep(240, 0.1, 'square', 0.1); [784, 988, 1175, 1568].forEach(function (f, i) { beep(f, 0.18, 'triangle', 0.13, 0.08 + i * 0.09); }); }

  /* ---------- run setup ---------- */
  function speedFor() {
    var m = MODES[mode];
    return Math.min(m.cap, m.base + m.step * (S.set + (S.lock - 1) * 2));
  }
  function zoneFor() {
    var m = MODES[mode];
    return Math.max(m.zoneMin, m.zone - 0.5 * (S.set + (S.lock - 1)));
  }
  function placeTarget() {
    var ahead = 110 + Math.random() * 190;              // always ahead in travel direction
    S.target = norm(S.angle + S.dir * ahead);
    var m = MODES[mode];
    if (S.lock >= m.decoyFrom) {
      var d;
      do { d = norm(S.angle + S.dir * (40 + Math.random() * 300)); }
      while (Math.abs(angDiff(d, S.target)) < 80);
      S.decoy = d;
    } else S.decoy = null;
  }
  function newLock(lockNo) {
    var m = MODES[mode];
    S.lock = lockNo; S.set = 0; S.open = 0; S.flash = null;
    S.dir = Math.random() < 0.5 ? 1 : -1;
    S.angle = Math.random() * 360;
    placeTarget();
    log('Lock ' + lockNo + ': set ' + m.pins + ' pins. Tap on the ★ pin!');
    hud();
  }
  function startRun() {
    var m = MODES[mode];
    S = { lock: 1, set: 0, picks: m.picks, score: 0, streak: 0, bestStreak: 0,
          perfects: 0, opened: 0, angle: 0, dir: 1, target: 0, decoy: null,
          open: 0, flash: null, over: false, lastOff: null };
    frozen = false;
    $('start').classList.add('hidden');
    $('stage').classList.remove('hidden');
    $('hud-mode').classList.remove('hidden');
    $('scoreboard').classList.remove('hidden');
    $('log').classList.remove('hidden');
    $('btn-pause').classList.remove('hidden');
    hideOverlay();
    newLock(1);
    startLoop();
  }

  /* ---------- HUD / log / banner ---------- */
  function log(msg) { $('log').textContent = msg; }
  function banner(msg) {
    var b = $('banner'); b.textContent = msg; b.classList.add('show');
    clearTimeout(banner._t);
    banner._t = setTimeout(function () { b.classList.remove('show'); }, reduced ? 500 : 950);
  }
  function hud() {
    if (!S) return;
    var m = MODES[mode];
    $('hud-mode-name').textContent = m.label + ' · Lock ' + S.lock;
    $('stat-pins').textContent = 'PINS ' + S.set + ' / ' + m.pins;
    $('hud-streak').textContent = S.streak > 1 ? 'Streak ×' + S.streak : 'Set the ★ pin';
    $('stat-picks').textContent = S.picks > 0 ? '🔑'.repeat(S.picks) : '—';
    $('stat-score').textContent = S.score;
    $('stat-speed').textContent = (S.dir > 0 ? '↻ ' : '↺ ') + Math.round(speedFor()) + '°/s · tap on the ★ pin';
  }
  function recordLine() {
    var parts = [];
    ['gentle', 'classic', 'master'].forEach(function (k) {
      if (best[k]) parts.push(MODES[k].label + ' best ' + best[k]);
    });
    $('record').textContent = parts.length
      ? parts.join(' · ') + (locksTotal ? ' · ' + locksTotal + ' locks opened in total' : '')
      : 'No locks opened yet — your best score for each mode will appear here.';
  }

  /* ---------- overlay panels ---------- */
  function showOverlay(kind, eyebrow, title, text, mainLabel, altLabel) {
    overlayKind = kind;
    $('ov-title').textContent = eyebrow;
    $('ov-name').textContent = title;
    $('ov-text').textContent = text;
    $('ov-main').textContent = mainLabel;
    var alt = $('ov-alt');
    if (altLabel) { alt.textContent = altLabel; alt.classList.remove('hidden'); }
    else alt.classList.add('hidden');
    $('overlay').classList.remove('hidden');
    $('ov-main').focus();
  }
  function hideOverlay() { overlayKind = null; $('overlay').classList.add('hidden'); }

  function saveBest() {
    if (!best[mode] || S.score > best[mode]) best[mode] = S.score;
    store('best', JSON.stringify(best));
    store('locks', String(locksTotal));
    recordLine();
  }
  function finishRun(title) {
    S.over = true; saveBest();
    showOverlay('over', MODES[mode].label + ' · run over', title,
      'Score ' + S.score + ' · locks opened ' + S.opened + ' · Perfects ' + S.perfects +
      ' · best streak ' + S.bestStreak + '.\nBest (' + MODES[mode].label + '): ' + best[mode] + '.',
      'Pick again', null);
  }
  function lockOpened() {
    var m = MODES[mode];
    var bonus = Math.round(500 * m.mult);
    S.score += bonus; S.opened++; locksTotal++;
    if (m.refill !== false && S.picks < m.picks) S.picks++;  // a fresh pick for the next lock (not in Master)
    saveBest(); hud(); sndOpen(); banner('Open! +' + bonus);
    log('Lock ' + S.lock + ' open! Bonus +' + bonus + '.');
    setTimeout(function () {
      if (!S || S.over) return;
      showOverlay('next', MODES[mode].label + ' · lock ' + S.lock + ' open', 'Shackle popped!',
        'Score ' + S.score + ' · Perfects ' + S.perfects + ' · picks left ' + S.picks +
        '.\nLock ' + (S.lock + 1) + ' spins faster. Keep going, or bank your score?',
        'Next lock', 'Bank & finish');
    }, reduced ? 250 : 900);
  }

  /* ---------- the tap ---------- */
  function currentAngle(now) {
    if (!S || frozen || overlayKind) return S ? S.angle : 0;
    return norm(S.angle + S.dir * speedFor() * Math.max(0, (now - lastT) / 1000));
  }
  function tap(now) {
    if (!S || S.over || overlayKind || S.open > 0) return;
    var m = MODES[mode];
    S.angle = currentAngle(now || performance.now());
    var off = angDiff(S.angle, S.target);
    var aoff = Math.abs(off);
    S.lastOff = off;
    if (aoff <= zoneFor()) {
      var perfect = aoff <= m.perfect;
      S.set++; S.streak++; S.bestStreak = Math.max(S.bestStreak, S.streak);
      var pts = Math.round((perfect ? 250 : 100) * m.mult) + 10 * Math.min(S.streak - 1, 10);
      S.score += pts;
      S.flash = { kind: perfect ? 'perfect' : 'set', t: performance.now() };
      if (perfect) { S.perfects++; sndPerfect(); banner('★ Perfect! +' + pts); }
      else { sndSet(); banner('Pin set! +' + pts); }
      log((perfect ? 'Perfect' : 'Pin set') + ' — ' + aoff.toFixed(1) + '° from centre. ' +
          S.set + ' of ' + m.pins + ' pins.');
      if (S.set >= m.pins) { S.open = 0.001; hud(); lockOpened(); return; }
      S.dir = -S.dir;                                    // flip the spin, speed rises via speedFor()
      placeTarget();
    } else {
      var alarm = S.decoy !== null && Math.abs(angDiff(S.angle, S.decoy)) <= DECOY_HALF;
      S.picks--; S.streak = 0;
      S.flash = { kind: 'miss', t: performance.now() };
      if (alarm) {
        S.score = Math.max(0, S.score - 100); sndAlarm(); banner('✕ Alarm! −100');
        log('That was the ✕ decoy — alarm! −100 points, one pick gone.');
      } else {
        sndMiss(); banner('Missed by ' + Math.round(aoff) + '°');
        log('Missed by ' + Math.round(aoff) + '° — ' + (S.picks > 0
          ? S.picks + (S.picks === 1 ? ' pick' : ' picks') + ' left. Wait for the next lap.'
          : 'no picks left.'));
      }
      if (!reduced) { var st = $('stage'); st.classList.remove('shake'); void st.offsetWidth; st.classList.add('shake'); }
      if (S.picks <= 0) { hud(); finishRun('Out of picks'); return; }
    }
    hud();
  }

  /* ---------- drawing ---------- */
  var cv = $('game'), ctx = cv.getContext('2d');
  function pos(cx, cy, r, deg) {
    var a = (deg - 90) * Math.PI / 180;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  }
  function arc(cx, cy, r, from, to, style, width, dash) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, (from - 90) * Math.PI / 180, (to - 90) * Math.PI / 180);
    ctx.strokeStyle = style; ctx.lineWidth = width; ctx.lineCap = 'round';
    ctx.setLineDash(dash || []); ctx.stroke(); ctx.setLineDash([]);
  }
  function star(cx, cy, r, fill) {
    ctx.beginPath();
    for (var i = 0; i < 10; i++) {
      var rr = i % 2 ? r * 0.45 : r, a = -Math.PI / 2 + i * Math.PI / 5;
      var x = cx + rr * Math.cos(a), y = cy + rr * Math.sin(a);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
    ctx.lineWidth = 2.5; ctx.strokeStyle = '#0e2e2a'; ctx.stroke();
  }
  function draw(now) {
    var W = cv.width, cx = W / 2, cy = W * 0.54, R = W * 0.335;
    var light = document.documentElement.getAttribute('data-theme') === 'light';
    ctx.clearRect(0, 0, W, W);
    if (!S) return;
    var m = MODES[mode];

    /* shackle (opens when the lock pops) */
    var openT = S.open > 0 ? Math.min(1, S.open) : 0;
    ctx.save();
    ctx.translate(cx - R * 0.58, cy - R * 0.95);
    ctx.rotate(-0.48 * openT);
    ctx.beginPath();
    ctx.arc(R * 0.58, 0, R * 0.58, Math.PI, 0);
    ctx.lineTo(R * 1.16, R * 0.34);
    ctx.strokeStyle = light ? '#7d8aa5' : '#cfd8d2'; ctx.lineWidth = W * 0.052; ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();

    /* padlock body */
    var body = ctx.createRadialGradient(cx - R * 0.4, cy - R * 0.5, R * 0.2, cx, cy, R * 1.25);
    body.addColorStop(0, '#f4c46a'); body.addColorStop(0.55, '#e8a33d'); body.addColorStop(1, '#b96f1e');
    ctx.beginPath(); ctx.arc(cx, cy, R * 1.16, 0, Math.PI * 2);
    ctx.fillStyle = body; ctx.fill();
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(46,28,8,.55)'; ctx.stroke();

    /* dial face */
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fillStyle = light ? '#fdf6e9' : '#0d2b28'; ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(46,28,8,.35)'; ctx.stroke();

    /* tick marks */
    for (var d = 0; d < 360; d += 15) {
      var big = d % 90 === 0;
      var p1 = pos(cx, cy, R * (big ? 0.9 : 0.94), d), p2 = pos(cx, cy, R * 0.985, d);
      ctx.beginPath(); ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]);
      ctx.strokeStyle = light ? 'rgba(46,28,8,.4)' : 'rgba(207,216,210,.45)';
      ctx.lineWidth = big ? 4 : 2; ctx.stroke();
    }

    /* track */
    arc(cx, cy, R * 0.8, 0, 360, light ? 'rgba(46,28,8,.14)' : 'rgba(207,216,210,.18)', W * 0.03);

    /* decoy: hatched coral arc + crossed square */
    if (S.decoy !== null && S.open === 0) {
      arc(cx, cy, R * 0.8, S.decoy - DECOY_HALF, S.decoy + DECOY_HALF, 'rgba(255,107,94,.35)', W * 0.055);
      arc(cx, cy, R * 0.8, S.decoy - DECOY_HALF, S.decoy + DECOY_HALF, '#ff6b5e', W * 0.02, [7, 7]);
      var dp = pos(cx, cy, R * 0.8, S.decoy), s = W * 0.026;
      ctx.fillStyle = '#fff'; ctx.strokeStyle = '#c93a2e'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.rect(dp[0] - s, dp[1] - s, s * 2, s * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(dp[0] - s * 0.55, dp[1] - s * 0.55); ctx.lineTo(dp[0] + s * 0.55, dp[1] + s * 0.55);
      ctx.moveTo(dp[0] + s * 0.55, dp[1] - s * 0.55); ctx.lineTo(dp[0] - s * 0.55, dp[1] + s * 0.55);
      ctx.strokeStyle = '#c93a2e'; ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.stroke();
    }

    /* target zone: dashed teal arc, gold perfect tick, star pin */
    if (S.open === 0) {
      var z = zoneFor();
      var near = Math.abs(angDiff(S.angle, S.target)) <= z;
      arc(cx, cy, R * 0.8, S.target - z, S.target + z, near ? 'rgba(46,230,200,.5)' : 'rgba(46,230,200,.22)', W * 0.06);
      arc(cx, cy, R * 0.8, S.target - z, S.target + z, '#12b596', W * 0.018, [10, 8]);
      var t1 = pos(cx, cy, R * 0.68, S.target), t2 = pos(cx, cy, R * 0.92, S.target);
      ctx.beginPath(); ctx.moveTo(t1[0], t1[1]); ctx.lineTo(t2[0], t2[1]);
      ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.stroke();
      var tp = pos(cx, cy, R * 0.8, S.target);
      star(tp[0], tp[1], W * 0.034, '#ffd166');
    }

    /* flash ring after a tap */
    if (S.flash && now - S.flash.t < 420 && !reduced) {
      var fp = pos(cx, cy, R * 0.8, S.angle);
      ctx.beginPath(); ctx.arc(fp[0], fp[1], W * 0.03 + (now - S.flash.t) * 0.05, 0, Math.PI * 2);
      ctx.strokeStyle = S.flash.kind === 'miss' ? 'rgba(255,107,94,.8)' : 'rgba(255,209,102,.9)';
      ctx.lineWidth = 4; ctx.stroke();
    }

    /* the pick: teal triangle needle from the hub */
    var tip = pos(cx, cy, R * 0.8, S.angle);
    var bl = pos(cx, cy, R * 0.16, S.angle - 90), br = pos(cx, cy, R * 0.16, S.angle + 90);
    var tail = pos(cx, cy, -R * 0.2, S.angle);
    ctx.beginPath();
    ctx.moveTo(tip[0], tip[1]); ctx.lineTo(bl[0], bl[1]); ctx.lineTo(tail[0], tail[1]); ctx.lineTo(br[0], br[1]);
    ctx.closePath();
    ctx.fillStyle = '#2ee6c8'; ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = '#0b6e5c'; ctx.stroke();
    ctx.beginPath(); ctx.arc(tip[0], tip[1], W * 0.013, 0, Math.PI * 2);
    ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = '#0b6e5c'; ctx.lineWidth = 2.5; ctx.stroke();

    /* keyhole hub */
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.17, 0, Math.PI * 2);
    ctx.fillStyle = light ? '#0e2e2a' : '#08201d'; ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = '#e8a33d'; ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy - R * 0.035, R * 0.055, 0, Math.PI * 2);
    ctx.fillStyle = '#ffd166'; ctx.fill();
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.moveTo(cx - R * 0.04, cy); ctx.lineTo(cx + R * 0.04, cy);
    ctx.lineTo(cx + R * 0.065, cy + R * 0.11); ctx.lineTo(cx - R * 0.065, cy + R * 0.11);
    ctx.closePath(); ctx.fill();

    /* set-pin pips along the bottom */
    for (var i = 0; i < m.pins; i++) {
      var pp = pos(cx, cy, R * 0.55, 180 + (i - (m.pins - 1) / 2) * 17);
      ctx.beginPath(); ctx.arc(pp[0], pp[1], W * 0.02, 0, Math.PI * 2);
      if (i < S.set) { ctx.fillStyle = '#2ee6c8'; ctx.fill(); }
      ctx.lineWidth = 2.5; ctx.strokeStyle = light ? 'rgba(46,28,8,.55)' : 'rgba(207,216,210,.7)'; ctx.stroke();
      if (i < S.set) {
        ctx.beginPath();
        ctx.moveTo(pp[0] - W * 0.01, pp[1]); ctx.lineTo(pp[0] - W * 0.003, pp[1] + W * 0.008);
        ctx.lineTo(pp[0] + W * 0.011, pp[1] - W * 0.009);
        ctx.strokeStyle = '#0b3d34'; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.stroke();
      }
    }
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (!S) return;
    var dt = Math.min(0.05, (now - lastT) / 1000 || 0);
    lastT = now;
    if (!frozen && !overlayKind && !S.over) {
      if (S.open > 0) S.open = Math.min(1, S.open + dt * 1.6);
      else S.angle = norm(S.angle + S.dir * speedFor() * dt);
      if (Math.floor(now / 250) !== Math.floor((now - dt * 1000) / 250)) hud();
    }
    draw(now);
  }
  function startLoop() {
    cancelAnimationFrame(raf);
    lastT = performance.now();
    raf = requestAnimationFrame(frame);
  }

  /* ---------- input ---------- */
  $('stage').addEventListener('pointerdown', function (e) { e.preventDefault(); tap(e.timeStamp); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && fsElement()) return; // Esc leaves fullscreen, no pause
    if (e.key === 'm' || e.key === 'M') { toggleSound(); return; }
    if (overlayKind) {
      if (e.key === 'Escape' && overlayKind === 'pause') resume();
      return;
    }
    if (!$('stage').classList.contains('hidden') && S && !S.over) {
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!e.repeat) tap(performance.now()); }
      else if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') pause();
    }
  });
  function pause() {
    if (!S || S.over || overlayKind) return;
    showOverlay('pause', 'Paused', 'Take a breath',
      'Lock ' + S.lock + ' · ' + S.set + ' of ' + MODES[mode].pins + ' pins set · score ' + S.score + '.',
      'Resume', null);
  }
  function resume() { hideOverlay(); lastT = performance.now(); }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) pause();
  });

  function toggleSound() {
    muted = !muted; store('muted', muted ? '1' : '0'); soundBtn();
    if (!muted) beep(880, 0.08, 'triangle', 0.1);
  }
  function soundBtn() {
    var b = $('btn-sound');
    b.setAttribute('aria-pressed', String(!muted));
    b.setAttribute('aria-label', muted ? 'Sound off' : 'Sound on');
    b.style.opacity = muted ? '0.45' : '1';
  }
  $('btn-sound').addEventListener('click', toggleSound);
  $('btn-pause').addEventListener('click', pause);
  $('btn-play').addEventListener('click', startRun);
  $('ov-main').addEventListener('click', function () {
    if (overlayKind === 'pause') resume();
    else if (overlayKind === 'next') { hideOverlay(); frozen = false; newLock(S.lock + 1); }
    else if (overlayKind === 'over') startRun();
  });
  $('ov-alt').addEventListener('click', function () {
    if (overlayKind === 'next') finishRun('Score banked');
  });
  $('ov-menu').addEventListener('click', function () {
    hideOverlay(); S = null; cancelAnimationFrame(raf);
    $('stage').classList.add('hidden');
    $('hud-mode').classList.add('hidden');
    $('scoreboard').classList.add('hidden');
    $('log').classList.add('hidden');
    $('btn-pause').classList.add('hidden');
    $('start').classList.remove('hidden');
    recordLine();
  });
  Array.prototype.forEach.call(document.querySelectorAll('.pp-seg [data-mode]'), function (b) {
    b.addEventListener('click', function () {
      mode = b.getAttribute('data-mode'); store('mode', mode); segSync(); recordLine();
    });
  });
  function segSync() {
    Array.prototype.forEach.call(document.querySelectorAll('.pp-seg [data-mode]'), function (b) {
      var on = b.getAttribute('data-mode') === mode;
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
    });
  }
  window.addEventListener('pewplay-theme', function () { draw(performance.now()); });


  /* ---------- fullscreen: red button in-game, also in the menu ---------- */
  /* iPhone Safari has no element fullscreen: button stays hidden.        */
  /* If the request is refused (iframe without allowfullscreen) it hides. */
  var btnFs = $('btn-fullscreen');
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function fsSupported() {
    var el = document.documentElement;
    return !!((document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
              (el.requestFullscreen || el.webkitRequestFullscreen));
  }
  function syncFs() { btnFs.setAttribute('aria-label', fsElement() ? 'Exit fullscreen' : 'Enter fullscreen'); }
  if (!fsSupported()) btnFs.classList.add('hidden');
  document.addEventListener('fullscreenchange', syncFs);
  document.addEventListener('webkitfullscreenchange', syncFs);
  btnFs.addEventListener('click', function () {
    try {
      var pr;
      if (fsElement()) pr = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
      else {
        var el = document.documentElement;
        pr = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen();
      }
      if (pr && pr.catch) pr.catch(function () { btnFs.classList.add('hidden'); });
    } catch (err) { btnFs.classList.add('hidden'); }
    btnFs.blur();
  });

  segSync(); soundBtn(); recordLine();

  /* ---------- hooks for screenshots / headless tests ---------- */
  window.LockPicking = {
    state: function () {
      if (!S) return null;
      return { mode: mode, lock: S.lock, set: S.set, pins: MODES[mode].pins, picks: S.picks,
               score: S.score, streak: S.streak, perfects: S.perfects, opened: S.opened,
               angle: S.angle, target: S.target, decoy: S.decoy, dir: S.dir,
               speed: speedFor(), zone: zoneFor(), over: S.over, open: S.open,
               lastOff: S.lastOff, overlay: overlayKind, best: best[mode] || 0 };
    },
    start: function (m) { if (MODES[m]) { mode = m; segSync(); } startRun(); },
    tap: function () { tap(performance.now()); },
    aim: function (offDeg) {           // put the needle offDeg from the pin, frozen
      if (!S) return; frozen = true; S.angle = norm(S.target + (offDeg || 0)); draw(performance.now());
    },
    unfreeze: function () { frozen = false; lastT = performance.now(); },
    arrange: function (kind) {
      if (!S) startRun();
      hideOverlay(); frozen = true;
      if (kind === 'decoy') {
        S.lock = 3; S.set = 3; S.score = 1450; S.picks = MODES[mode].picks;
        S.angle = 318; S.dir = 1; S.target = 42; S.decoy = 205; S.open = 0;
        log('Lock 3: mind the ✕ decoy — tap only on the ★ pin.');
      } else if (kind === 'open') {
        S.lock = 2; S.set = MODES[mode].pins; S.score = 2100; S.opened = 2; S.perfects = 3;
        S.angle = 128; S.target = 128; S.decoy = null; S.open = 1;
        banner('Open! +500');
        log('Lock 2 open! Bonus +500.');
      } else {
        S.lock = 1; S.set = 2; S.score = 460; S.picks = MODES[mode].picks;
        S.angle = 296; S.dir = 1; S.target = 24; S.decoy = null; S.open = 0;
        log('Pin set — 2.4° from centre. 2 of ' + MODES[mode].pins + ' pins.');
      }
      hud(); draw(performance.now());
    }
  };
})();
