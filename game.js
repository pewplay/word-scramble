// ================================================================
//  WORD SCRAMBLE — PewPlay
//  @bg #1f3326
//  @accent #e2b04a
//  @files art.js dict.js
//  Tessere di legno con le lettere mescolate di una parola: trova
//  la parola intera e quante più parole brevi riesci. Modalità a
//  tempo (serve la parola intera per passare al round dopo) o rilassata.
// ================================================================
(function () {
  'use strict';
  const { clamp, sfx, store, lerp, rand } = PP;
  const A = PP.art;
  const GAME_ID = 'word-scramble';
  const D = window.DICT;
  const LENS = [5, 6, 7];
  const ROUND_TIME = 150;

  let mode = 0, len = 1, frozen = false, auto = false;
  let G = null, geo = {}, hits = [];

  function countLetters(w) { const c = {}; for (const ch of w) c[ch] = (c[ch] || 0) + 1; return c; }
  function subWords(root) {
    const have = countLetters(root), out = [];
    for (const w of D.core) {
      if (w.length > root.length) continue;
      const c = {}; let ok = true;
      for (const ch of w) { c[ch] = (c[ch] || 0) + 1; if (!have[ch] || c[ch] > have[ch]) { ok = false; break; } }
      if (ok) out.push(w);
    }
    return out.sort((a, b) => a.length - b.length || a.localeCompare(b));
  }
  function pickRoot() {
    const n = LENS[len], cands = D.common.filter(w => w.length === n && !/(.)\1\1/.test(w));
    for (let k = 0; k < 40; k++) { const w = PP.pick(cands), subs = subWords(w); if (subs.length >= 6 && subs.length <= 70) return { w, subs }; }
    const w = PP.pick(cands); return { w, subs: subWords(w) };
  }
  function newRound() {
    const { w, subs } = pickRoot();
    let letters; do { letters = PP.shuffle(w.split('')); } while (letters.join('') === w);
    G.root = w; G.all = subs; G.found = []; G.time = ROUND_TIME;
    G.tiles = letters.map((ch, i) => ({ ch, id: i, slot: -1, x: 0, y: 0, tx: 0, ty: 0 }));
    G.answer = []; G.gotFull = false; G.round++; G.msg = ''; G.msgT = 0; G.reveal = false;
  }
  function newGame() { G = { round: 0, score: 0, words: 0, over: false, shake: 0, last: null }; newRound(); }
  function prep() { newGame(); }
  function start() { prep(); store.set('played', store.get('played', 0) + 1); }

  function say(t, c = '#fff') { G.msg = t; G.msgT = 1.3; G.msgCol = c; }
  function pickTile(t) {
    if (G.reveal) return;
    if (G.answer.includes(t)) { // tolgo questa lettera e le successive
      const i = G.answer.indexOf(t); G.answer.splice(i); sfx.tone(300, 0.04, 'triangle', 0.05);
    } else { G.answer.push(t); sfx.noise(0.04, 0.06, 1800); sfx.tone(520 + G.answer.length * 40, 0.04, 'triangle', 0.05); }
  }
  function typeLetter(ch) {
    const t = G.tiles.find(t => t.ch === ch && !G.answer.includes(t)); if (t) pickTile(t);
  }
  function submit() {
    if (G.reveal) return;
    const w = G.answer.map(t => t.ch).join('');
    if (w.length < 3) { if (w.length) { say('At least 3 letters', '#ffd0a8'); G.shake = 0.3; } return; }
    if (G.found.includes(w)) { say('Already found', '#ffd0a8'); G.shake = 0.3; sfx.tone(220, 0.1, 'square', 0.05); return; }
    if (!D.has(w)) { say('Not in the dictionary', '#ffb0a0'); G.shake = 0.4; sfx.tone(160, 0.2, 'sawtooth', 0.06); return; }
    G.found.push(w); G.found.sort((a, b) => a.length - b.length || a.localeCompare(b));
    const pts = [0, 0, 0, 60, 120, 200, 300, 400][w.length] || 500;
    G.score += pts; G.words++; G.last = { w, t: 0 };
    if (w.length === G.root.length) { G.gotFull = true; say(`${w.toUpperCase()}! +${pts}`, '#ffe08a'); sfx.win(); }
    else { say(`+${pts}`, '#c8f0a0'); sfx.tone(660, 0.08, 'triangle', 0.1); sfx.tone(990, 0.1, 'triangle', 0.08); }
    G.answer = [];
    if (G.all.every(x => G.found.includes(x))) { G.score += 500; say('Every word! +500', '#ffe08a'); endRound(); }
  }
  function endRound() {
    G.reveal = true; G.revealT = 0; G.answer = [];
  }
  function afterReveal() {
    if (mode === 0 && !G.gotFull) return finish();
    newRound();
  }
  function finish() {
    G.over = true;
    const k = `best${len}${mode}`, best = store.get(k, 0), rec = G.score > best; if (rec) store.set(k, G.score);
    PP.game.overDelay = 100; sfx.lose();
    PP.result({ title: rec ? 'New high score!' : 'Out of time', score: G.score, label: 'points', record: rec && best > 0, best: Math.max(best, G.score), stats: [{ label: 'Rounds', value: G.round - (G.gotFull ? 0 : 1) }, { label: 'Words', value: G.words }], text: `The word was ${G.root.toUpperCase()}.` });
  }

  function update(dt) {
    if (!G || G.over) return;
    G.msgT -= dt; G.shake = Math.max(0, G.shake - dt); if (G.last) G.last.t += dt;
    if (frozen) return;
    if (G.reveal) { G.revealT += dt; return; }
    if (mode === 0) { G.time -= dt; if (G.time <= 0) { G.time = 0; endRound(); } }
    if (auto && Math.random() < dt * 0.8) { const w = G.all.find(w => !G.found.includes(w)); if (w) { G.answer = []; for (const ch of w) typeLetter(ch); submit(); } }
  }

  // ── DISEGNO ─────────────────────────────────────
  function layout() {
    const W = PP.W, H = PP.H, land = W > H * 1.1, n = G.tiles.length;
    const area = land ? W * 0.6 : W;
    const ts = Math.min((area - 40) / n - 8, land ? H * 0.15 : H * 0.085, 84);
    const cx = land ? area / 2 + 10 : W / 2;
    geo = { W, H, land, ts, cx, ansY: land ? H * 0.36 : H * 0.56, rackY: land ? H * 0.58 : H * 0.7, n };
    geo.list = land ? { x: area + 10, y: 70, w: W - area - 24, h: H - 90 } : { x: 14, y: 70, w: W - 28, h: H * 0.56 - 70 - ts * 0.9 };
    geo.btnY = land ? H * 0.78 : H * 0.84;
  }
  function slotX(i) { const { ts, n, cx } = geo, gap = 8, tot = n * ts + (n - 1) * gap; return cx - tot / 2 + i * (ts + gap) + ts / 2; }
  function tileSprite(ch) {
    return (c, S) => {
      const r = S * 0.12;
      c.fillStyle = 'rgba(0,0,0,.35)'; c.beginPath(); c.roundRect(S * 0.04, S * 0.08, S * 0.92, S * 0.9, r); c.fill();
      c.save(); c.beginPath(); c.roundRect(S * 0.02, S * 0.02, S * 0.92, S * 0.9, r); c.clip();
      c.fillStyle = '#e2c08a'; c.fillRect(0, 0, S, S);
      c.fillStyle = A.pat(c, 'wood', { color: '#e0bc84', scale: 0.35, rings: 0.1, warp: 0.5, seed: ch.charCodeAt(0) }); c.fillRect(0, 0, S, S);
      const g = c.createLinearGradient(0, 0, 0, S); g.addColorStop(0, 'rgba(255,255,255,.35)'); g.addColorStop(0.12, 'rgba(255,255,255,0)'); g.addColorStop(0.85, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(60,30,0,.35)');
      c.fillStyle = g; c.fillRect(0, 0, S, S);
      c.restore();
      // lettera impressa a fuoco
      c.font = `800 ${S * 0.56}px Georgia, 'Times New Roman', serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillStyle = 'rgba(255,240,210,.6)'; c.fillText(ch.toUpperCase(), S * 0.48 + 1, S * 0.5 + 1.5);
      c.fillStyle = '#3a2210'; c.fillText(ch.toUpperCase(), S * 0.48, S * 0.5);
    };
  }
  function drawTile(ctx, t, x, y, s, lift = 0) {
    const S = Math.round(s);
    ctx.drawImage(A.sprite('tile_' + t.ch + S, S, S, tileSprite(t.ch)), x - S / 2, y - S / 2 - lift, S, S);
  }
  function table(ctx) {
    const { W, H } = geo;
    ctx.fillStyle = '#24442e'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = A.pat(ctx, 'felt', { color: '#2a5a3a', scale: 0.7 }); ctx.fillRect(0, 0, W, H);
    A.vignette(ctx, W, H, 0.6);
  }
  function rackBar(ctx, y) {
    // listello di legno su cui stanno le tessere
    const w = geo.n * (geo.ts + 8) + 30, x = geo.cx - w / 2, h = geo.ts * 0.32;
    ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.roundRect(x + 3, y + geo.ts * 0.45 + 6, w, h, 6); ctx.fill();
    ctx.fillStyle = A.pat(ctx, 'wood', { color: '#7a4a22', scale: 0.5 }); ctx.beginPath(); ctx.roundRect(x, y + geo.ts * 0.45, w, h, 6); ctx.fill();
    ctx.fillStyle = 'rgba(255,220,170,.2)'; ctx.fillRect(x + 4, y + geo.ts * 0.45 + 2, w - 8, 3);
  }
  function notepad(ctx) {
    const L = geo.list;
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.4)'; ctx.shadowBlur = 12; ctx.shadowOffsetY = 5;
    ctx.fillStyle = '#fbf6e2'; ctx.fillRect(L.x, L.y, L.w, L.h); ctx.restore();
    ctx.fillStyle = A.pat(ctx, 'paper', { color: '#f8f2da', scale: 0.6 }); ctx.globalAlpha = 0.6; ctx.fillRect(L.x, L.y, L.w, L.h); ctx.globalAlpha = 1;
    ctx.fillStyle = '#d8453a'; ctx.fillRect(L.x, L.y, L.w, 6);
    const head = `${G.all.filter(x => G.found.includes(x)).length} / ${G.all.length} words`;
    PP.text(head, L.x + 12, L.y + 22, 14, '#5a3a20', 'left', 800);
    // tutte le parole come caselle: trovate in chiaro, le altre come trattini (rivelate a fine round)
    const lh = 19, colW = Math.max(90, Math.min(140, L.w / 3)), cols = Math.max(1, Math.floor((L.w - 16) / colW)), rows = Math.max(1, Math.floor((L.h - 44) / lh));
    const list = G.all.slice(0, cols * rows);
    list.forEach((w, i) => {
      const c = Math.floor(i / rows), r = i % rows, x = L.x + 12 + c * colW, y = L.y + 44 + r * lh;
      const got = G.found.includes(w);
      ctx.strokeStyle = 'rgba(90,130,190,.25)'; ctx.beginPath(); ctx.moveTo(L.x + 6, y + 9); ctx.lineTo(L.x + L.w - 6, y + 9); ctx.stroke();
      if (got || G.reveal) PP.text(w.toUpperCase(), x, y, 13, got ? (G.last && G.last.w === w && G.last.t < 1 ? '#c03020' : '#1d3a8a') : 'rgba(150,60,40,.75)', 'left', got ? 800 : 600);
      else { ctx.fillStyle = 'rgba(29,58,138,.35)'; for (let k = 0; k < w.length; k++) ctx.fillRect(x + k * 10, y + 3, 7, 2); }
    });
    if (G.all.length > list.length) PP.text(`+${G.all.length - list.length} more`, L.x + L.w - 10, L.y + 22, 11, '#8a6a4a', 'right', 700);
  }
  const BTN = [];
  function draw(ctx, W, H) {
    if (!G) prep();
    layout(); table(ctx); notepad(ctx);
    const { ts } = geo;
    // risposta in costruzione
    const shake = G.shake > 0 ? Math.sin(G.shake * 60) * 6 * G.shake : 0;
    for (let i = 0; i < geo.n; i++) { ctx.fillStyle = 'rgba(0,0,0,.18)'; ctx.beginPath(); ctx.roundRect(slotX(i) - ts / 2, geo.ansY - ts / 2, ts * 0.92, ts * 0.9, ts * 0.12); ctx.fill(); }
    rackBar(ctx, geo.rackY);
    let ri = 0;
    hits = [];
    for (const t of G.tiles) {
      const ai = G.answer.indexOf(t), inAns = ai >= 0;
      t.tx = inAns ? slotX(ai) + shake : slotX(ri); t.ty = inAns ? geo.ansY : geo.rackY;
      if (!inAns) ri++;
      if (!t.init) { t.x = t.tx; t.y = t.ty; t.init = true; }
      t.x = lerp(t.x, t.tx, 0.35); t.y = lerp(t.y, t.ty, 0.35);
      hits.push({ t, x: t.x - ts / 2, y: t.y - ts / 2, w: ts, h: ts });
    }
    // le tessere del leggio sono ordinate per posizione nella lista
    const rack = G.tiles.filter(t => !G.answer.includes(t)); rack.forEach((t, i) => { t.tx = slotX(i); });
    for (const t of G.tiles) drawTile(ctx, t, t.x, t.y, ts, G.answer.includes(t) ? 0 : 0);
    // pulsanti
    BTN.length = 0;
    const labels = G.reveal ? [['Next round', 'next']] : [['Shuffle', 'shuffle'], ['Clear', 'clear'], ['Enter', 'enter']];
    if (!G.reveal && mode === 1) labels.push(['Reveal', 'reveal']);
    const bw = Math.min(118, (geo.land ? W * 0.6 : W) / Math.max(3, labels.length) - 14), by = geo.btnY;
    const tot = labels.length * (bw + 12) - 12; let bx = geo.cx - tot / 2;
    if (G.reveal && mode === 0 && !G.gotFull) labels[0][0] = 'See results';
    for (const [l, a] of labels) { const r = A.button(ctx, bx, by, bw, 46, l, { primary: a === 'enter' || a === 'next', color: '#c8862a' }); BTN.push({ ...r, a }); bx += bw + 12; }
    // timer e punteggio
    PP.text(`${G.score}`, 16, 28, 24, '#ffe9b8', 'left', 900);
    PP.text(`Round ${G.round}`, 16, 50, 12, 'rgba(255,240,210,.6)', 'left', 800);
    if (mode === 0) {
      const m = Math.floor(G.time / 60), s = Math.floor(G.time % 60), tx = geo.land ? geo.cx : W / 2;
      PP.text(`${m}:${String(s).padStart(2, '0')}`, tx, 30, 22, G.time < 20 ? '#ff8a7a' : '#fff', 'center', 900);
      if (!G.gotFull && !G.reveal) PP.text(`Find a ${G.root.length}-letter word to continue`, tx, 52, 11, 'rgba(255,240,210,.7)', 'center', 700);
      else if (G.gotFull && !G.reveal) PP.text('Next round unlocked ✓', tx, 52, 11, '#c8f0a0', 'center', 800);
    }
    if (G.reveal) PP.text(`The word was ${G.root.toUpperCase()}`, geo.cx, geo.ansY - ts * 0.85, 18, '#ffe08a', 'center', 900);
    if (G.msgT > 0) { ctx.globalAlpha = clamp(G.msgT * 2, 0, 1); PP.text(G.msg, geo.cx, geo.ansY - ts * 0.85, 18, G.msgCol, 'center', 900); ctx.globalAlpha = 1; }
  }

  // ── INPUT ───────────────────────────────────────
  function action(a) {
    if (a === 'shuffle') { const rack = G.tiles.filter(t => !G.answer.includes(t)); PP.shuffle(rack); G.tiles = G.answer.concat(rack); sfx.noise(0.15, 0.06, 1200); }
    else if (a === 'clear') G.answer = [];
    else if (a === 'enter') submit();
    else if (a === 'next') afterReveal();
    else if (a === 'reveal') endRound();
  }
  function pointerDown(p) {
    if (!G || frozen || G.over) return;
    for (const b of BTN) if (A.hit(p, b)) return action(b.a);
    for (const h of hits) if (p.x >= h.x && p.x <= h.x + h.w && p.y >= h.y && p.y <= h.y + h.h) return pickTile(h.t);
  }
  function keyDown(code) {
    if (!G || frozen || G.over) return;
    if (/^Key[A-Z]$/.test(code) && !G.reveal) typeLetter(code.slice(3).toLowerCase());
    else if (code === 'Backspace') G.answer.pop();
    else if (code === 'Enter') G.reveal ? afterReveal() : submit();
    else if (code === 'Space') action('shuffle');
    else if (code === 'Escape') G.answer = [];
  }

  function demo(n) {
    len = n === 3 ? 2 : 1; mode = 0; start(); frozen = true;
    const roots = { 1: 'planet', 2: 'garden', 3: 'kitchen' }, w = roots[n];
    G.root = w; G.all = subWords(w).filter(x => x.length >= 3); let letters; do { letters = PP.shuffle(w.split('')); } while (letters.join('') === w);
    G.tiles = letters.map((ch, i) => ({ ch, id: i, slot: -1 }));
    const want = { 1: ['ant', 'lane', 'plan', 'plant', 'panel', 'tape', 'pelt', 'lent'], 2: ['den', 'dare', 'read', 'range', 'drag', 'grade', 'near', 'garden', 'danger', 'ranged'], 3: ['kit', 'itch', 'kitchen', 'thick', 'chin', 'then', 'nick'] }[n];
    G.found = G.all.filter(x => want.includes(x)); G.score = [0, 980, 2240, 3410][n]; G.round = [0, 2, 3, 5][n]; G.time = [0, 96, 41, 118][n];
    G.gotFull = n !== 1;
    if (n === 1) { G.answer = ['p', 'l', 'a'].map(ch => G.tiles.find(t => t.ch === ch)); }
    if (n === 2) { G.last = { w: 'danger', t: 0.3 }; G.msg = 'DANGER! +300'; G.msgT = 99; G.msgCol = '#ffe08a'; }
    if (n === 3) { G.reveal = true; G.revealT = 1; }
  }
  function icon(c, S) {
    c.fillStyle = '#2a5a3a'; c.fillRect(0, 0, S, S); c.fillStyle = A.pat(c, 'felt', { color: '#2a5a3a', scale: 0.7 }); c.fillRect(0, 0, S, S);
    const ts = S * 0.42;
    [['w', 0.28, 0.3, -0.12], ['o', 0.72, 0.32, 0.1], ['r', 0.3, 0.72, 0.08], ['d', 0.72, 0.7, -0.06]].forEach(([ch, x, y, r]) => { c.save(); c.translate(x * S, y * S); c.rotate(r); c.drawImage(A.sprite('tile_' + ch + Math.round(ts), Math.round(ts), Math.round(ts), tileSprite(ch)), -ts / 2, -ts / 2, ts, ts); c.restore(); });
  }

  PP.run({
    id: GAME_ID,
    title: 'Word Scramble',
    intro: 'Unscramble the wooden letter tiles to find the hidden word, and every shorter word along the way.\nIn Timed mode you need the full-length word to reach the next round.',
    stats: () => [{ label: 'Best', value: store.get(`best${len}${mode}`, 0), hi: true }, { label: 'Games', value: store.get('played', 0) }],
    choices: () => [
      { label: 'Mode', style: 'cards', value: mode, onChange: i => { mode = i; PP.showMain(); }, options: [{ label: 'Timed', desc: '2½ minutes per round; find the full word to go on' }, { label: 'Relaxed', desc: 'No clock: move on whenever you like' }] },
      { label: 'Letters', options: LENS.map(n => `${n} letters`), value: len, onChange: i => { len = i; PP.showMain(); } },
    ],
    playLabel: 'Deal the tiles',
    pauseText: () => `Round ${G.round} · ${G.found.length}/${G.all.length} words`,
    init() { mode = store.get('mode', 0); len = store.get('len', 1); },
    start() { auto = false; frozen = false; store.set('mode', mode); store.set('len', len); start(); },
    update, draw, pointerDown, keyDown, demo, icon,
  });
})();
