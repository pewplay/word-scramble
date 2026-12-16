// ================================================================
//  WORD SCRAMBLE — PewPlay
//  Wooden letter tiles spell a hidden word of five, six or seven
//  letters, all mixed up. Tap the tiles to build words of three
//  letters or more; the notepad lists every word that can be
//  made. Timed mode: find a full-length word before the clock
//  runs out to reach the next round. Relaxed mode: no clock.
//  Word list: dict.js, the PewPlay word list (tools/pezzi).
// ================================================================
(function () {
  'use strict';
  const GAME_ID = 'word-scramble';
  const D = window.DICT;
  const LENS = [5, 6, 7];
  const ROUND_TIME = 150;
  const POINTS = [0, 0, 0, 60, 120, 200, 300, 400];
  const $ = id => document.getElementById(id);
  const els = {
    start: $('start'), play: $('play'), overlay: $('overlay'),
    score: $('score-line'), round: $('round-line'), timer: $('timer-line'), goal: $('goal-line'),
    words: $('words-line'), hudMode: $('hud-mode'), scoreboard: $('scoreboard'),
    hudModeName: $('hud-mode-name'), hudModeSub: $('hud-mode-sub'),
    btnFs: $('btn-fullscreen'), btnPause: $('btn-pause'),
    noteHead: $('note-head'), noteList: $('note-list'), board: $('board'),
    msg: $('msg'), answer: $('answer'), rack: $('rack'),
    btnShuffle: $('btn-shuffle'), btnClear: $('btn-clear'), btnEnter: $('btn-enter'),
    btnReveal: $('btn-reveal'), btnNext: $('btn-next'),
    btnSound: $('btn-sound'), record: $('record'),
    ovTitle: $('ov-title'), ovText: $('ov-text'),
    ovPrimary: $('ov-primary'), ovExtra: $('ov-extra'), ovSecondary: $('ov-secondary'),
  };

  const store = {
    get(key, fallback) {
      try { const v = localStorage.getItem(GAME_ID + ':' + key); return v === null ? fallback : JSON.parse(v); }
      catch (e) { return fallback; }
    },
    set(key, value) { try { localStorage.setItem(GAME_ID + ':' + key, JSON.stringify(value)); } catch (e) { /* storage pieno o bloccato */ } },
  };

  // ── Suoni da codice (WebAudio, parte solo dopo un gesto) ───────
  let ac = null, muted = store.get('muted', false);
  function tone(freq, dur, type, vol, delay) {
    if (muted) return;
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      if (ac.state === 'suspended') ac.resume();
      const t = ac.currentTime + (delay || 0);
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = type || 'triangle'; o.frequency.value = freq;
      g.gain.setValueAtTime(vol || 0.08, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(ac.destination);
      o.start(t); o.stop(t + dur + 0.02);
    } catch (e) { /* niente audio */ }
  }
  const sfx = {
    pick: n => tone(520 + n * 40, 0.05, 'triangle', 0.05),
    drop: () => tone(300, 0.05, 'triangle', 0.05),
    shuffle: () => { tone(420, 0.06, 'triangle', 0.05); tone(560, 0.06, 'triangle', 0.05, 0.05); },
    good: () => { tone(660, 0.09, 'triangle', 0.09); tone(990, 0.11, 'triangle', 0.08, 0.06); },
    full: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.3, 'triangle', 0.11, i * 0.09)),
    bad: () => tone(170, 0.18, 'sawtooth', 0.05),
    lose: () => [392, 330, 262].forEach((f, i) => tone(f, 0.32, 'triangle', 0.1, i * 0.14)),
  };
  function paintSound() {
    els.btnSound.setAttribute('aria-pressed', String(!muted));
    els.btnSound.setAttribute('aria-label', muted ? 'Sound off' : 'Sound on');
  }

  // ── Parole ─────────────────────────────────────────────────────
  // Tutte le parole di 3+ lettere componibili con le lettere date.
  function subWords(root) {
    const have = {};
    for (const ch of root) have[ch] = (have[ch] || 0) + 1;
    const out = [];
    for (const w of D.core) {
      if (w.length < 3 || w.length > root.length) continue;
      const c = {}; let ok = true;
      for (const ch of w) { c[ch] = (c[ch] || 0) + 1; if (!have[ch] || c[ch] > have[ch]) { ok = false; break; } }
      if (ok) out.push(w);
    }
    return out.sort((a, b) => a.length - b.length || a.localeCompare(b));
  }
  // Radice comune con 6-70 parole componibili (come prima; con la
  // lista PewPlay riesce entro 40 tentativi nel 100% dei casi in
  // simulazione). Se non riesce, tiene la candidata più vicina
  // alla finestra invece di una a caso.
  function pickRoot(n) {
    const cands = D.common.filter(w => w.length === n && !/(.)\1\1/.test(w));
    let best = null, bestDist = Infinity;
    for (let k = 0; k < 40; k++) {
      const w = cands[Math.floor(Math.random() * cands.length)];
      const subs = subWords(w);
      if (subs.length >= 6 && subs.length <= 70) return { w, subs };
      const dist = subs.length < 6 ? 6 - subs.length : subs.length - 70;
      if (dist < bestDist) { bestDist = dist; best = { w, subs }; }
    }
    return best;
  }
  function shuffled(a) {
    const b = a.slice();
    for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; }
    return b;
  }

  let mode = store.get('mode', 0) === 1 ? 1 : 0; // 0 timed, 1 relaxed
  let lenIdx = [0, 1, 2].includes(store.get('len', 1)) ? store.get('len', 1) : 1;
  let G = null, playing = false, overlayKind = null, tickId = null, lastTick = 0;

  function newRound() {
    const { w, subs } = pickRoot(LENS[lenIdx]);
    let letters;
    do { letters = shuffled(w.split('')); } while (letters.join('') === w);
    G.root = w; G.all = subs; G.found = []; G.time = ROUND_TIME;
    G.tiles = letters.map((ch, i) => ({ ch, id: i }));
    G.answer = []; G.gotFull = false; G.round++; G.reveal = false; G.last = '';
    say('');
  }
  function newGame() {
    G = { round: 0, score: 0, words: 0, over: false };
    newRound();
  }

  // ── Disegno (DOM) ──────────────────────────────────────────────
  let msgTimer = null;
  function say(t, bad) {
    els.msg.textContent = t;
    els.msg.classList.toggle('bad', !!bad);
    clearTimeout(msgTimer);
    if (t && !G.reveal) msgTimer = setTimeout(() => { els.msg.textContent = ''; }, 2600);
  }
  function fitTiles() {
    if (!G) return;
    const n = G.tiles.length;
    const avail = Math.min(els.board.clientWidth || 600, 640);
    const ts = Math.max(38, Math.min(72, Math.floor((avail - (n - 1) * 8) / n)));
    els.board.style.setProperty('--ts', ts + 'px');
  }
  function tileButton(t, where) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tile';
    b.dataset.letter = t.ch;
    b.dataset.id = t.id;
    b.textContent = t.ch;
    b.setAttribute('aria-label', 'Letter ' + t.ch.toUpperCase() + (where === 'answer' ? ', tap to take back' : ''));
    b.addEventListener('click', () => { pickTile(t); b.blur(); });
    return b;
  }
  function paintTiles() {
    els.answer.innerHTML = '';
    for (let i = 0; i < G.tiles.length; i++) {
      if (i < G.answer.length) els.answer.appendChild(tileButton(G.answer[i], 'answer'));
      else { const s = document.createElement('div'); s.className = 'slot'; els.answer.appendChild(s); }
    }
    els.rack.innerHTML = '';
    for (const t of G.tiles) {
      if (G.answer.includes(t)) { const s = document.createElement('div'); s.className = 'slot'; els.rack.appendChild(s); }
      else els.rack.appendChild(tileButton(t, 'rack'));
    }
  }
  function paintNote() {
    els.noteHead.textContent = G.found.length + ' / ' + G.all.length + ' words';
    els.noteList.innerHTML = '';
    for (const w of G.all) {
      const d = document.createElement('div');
      const got = G.found.includes(w);
      d.className = 'w' + (got ? '' : G.reveal ? ' miss' : '') + (got && G.last === w ? ' last' : '');
      if (got || G.reveal) d.textContent = w;
      else { const s = document.createElement('span'); s.className = 'dash'; s.textContent = '–'.repeat(w.length); d.appendChild(s); d.setAttribute('aria-label', w.length + ' letters, not found yet'); }
      els.noteList.appendChild(d);
    }
  }
  function paintHead() {
    els.hudModeName.textContent = mode === 0 ? 'Timed' : 'Relaxed';
    els.hudModeSub.textContent = LENS[lenIdx] + ' letters · café table';
    els.words.textContent = G.found.length + '/' + G.all.length;
    els.score.textContent = G.score;
    els.round.textContent = 'Round ' + G.round;
    if (mode === 0) {
      const m = Math.floor(G.time / 60), s = Math.floor(G.time % 60);
      els.timer.textContent = m + ':' + String(s).padStart(2, '0');
      els.timer.classList.toggle('low', G.time < 20 && !G.reveal);
      els.goal.textContent = G.reveal ? '' : G.gotFull ? 'Next round unlocked'
        : 'Find a ' + G.root.length + '-letter word';
    } else {
      els.timer.textContent = '∞';
      els.timer.classList.remove('low');
      els.goal.textContent = G.reveal ? '' : 'No clock';
    }
  }
  function paintButtons() {
    const r = G.reveal;
    els.btnShuffle.classList.toggle('hidden', r);
    els.btnClear.classList.toggle('hidden', r);
    els.btnEnter.classList.toggle('hidden', r);
    els.btnReveal.classList.toggle('hidden', r || mode === 0);
    els.btnNext.classList.toggle('hidden', !r);
    els.btnNext.textContent = mode === 0 && !G.gotFull ? 'See results' : 'Next round';
  }
  function paintAll() { fitTiles(); paintHead(); paintNote(); paintTiles(); paintButtons(); }
  function shake() {
    els.answer.classList.remove('shake'); void els.answer.offsetWidth; els.answer.classList.add('shake');
  }

  // ── Gioco ──────────────────────────────────────────────────────
  function pickTile(t) {
    if (!playing || overlayKind || G.reveal || G.over) return;
    const i = G.answer.indexOf(t);
    if (i >= 0) { G.answer.splice(i); sfx.drop(); }
    else { G.answer.push(t); sfx.pick(G.answer.length); }
    paintTiles();
  }
  function typeLetter(ch) {
    const t = G.tiles.find(t => t.ch === ch && !G.answer.includes(t));
    if (t) pickTile(t);
  }
  function submit() {
    if (!playing || overlayKind || G.reveal || G.over) return;
    const w = G.answer.map(t => t.ch).join('');
    if (w.length < 3) { if (w.length) { say('At least 3 letters', true); shake(); } return; }
    if (G.found.includes(w)) { say('Already found', true); shake(); sfx.bad(); return; }
    if (!D.has(w)) { say('Not in the dictionary', true); shake(); sfx.bad(); return; }
    G.found.push(w);
    G.found.sort((a, b) => a.length - b.length || a.localeCompare(b));
    const pts = POINTS[w.length] || 500;
    G.score += pts; G.words++; G.last = w;
    if (w.length === G.root.length) { G.gotFull = true; say(w.toUpperCase() + '! +' + pts); sfx.full(); }
    else { say('+' + pts); sfx.good(); }
    G.answer = [];
    if (G.all.every(x => G.found.includes(x))) { G.score += 500; say('Every word! +500'); endRound(); return; }
    paintAll();
  }
  function endRound() {
    G.reveal = true; G.answer = [];
    say('The word was ' + G.root.toUpperCase());
    paintAll();
  }
  function afterReveal() {
    if (mode === 0 && !G.gotFull) return finish();
    newRound(); paintAll();
  }
  function finish() {
    G.over = true;
    const k = 'best' + lenIdx + mode, best = store.get(k, 0), rec = G.score > best;
    if (rec) store.set(k, G.score);
    sfx.lose();
    const rounds = G.round - (G.gotFull ? 0 : 1);
    openPanel('over', rec && best > 0 ? 'New high score!' : 'Out of time',
      G.score + ' points · best ' + Math.max(best, G.score) +
      '\nRounds ' + rounds + ' · Words ' + G.words +
      '\nThe word was ' + G.root.toUpperCase() + '.',
      'Play again', () => startGame(mode), 'New game', showMenu);
  }
  function shuffleTiles() {
    if (!playing || overlayKind || G.reveal) return;
    const rack = shuffled(G.tiles.filter(t => !G.answer.includes(t)));
    G.tiles = G.answer.concat(rack);
    sfx.shuffle(); paintTiles();
  }

  // ── Orologio (solo timed, in pausa col pannello aperto) ────────
  function tick(now) {
    tickId = requestAnimationFrame(tick);
    const dt = Math.min(0.1, (now - lastTick) / 1000 || 0);
    lastTick = now;
    if (!playing || overlayKind || !G || G.over || G.reveal || mode !== 0) return;
    G.time -= dt;
    if (G.time <= 0) { G.time = 0; paintHead(); endRound(); return; }
    paintHead();
  }

  function startGame(m) {
    mode = m;
    store.set('mode', mode); store.set('len', lenIdx);
    newGame();
    playing = true; overlayKind = null;
    store.set('played', store.get('played', 0) + 1);
    els.start.classList.add('hidden');
    els.play.classList.remove('hidden');
    els.hudMode.classList.remove('hidden');
    els.scoreboard.classList.remove('hidden');
    els.btnPause.classList.remove('hidden');
    els.overlay.classList.add('hidden');
    paintAll();
    if (!tickId) { lastTick = performance.now(); tickId = requestAnimationFrame(tick); }
  }
  function paintStart() {
    for (let i = 0; i < 3; i++) $('len-' + i).setAttribute('aria-pressed', String(i === lenIdx));
    const best = store.get('best' + lenIdx + mode, 0), played = store.get('played', 0);
    els.record.textContent = played
      ? 'Best (' + LENS[lenIdx] + ' letters, ' + (mode === 0 ? 'Timed' : 'Relaxed') + '): ' + best + ' · Games played: ' + played
      : '';
  }
  function showMenu() {
    playing = false; overlayKind = null;
    els.overlay.classList.add('hidden');
    els.play.classList.add('hidden');
    els.hudMode.classList.add('hidden');
    els.scoreboard.classList.add('hidden');
    els.btnPause.classList.add('hidden');
    els.start.classList.remove('hidden');
    paintStart();
  }

  // ── Pannello pausa / fine ──────────────────────────────────────
  function openPanel(kindName, eyebrow, text, primaryLabel, onPrimary, extraLabel, onExtra) {
    overlayKind = kindName;
    els.ovTitle.textContent = eyebrow;
    els.ovText.textContent = text;
    els.ovPrimary.textContent = primaryLabel;
    els.ovPrimary.onclick = () => { onPrimary(); };
    if (extraLabel) {
      els.ovExtra.textContent = extraLabel;
      els.ovExtra.classList.remove('hidden');
      els.ovExtra.onclick = () => { onExtra(); };
    } else els.ovExtra.classList.add('hidden');
    els.ovSecondary.textContent = 'Main menu';
    els.ovSecondary.onclick = showMenu;
    els.overlay.classList.remove('hidden');
    els.ovPrimary.focus();
  }
  function closePanel() { overlayKind = null; els.overlay.classList.add('hidden'); }
  function pause() {
    if (!playing || overlayKind || G.over) return;
    openPanel('pause', 'Paused',
      'Round ' + G.round + ' · ' + G.found.length + '/' + G.all.length + ' words · ' + G.score + ' points',
      'Resume', closePanel, 'New game', () => startGame(mode));
  }

  // ── Input ──────────────────────────────────────────────────────
  const blurAfter = (el, fn) => el.addEventListener('click', e => { fn(); e.currentTarget.blur(); });
  blurAfter($('btn-timed'), () => startGame(0));
  blurAfter($('btn-relaxed'), () => startGame(1));
  for (let i = 0; i < 3; i++) blurAfter($('len-' + i), () => { lenIdx = i; store.set('len', lenIdx); paintStart(); });
  blurAfter(els.btnShuffle, shuffleTiles);
  blurAfter(els.btnClear, () => { if (playing && !overlayKind && !G.reveal) { G.answer = []; paintTiles(); } });
  blurAfter(els.btnEnter, submit);
  blurAfter(els.btnReveal, () => { if (playing && !overlayKind && !G.reveal) endRound(); });
  blurAfter(els.btnNext, () => { if (playing && !overlayKind && G.reveal) afterReveal(); });
  blurAfter($('btn-pause'), pause);
  els.btnSound.addEventListener('click', e => {
    muted = !muted; store.set('muted', muted); paintSound();
    if (!muted) sfx.good();
    e.currentTarget.blur();
  });

  // ── fullscreen: red button inside the game, menu included ──
  // iPhone Safari has no element fullscreen: the button stays hidden.
  // If the request is refused (iframe without allowfullscreen) it hides.
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function fsSupported() {
    const el = document.documentElement;
    return !!((document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
              (el.requestFullscreen || el.webkitRequestFullscreen));
  }
  function syncFs() { els.btnFs.setAttribute('aria-label', fsElement() ? 'Exit fullscreen' : 'Enter fullscreen'); }
  if (!fsSupported()) els.btnFs.classList.add('hidden');
  document.addEventListener('fullscreenchange', syncFs);
  document.addEventListener('webkitfullscreenchange', syncFs);
  els.btnFs.addEventListener('click', e => {
    e.currentTarget.blur();
    try {
      let pr;
      if (fsElement()) pr = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
      else {
        const el = document.documentElement;
        pr = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen();
      }
      if (pr && pr.catch) pr.catch(() => els.btnFs.classList.add('hidden'));
    } catch (err) { els.btnFs.classList.add('hidden'); }
  });

  document.addEventListener('keydown', e => {
    if (e.code === 'Escape') {
      if (fsElement()) return; // Esc leaves fullscreen, it must not pause
      if (overlayKind === 'pause') closePanel();
      else if (playing && G && G.answer.length && !overlayKind && !G.reveal) { G.answer = []; paintTiles(); }
      else pause();
      return;
    }
    if (!playing || overlayKind || !G || G.over) return;
    if (/^Key[A-Z]$/.test(e.code) && !G.reveal) { e.preventDefault(); typeLetter(e.code.slice(3).toLowerCase()); }
    else if (e.code === 'Backspace') { e.preventDefault(); G.answer.pop(); paintTiles(); }
    else if (e.code === 'Enter') { e.preventDefault(); G.reveal ? afterReveal() : submit(); }
    else if (e.code === 'Space') { e.preventDefault(); shuffleTiles(); }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (playing && G) fitTiles(); }, 120);
  });

  paintSound();
  showMenu();
})();
