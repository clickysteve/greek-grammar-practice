/* Today: one short, mixed, finite session built from everything the suite already knows about you.
 * Due reviews first, then weak spots, then a couple of new words. Reads and writes the same stores as
 * the flashcards (gvm_vocab_srs) and grammar (gvm_grammar), through the same scheduler (GSSrs).
 * Rules: a due item moves on the ladder once per session, on the first try. Something you get wrong
 * comes back at the end until it sticks. Items that are not due only move if you miss them. */
(function () {
  'use strict';
  var U = window.UI, S = window.GSSrs, esc = U.esc, shuffle = U.shuffle, MASTER = S.MASTER;
  var app = document.getElementById('app');
  var LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1'];
  var SIZES = [[6, 'Εσπρέσο', 'about 2 min', 'espresso'], [12, 'Φρέντο', 'about 5 min', 'freddo'], [20, 'Φραπές', 'about 9 min', 'frappe']];
  var vs = U.get('gvm_vocab_srs', {}), gs = U.get('gvm_grammar', {}), cfg = U.get('gvm_today', {});
  ['__settings', '__lessons', '__open', '__srs', '__practice'].forEach(function (k) { if (!gs[k]) gs[k] = {}; });
  if (gs.__version == null) gs.__version = 2;
  var G = window.GRAMMAR, byId = {}; G.forEach(function (p) { byId[p.id] = p; });
  var track = U.get('gvm_vocab_track', {});
  var WORDS = window.VOCAB.concat((track.__custom || []).filter(function (w) { return w && w.gr && w.en && !window.VOCAB.some(function (x) { return x.gr === w.gr; }); }));
  if (window.GVSrsBridge && GVSrsBridge.seedInto(vs)) U.set('gvm_vocab_srs', vs);
  if (!cfg.level) { // start from the highest level with a lesson already read
    cfg.level = LEVELS.filter(function (l) { return G.some(function (p) { return p.level === l && gs.__lessons[p.id]; }); }).pop() || 'A1';
  }
  var maxLv = function () { return LEVELS.indexOf(cfg.level); };
  function upTo(l) { return !l || LEVELS.indexOf(l) <= maxLv(); }
  function art(w) { return (w.art ? w.art + ' ' : '') + w.gr; }
  function pick(a) { return a[Math.floor(Math.random() * a.length)]; }
  function isDue(r) { return r && r.stage < MASTER && (r.due || 0) <= Date.now(); }

  /* ------------------------------------------------ building questions */
  function tokens(en) { return en.toLowerCase().replace(/\([^)]*\)/g, '').split(/[^a-z]+/).filter(function (t) { return t.length > 3; }); }
  function others(w, n) { // same kind of word, clearly different meaning
    var t = tokens(w.en), pool = WORDS.filter(function (x) { return x.gr !== w.gr && x.en !== w.en && x.pos === w.pos && !tokens(x.en).some(function (y) { return t.indexOf(y) > -1; }); });
    var near = pool.filter(function (x) { return x.theme === w.theme && upTo(x.level); });
    return shuffle(near.length >= n ? near : pool).slice(0, n);
  }
  function cloze(w) {
    if (!w.ex || !w.ex.gr) return null;
    var s = w.ex.gr, i = s.indexOf(w.gr), L = /[\u0370-\u03ff\u1f00-\u1fff]/;
    if (i < 0 || (i && L.test(s[i - 1])) || L.test(s[i + w.gr.length] || '')) return null;
    return { pre: s.slice(0, i), post: s.slice(i + w.gr.length) };
  }
  function qWord(w, kind) {
    var c = cloze(w), o = others(w, 3), q = { word: w, say: art(w), more: w.ex && w.ex.gr ? w.ex.gr + '|' + (w.ex.en || '') : '' };
    var kinds = ['mean', 'greek']; if (c && o.length > 2) kinds.push('cloze', 'cloze'); if (U.hasVoice()) kinds.push('hear', 'hear');
    kind = kind || pick(kinds);
    if (kind === 'greek') return Object.assign(q, { label: 'How do you say it?', main: w.en, opts: shuffle([w].concat(o).map(art)), ans: art(w) });
    if (kind === 'cloze' && c) return Object.assign(q, { label: 'Which word fits?', sent: esc(c.pre) + '<span class="gap">&nbsp;</span>' + esc(c.post), en: w.ex.en, opts: shuffle([w].concat(o).map(function (x) { return x.gr; })), ans: w.gr, say: w.ex.gr, more: w.gr + '|' + w.en });
    if (kind === 'hear') return Object.assign(q, { label: 'Listen. What does it mean?', hear: true, opts: shuffle([w].concat(o).map(function (x) { return x.en; })), ans: w.en, reveal: art(w) });
    return Object.assign(q, { label: 'What does it mean?', main: art(w), sayNow: true, opts: shuffle([w].concat(o).map(function (x) { return x.en; })), ans: w.en });
  }
  function qGrammar(p, it, due) {
    var cue = (it.text.match(/\(([^)]+)\)\s*$/) || [])[1], raw = it.text.replace(/\s*\([^)]+\)\s*$/, '').split('{b}');
    return { point: p, due: due, label: p.title, sent: esc(raw[0]) + '<span class="gap">&nbsp;</span>' + esc(raw[1] || ''), cue: cue, en: it.en.replace(/\s*\([^)]*\)\s*$/, ''), opts: shuffle(it.choices), ans: it.answer, say: raw[0] + it.answer + (raw[1] || '') };
  }
  var TENSES = { present: 'present', past: 'simple past', future: 'simple future', pastCont: 'past continuous', futureCont: 'future continuous' }, WHO = ['εγώ', 'εσύ', 'αυτή', 'εμείς', 'εσείς', 'αυτοί'];
  function qVerb() {
    var allowed = maxLv() < 1 ? ['present'] : maxLv() < 2 ? ['present', 'past', 'future'] : Object.keys(TENSES), rate = U.get('gvm_ratings', {}), pool = [];
    window.VERBS.forEach(function (v) {
      var c = window.CONJUGATIONS[v.english]; if (!c) return;
      allowed.forEach(function (t) { if (c[t] && c[t].length === 6 && new Set(c[t]).size === 6 && (upTo(v.level) || maxLv() > 1)) pool.push([v, t, Object.keys(rate).some(function (k) { return k.indexOf(v.set + '__' + v.english + '__' + t) === 0 && rate[k] <= 2; })]); });
    });
    var weak = pool.filter(function (x) { return x[2]; }), x = pick(weak.length && Math.random() < .6 ? weak : pool); if (!x) return null;
    var c = window.CONJUGATIONS[x[0].english], i = Math.floor(Math.random() * 6), ans = c[x[1]][i];
    var alt = allowed.filter(function (t) { return t !== x[1] && c[t] && c[t][i] && c[t][i] !== ans; }).map(function (t) { return c[t][i]; });
    var o = shuffle(alt).slice(0, 1).concat(shuffle(c[x[1]].filter(function (f) { return f !== ans; }))).filter(function (f, k, a) { return a.indexOf(f) === k; }).slice(0, 3);
    return { label: 'Pick the form: ' + TENSES[x[1]], main: WHO[i] + ' …', cue: x[0].present + ', to ' + x[0].english, opts: shuffle(o.concat(ans)), ans: ans, say: WHO[i] + ' ' + ans };
  }
  function qGender() {
    var w = pick(WORDS.filter(function (x) { return x.pos === 'noun' && /^(ο|η|το)$/.test(x.art) && upTo(x.level); }));
    return { label: 'Which article?', main: '… ' + w.gr, en: w.en, opts: ['ο', 'η', 'το'], ans: w.art, say: art(w) };
  }
  function qPlural() {
    var w = pick(WORDS.filter(function (x) { return x.pos === 'noun' && x.pl && /^(ο|η|το)$/.test(x.art) && upTo(x.level) && x.gr.indexOf(' ') < 0; }));
    var stem = w.pl.split(' ')[1], base = stem.replace(/(οι|ες|εις|ιά|ια|ά|α|οί|είς|ές|η|ή)$/, ''), acc = /[άέήίόύώ]/.test(base);
    var ends = acc ? ['οι οι', 'οι ες', 'τα α', 'τα ια', 'οι εις'] : ['οι οί', 'οι ές', 'τα ά', 'τα ιά', 'οι είς'];
    var o = ends.map(function (e) { e = e.split(' '); return e[0] + ' ' + base + e[1]; }).filter(function (x) { return x !== w.pl; });
    return { label: 'More than one', main: art(w), en: w.en, opts: shuffle(shuffle(o).slice(0, 3).concat(w.pl)), ans: w.pl, say: w.pl };
  }
  function qOrder(avoid) {
    var w = pick(WORDS.filter(function (x) { if (!x.ex || !x.ex.en || !upTo(x.level) || avoid[x.gr]) return false; var n = x.ex.gr.split(/\s+/).length; return n >= 4 && n <= 7; }));
    return w ? { type: 'order', label: 'Put it in order', main: w.ex.en, words: w.ex.gr.split(/\s+/), ans: w.ex.gr, say: w.ex.gr } : null;
  }

  function build(n) {
    var q = [], used = {}, intro = [];
    function word(w, extra) { used[w.gr] = 1; return Object.assign(qWord(w), extra || {}); }
    // 1. grammar that is due, two or three sentences per point
    var due = shuffle(G.filter(function (p) { return isDue(gs.__srs[p.id]); })).slice(0, n > 12 ? 2 : 1);
    due.forEach(function (p) { shuffle(p.items).slice(0, n > 6 ? 3 : 2).forEach(function (it) { q.push(qGrammar(p, it, true)); }); });
    if (!due.length) {
      var read = G.filter(function (p) { return gs.__lessons[p.id]; });
      read.sort(function (a, b) { function acc(p) { var r = gs.__practice[p.id]; return r && r.seen ? r.correct / r.seen : .7; } return acc(a) - acc(b) + (Math.random() - .5) * .3; });
      var from = read.length ? read.slice(0, 4) : G.filter(function (p) { return p.level === cfg.level; }).slice(0, 5);
      for (var i = 0; i < Math.max(1, Math.round(n / 5)); i++) { var p = pick(from), its = p.items.filter(function (it) { return !/\)\s*$/.test(it.en) && !q.some(function (x) { return x.item === it; }); }); if (its.length) { var it = pick(its), g = qGrammar(p, it, false); g.item = it; q.push(g); } }
    }
    // 2. other question kinds, for variety
    var k = n > 12 ? 2 : 1, x;
    for (i = 0; i < k; i++) { if ((x = qVerb())) q.push(x); if ((x = qOrder(used))) q.push(x); if (n > 6) q.push(i ? qPlural() : pick([qGender, qPlural])()); }
    // 3. new words: shown first, asked a little later
    var fresh = shuffle(WORDS.filter(function (w) { return !vs[w.gr] && w.level === cfg.level && w.ex; }));
    fresh.sort(function (a, b) { return (a.register === 'expressive') - (b.register === 'expressive'); });
    intro = fresh.slice(0, 60); intro = shuffle(intro).slice(0, Math.round(n / 6));
    // 4. words that are due fill what is left, weakest first; then known words; then the level's words
    var room = n - q.length - intro.length - (n > 6 ? 1 : 0);
    var dueW = shuffle(WORDS.filter(function (w) { return isDue(vs[w.gr]); })).sort(function (a, b) { return vs[a.gr].stage - vs[b.gr].stage; });
    var known = shuffle(WORDS.filter(function (w) { return vs[w.gr] && !isDue(vs[w.gr]); })).sort(function (a, b) { return vs[a.gr].stage - vs[b.gr].stage; });
    var rest = shuffle(WORDS.filter(function (w) { return !vs[w.gr] && w.level === cfg.level && intro.indexOf(w) < 0; }));
    dueW.concat(known, rest).slice(0, Math.max(0, room)).forEach(function (w) { q.push(word(w, { due: isDue(vs[w.gr]) })); });
    q = shuffle(q);
    if (n > 6) { // one round of pairs in the middle
      var pw = shuffle(WORDS.filter(function (w) { return !used[w.gr] && intro.indexOf(w) < 0 && w.en.length < 24 && w.gr.length < 14 && (vs[w.gr] || w.level === cfg.level); })), pairs = [];
      pw.forEach(function (w) { if (pairs.length < 5 && !pairs.some(function (y) { return y.en === w.en; })) pairs.push(w); });
      q.splice(Math.floor(q.length / 2), 0, { type: 'match', label: 'Find the pairs', pairs: pairs });
    }
    intro.forEach(function (w, j) { // introduce at a, quiz three questions later
      var at = Math.min(q.length, j * 3);
      q.splice(at, 0, { type: 'intro', word: w }); q.splice(Math.min(q.length, at + 4), 0, Object.assign(qWord(w, pick(['mean', 'greek'])), { fresh: true }));
    });
    return q;
  }

  /* ------------------------------------------------ playing */
  var ses, cur, put, locked;
  function start(n) {
    var q = build(n); cfg.size = n; U.set('gvm_today', cfg);
    ses = { queue: q, total: q.filter(function (x) { return x.type !== 'intro'; }).length, states: [], right: 0, miss: [], points: {} };
    q.forEach(function (x) { if (x.point && x.due) { var r = ses.points[x.point.id] = ses.points[x.point.id] || { need: 0, seen: 0, right: 0 }; r.need++; } });
    document.body.classList.add('playing');
    app.innerHTML = '<div class="play-top"><button class="icon-btn" id="quit" aria-label="Stop here">' + ART.line('close') + '</button><div id="beads"></div><button class="icon-btn" id="snd"></button></div><div id="q" aria-live="polite"></div>';
    put = U.beads(document.getElementById('beads'), ses.total);
    var sb = document.getElementById('snd');
    function paint() { sb.innerHTML = ART.line(U.soundOn() ? 'say' : 'mute'); sb.setAttribute('aria-label', U.soundOn() ? 'Turn sounds off' : 'Turn sounds on'); } paint();
    sb.onclick = function () { U.set('gvm_sound', !U.soundOn()); paint(); sb.blur(); };
    document.getElementById('quit').onclick = function () { ses = null; U.stopSpeech(); location.href = 'index.html'; };
    next();
  }
  function box() { return document.getElementById('q'); }
  function next() {
    U.stopSpeech(); locked = false; cur = ses.queue.shift(); if (!cur) return finish();
    if (cur.type === 'intro') return intro(); if (cur.type === 'match') return match(); if (cur.type === 'order') return order();
    var long = cur.opts.some(function (o) { return o.length > 13; });
    box().innerHTML = '<div class="card ask"><p class="ask-label">' + esc(cur.label) + (cur.fresh ? ' (you just met this one)' : cur.again ? ' (one more go)' : '') + '</p>' +
      (cur.hear ? '<div class="ask-main">' + U.say(cur.say) + '<span id="heard">…</span></div>' : cur.sent ? '<div class="ask-sent">' + cur.sent + '</div>' : '<div class="ask-main"><span>' + esc(cur.main) + '</span>' + (cur.sayNow ? U.say(cur.say) : '') + '</div>') +
      (cur.cue ? '<div class="cue">' + esc(cur.cue) + '</div>' : '') + (cur.en ? '<p class="ask-en">' + esc(cur.en) + '</p>' : '') +
      '<div class="choices' + (long ? ' long' : '') + '">' + cur.opts.map(function (o, i) { return '<button class="choice" data-o="' + esc(o) + '"><span class="ck">' + (i + 1) + '</span>' + esc(o) + '</button>'; }).join('') + '</div></div><div id="v"></div>';
    box().querySelectorAll('.choice').forEach(function (b) { b.onclick = function () { answer(b.getAttribute('data-o') === cur.ans, b); }; });
    if (cur.hear) U.speak(cur.say);
  }
  function grade(ok) { // first try only
    if (cur.again) return;
    if (window.GSStats) GSStats.touchStreak();
    if (ok) ses.right++; else ses.miss.push(cur);
    var res, r;
    if (cur.word) {
      var k = cur.word.gr; r = vs[k];
      if (cur.fresh && !r) r = vs[k] = { stage: 0, due: 0, seen: 0, correct: 0, last: null };
      if (r) {
        r.seen = (r.seen || 0) + 1; if (ok) r.correct = (r.correct || 0) + 1; r.last = Date.now();
        if (cur.fresh || cur.due || !ok) { res = S.applyGrade(r.stage, ok); r.stage = res.stage; r.due = res.due; if (res.lapse && !cur.fresh) r.lapses = (r.lapses || 0) + 1; GVSrsBridge.writeRating(k, S.ratingFromStage(r.stage)); }
        U.set('gvm_vocab_srs', vs);
      }
    } else if (cur.point) {
      var id = cur.point.id;
      if (cur.due) { r = ses.points[id]; r.seen++; if (ok) r.right++; if (r.seen === r.need) schedulePoint(id, r.right / r.need >= .6); }
      else { r = gs.__practice[id] = gs.__practice[id] || { seen: 0, correct: 0 }; r.seen++; if (ok) r.correct++; }
      U.set('gvm_grammar', gs);
    }
  }
  function schedulePoint(id, ok) { var r = gs.__srs[id], res = S.applyGrade(r.stage, ok); r.seen = (r.seen || 0) + 1; if (ok) r.correct = (r.correct || 0) + 1; else r.incorrect = (r.incorrect || 0) + 1; r.last = Date.now(); r.stage = res.stage; r.due = res.due; if (res.lapse) r.lapses = (r.lapses || 0) + 1; }
  function answer(ok, btn) {
    if (locked) return; locked = true;
    box().querySelectorAll('.choice').forEach(function (b) { b.disabled = true; if (b.getAttribute('data-o') === cur.ans) b.classList.add('correct'); else if (b === btn) b.classList.add('wrong'); });
    var g = box().querySelector('.gap'); if (g) g.textContent = cur.ans;
    var h = document.getElementById('heard'); if (h) h.textContent = cur.reveal;
    verdict(ok);
  }
  var YES = ['Μπράβο!', 'Σωστά!', 'Τέλεια!', 'Ωραία!', 'Ακριβώς!'], NO = ['Όχι ακριβώς', 'Κοντά ήσουν', 'Δεν πειράζει'];
  function verdict(ok, note) {
    grade(ok); U.sound(ok ? 'good' : 'bad'); if (cur.say) U.speak(cur.say);
    if (ok || cur.again) { ses.states.push(ok && !cur.again ? 'ok' : 'miss'); put(ses.states); }
    else { ses.queue.push(Object.assign({}, cur, { again: true, opts: cur.opts && shuffle(cur.opts) })); }
    var more = (cur.more || '').split('|'), full = cur.type === 'order' || cur.point ? cur.say : cur.ans;
    var body = note || (ok ? (more[0] ? '<span class="gr">' + esc(more[0]) + '</span> ' + esc(more[1]) : '') : '<span class="gr">' + esc(full) + '</span>' + (cur.word ? ' = ' + esc(cur.ans === cur.word.en ? art(cur.word) : cur.word.en) : ''));
    document.getElementById('v').innerHTML = '<div class="verdict ' + (ok ? 'ok' : 'no') + '">' + (cur.say ? U.say(cur.say) : '') + '<div><b lang="el">' + pick(ok ? YES : NO) + '</b><p>' + body +
      (!ok && cur.point ? ' <a href="grammar.html#' + cur.point.id + '" target="_blank" rel="noopener">See the lesson</a>' : '') + '</p></div><button class="btn-primary" id="go">Next</button></div>';
    var go = document.getElementById('go'); go.onclick = next; go.focus({ preventScroll: true });
    go.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  function intro() {
    var w = cur.word;
    box().innerHTML = '<div class="card ask newword"><p class="ask-label" style="margin:0">A new word for you</p><div class="ask-main" lang="el">' + esc(art(w)) + U.say(art(w)) + '</div><div style="font-size:22px">' + esc(w.en) + '</div>' + (w.pl ? '<div class="muted" lang="el">' + esc(w.pl) + '</div>' : '') +
      (w.ex ? '<div style="margin-top:14px"><div class="gr" style="font-size:20px" lang="el">' + esc(w.ex.gr) + ' ' + U.say(w.ex.gr, true) + '</div><div class="muted">' + esc(w.ex.en) + '</div></div>' : '') + '<button class="btn-primary" id="go">Got it</button></div>';
    U.speak(art(w)); var go = document.getElementById('go'); go.onclick = next; go.focus({ preventScroll: true });
  }
  function match() {
    var gr = shuffle(cur.pairs), en = shuffle(cur.pairs), sel = null, left = cur.pairs.length, bad = 0, h = '';
    gr.forEach(function (w, i) { h += '<button data-w="' + esc(w.gr) + '" data-s="0" lang="el">' + esc(w.gr) + '</button><button data-w="' + esc(en[i].gr) + '" data-s="1">' + esc(en[i].en) + '</button>'; });
    box().innerHTML = '<div class="card"><p class="ask-label">' + cur.label + '</p><div class="match">' + h + '</div></div><div id="v"></div>';
    box().querySelectorAll('.match button').forEach(function (b) { b.onclick = function () {
      if (b.classList.contains('gone') || locked) return; b.classList.remove('shake');
      if (!sel || sel.dataset.s === b.dataset.s) { if (sel) sel.classList.remove('sel'); sel = sel === b ? null : b; if (sel) { b.classList.add('sel'); if (b.dataset.s === '0') U.speak(b.dataset.w); } return; }
      if (sel.dataset.w === b.dataset.w) { [sel, b].forEach(function (x) { x.classList.remove('sel'); x.classList.add('gone'); }); if (--left) U.sound('good'); }
      else { bad++; U.sound('bad'); [sel, b].forEach(function (x) { x.classList.remove('sel'); void x.offsetWidth; x.classList.add('shake'); }); }
      sel = null; if (!left) { locked = true; matched(bad); }
    }; });
  }
  function matched(bad) { if (window.GSStats) GSStats.touchStreak(); if (!bad) ses.right++; ses.states.push(bad ? 'miss' : 'ok'); put(ses.states); U.sound('good');
    document.getElementById('v').innerHTML = '<div class="verdict ok"><div><b lang="el">' + (bad ? 'Τα βρήκες όλα!' : 'Χωρίς λάθος!') + '</b><p>' + (bad ? 'All paired up.' : 'Not a single slip.') + '</p></div><button class="btn-primary" id="go">Next</button></div>'; var go = document.getElementById('go'); go.onclick = next; go.focus({ preventScroll: true }); go.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  function order() {
    var bank = shuffle(cur.words.map(function (w, i) { return { w: w, i: i }; })), placed = [];
    if (bank.map(function (t) { return t.w; }).join(' ') === cur.ans) bank.reverse();
    function draw() {
      box().innerHTML = '<div class="card"><p class="ask-label">' + cur.label + (cur.again ? ' (one more go)' : '') + '</p><div class="ask-sent">' + esc(cur.main) + '</div><div class="answer-zone" id="zone">' + placed.map(function (t) { return '<button class="tile" data-i="' + t.i + '">' + esc(t.w) + '</button>'; }).join('') + '</div><div class="bank">' + bank.map(function (t) { return '<button class="tile" data-i="' + t.i + '">' + esc(t.w) + '</button>'; }).join('') + '</div></div><div id="v"></div>';
      box().querySelectorAll('.tile').forEach(function (b) { b.onclick = function () { if (locked) return; move(+b.dataset.i); }; });
      if (!bank.length) {
        locked = true; var got = placed.map(function (t) { return t.w; }).join(' '), ok = got === cur.ans; document.getElementById('zone').classList.add(ok ? 'ok' : 'bad');
        verdict(ok, ok ? '' : '<span class="gr" lang="el">' + esc(cur.ans) + '</span><br>Greek word order is flexible, so yours may work too. This is the order we had.');
      }
    }
    function move(i) { var a = bank.some(function (t) { return t.i === i; }) ? bank : placed, b = a === bank ? placed : bank, k = a.findIndex(function (t) { return t.i === i; }); b.push(a.splice(k, 1)[0]); draw(); }
    cur.key = function (n) { if (bank[n]) move(bank[n].i); }; cur.back = function () { if (placed.length && !locked) move(placed[placed.length - 1].i); };
    draw();
  }
  document.addEventListener('keydown', function (e) {
    if (!ses || !cur || e.metaKey || e.ctrlKey || e.altKey) return;
    if (/^[1-9]$/.test(e.key) && !locked) { if (cur.type === 'order') cur.key(+e.key - 1); else { var b = box().querySelectorAll('.choice')[+e.key - 1]; if (b) b.click(); } }
    else if (e.key === 'Backspace' && cur.back) { e.preventDefault(); cur.back(); }
    else if ((e.key === 'Enter' || e.key === ' ') && !/^(BUTTON|A)$/.test(document.activeElement.tagName)) { var g = document.getElementById('go'); if (g) { e.preventDefault(); g.click(); } }
  });
  function finish() {
    var s = ses; ses = null; document.body.classList.remove('playing'); U.sound('win');
    var p = U.award(), st = GSStats.streak();
    app.innerHTML = '<div class="card done">' + U.prizeHtml(p) + '<h1 lang="el">' + (s.right === s.total ? 'Άψογα!' : 'Τα κατάφερες!') + '</h1><p>' + s.right + ' of ' + s.total + ' right first time. ' + (st.days > 1 ? st.days + ' days in a row.' : 'That is today done.') + '</p>' +
      (s.miss.length ? '<div class="misses"><h2>Worth another look</h2>' + s.miss.map(function (m) { var g = m.word ? art(m.word) : m.say, e = m.word ? m.word.en : m.type === 'order' ? m.main : m.en || m.cue || ''; return '<div><span><b lang="el">' + esc(g) + '</b><em>' + esc(e) + '</em></span>' + U.say(g, true) + '</div>'; }).join('') + '</div>' : '') +
      '<div class="row"><a class="btn btn-primary" href="index.html">Back to the kiosk</a><button id="more">Another round</button></div></div>';
    document.getElementById('more').onclick = function () { start(cfg.size || 12); }; window.scrollTo(0, 0);
  }

  function lobby() {
    app.innerHTML = '<h1>Today</h1><p class="lede">One mixed round: reviews that are due, things you find tricky, and a few new words. Pick a size.</p><div class="sizes">' +
      SIZES.map(function (s) { return '<a class="size' + (s[0] === (cfg.size || 12) ? ' pick' : '') + '" href="?n=' + s[0] + '">' + ART.svg(s[3], 72) + '<b lang="el">' + s[1] + '</b><span>' + s[2] + '</span></a>'; }).join('') + '</div>' +
      '<div class="card" style="margin-top:26px"><h2>Your level</h2><p class="muted" style="margin:0 0 14px">New words and extra questions come from here. Reviews come from whatever you have already studied.</p><div class="levels">' + LEVELS.map(function (l) { return '<button data-l="' + l + '"' + (l === cfg.level ? ' class="active" aria-pressed="true"' : '') + '>' + l + '</button>'; }).join('') + '</div></div>';
    app.querySelectorAll('[data-l]').forEach(function (b) { b.onclick = function () { cfg.level = b.dataset.l; U.set('gvm_today', cfg); lobby(); }; });
  }
  var n = +(location.search.match(/[?&]n=(\d+)/) || [])[1];
  if (!n) lobby();
  else { // give the browser a moment to list its voices, so listening questions can be included
    var go = function () { start(Math.max(6, Math.min(20, n))); };
    if (U.hasVoice() || !window.speechSynthesis) go(); else setTimeout(go, 350);
  }
})();
