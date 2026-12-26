/* Περίπτερο: the shared shell. Load right after <body data-page="…"> (after greeksuite.art.js).
 * Theme, awning + navigation, Greek speech, sounds, worry-bead progress, stickers. Exposes window.UI. */
window.UI = (function () {
  'use strict';
  var root = document.documentElement;
  function get(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
  function set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function shuffle(a) { var c = a.slice(); for (var i = c.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = c[i]; c[i] = c[j]; c[j] = t; } return c; }

  /* The kiosk opens at seven and puts its lights on in the evening, unless you say otherwise. */
  var hour = new Date().getHours(), theme = get('gvm_theme', null) || (hour >= 7 && hour < 19 ? 'day' : 'night');
  function paint() { root.setAttribute('data-theme', theme); }
  paint();

  /* ---- navigation ---- */
  var page = document.body.getAttribute('data-page') || '';
  var GROUPS = {
    practice: [['verbs', 'verbs.html', 'Verbs'], ['builder', 'builder.html', 'Word order'], ['micro', 'micro.html', 'Quick-fire'], ['writing', 'vocab.html', 'Writing']],
    words: [['flashcards', 'flashcards.html', 'Flashcards'], ['words', 'words.html', 'Word list']]
  };
  var NAV = [['today', 'today.html', 'Today', 'freddo'], ['stories', 'stories.html', 'Stories', 'newspaper'], ['grammar', 'grammar.html', 'Grammar', 'crossword'], ['practice', 'verbs.html', 'Practice', 'battery'], ['words', 'flashcards.html', 'Words', 'sweets']];
  var group = Object.keys(GROUPS).filter(function (g) { return GROUPS[g].some(function (x) { return x[0] === page; }); })[0];
  var on = group || page;
  var days = (window.GSStats ? GSStats.streak().days : 0) || 0;
  document.write('<div class="awning"></div><header class="top"><a class="brand" href="index.html" lang="el">Περίπτερο</a>' +
    '<nav class="mainnav" aria-label="Main">' + NAV.map(function (n) {
      return '<a href="' + n[1] + '"' + (n[0] === on ? ' class="on" aria-current="page"' : '') + '>' + ART.svg(n[3], 30) + n[2] + '</a>';
    }).join('') + '</nav><div class="top-tools"><a href="stats.html" title="Your progress" aria-label="Your progress, ' + days + ' day streak">' + ART.svg('beads', 24) + days + '</a>' +
    '<button id="themeBtn" aria-label="Switch between day and night"></button></div></header>');
  var tb = document.getElementById('themeBtn');
  function tbIcon() { tb.innerHTML = ART.line(theme === 'day' ? 'moon' : 'sun'); tb.title = theme === 'day' ? 'Night kiosk' : 'Day kiosk'; }
  tbIcon();
  tb.addEventListener('click', function () { theme = theme === 'day' ? 'night' : 'day'; set('gvm_theme', theme); paint(); tbIcon(); tb.blur(); });
  function subnav() {
    if (!group) return;
    document.write('<nav class="subnav" aria-label="' + group + '">' + GROUPS[group].map(function (x) { return '<a href="' + x[1] + '"' + (x[0] === page ? ' class="on" aria-current="page"' : '') + '>' + x[2] + '</a>'; }).join('') + '</nav>');
  }

  /* ---- Greek speech. Uses the device's own Greek voice; without one the buttons stay hidden. ---- */
  var voice = null, synth = window.speechSynthesis;
  function findVoice() {
    if (!synth) return;
    var vs = synth.getVoices().filter(function (v) { return /^el/i.test(v.lang); });
    voice = vs.filter(function (v) { return /enhanced|premium|natural|google/i.test(v.name); })[0] || vs[0] || null;
    root.classList.toggle('has-voice', !!voice);
  }
  findVoice(); if (synth && synth.addEventListener) synth.addEventListener('voiceschanged', findVoice);
  function speak(text, opt) {
    if (!voice) return; opt = opt || {};
    if (!opt.queue) synth.cancel();
    var u = new SpeechSynthesisUtterance(String(text).replace(/\([^)]*\)/g, '').replace(/\s*\/\s*/g, ', '));
    u.voice = voice; u.lang = voice.lang; u.rate = opt.rate || .88; if (opt.pitch) u.pitch = opt.pitch; if (opt.end) u.onend = opt.end;
    synth.speak(u);
  }
  function say(text, small) { return '<button type="button" class="say' + (small ? ' sm' : '') + '" data-say="' + esc(text) + '" aria-label="Listen">' + ART.line('say') + '</button>'; }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-say]'); if (!b) return;
    e.stopPropagation(); e.preventDefault(); speak(b.getAttribute('data-say')); b.blur();
  }, true);

  /* ---- sound: each right answer in a row climbs one step of the Hijaz scale ---- */
  var ac = null, run = 0, HIJAZ = [0, 1, 4, 5, 7, 8, 10, 12, 13, 16, 17, 19];
  function pluck(semi, at, vol) {
    var t = ac.currentTime + at, o = ac.createOscillator(), f = ac.createBiquadFilter(), g = ac.createGain();
    o.type = 'sawtooth'; o.frequency.value = 293.66 * Math.pow(2, semi / 12);
    f.type = 'lowpass'; f.frequency.setValueAtTime(3600, t); f.frequency.exponentialRampToValueAtTime(500, t + .3);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol || .1, t + .005); g.gain.exponentialRampToValueAtTime(.0001, t + .5);
    o.connect(f); f.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + .55);
  }
  function soundOn() { return get('gvm_sound', true); }
  function sound(kind) {
    if (kind === 'good') run++; else if (kind === 'bad') run = 0;
    if (!soundOn()) return;
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume();
      if (kind === 'good') { var s = HIJAZ[(run - 1) % HIJAZ.length]; pluck(s, 0); pluck(s, .075, .06); }
      else if (kind === 'bad') pluck(-12, 0, .08);
      else [0, 4, 5, 7, 12].forEach(function (x, i) { pluck(x, i * .11); });
    } catch (e) {}
  }

  /* ---- worry beads: done ones slide left along the string, the rest wait on the right ---- */
  function beads(el, total) {
    el.className = 'beads' + (total > 14 ? ' many' : ''); el.innerHTML = new Array(total + 1).join('<i class="todo"></i>');
    el.setAttribute('role', 'progressbar'); el.setAttribute('aria-valuemax', total);
    var kids = el.children, gap = 100 / (total + 2.5);
    function put(states) { // states: 'ok' | 'miss' per finished bead
      el.setAttribute('aria-valuenow', states.length);
      for (var i = 0; i < total; i++) { var d = i < states.length; kids[i].className = d ? states[i] : 'todo'; kids[i].style.left = (d ? i * gap : 100 - (total - 1 - i) * gap) + '%'; }
    }
    put([]); return put;
  }

  /* ---- stickers: one per finished session, new ones first ---- */
  function award() {
    var have = get('gvm_stickers', {}), fresh = ART.ITEMS.filter(function (x) { return !have[x[0]]; });
    var pick = fresh.length ? fresh[0] : ART.ITEMS[Math.floor(Math.random() * ART.ITEMS.length)];
    have[pick[0]] = (have[pick[0]] || 0) + 1; set('gvm_stickers', have);
    return { art: pick[0], name: pick[1], isNew: !!fresh.length, left: Math.max(0, fresh.length - 1) };
  }
  function prizeHtml(p) {
    return '<div class="prize">' + ART.svg(p.art, 150) + '</div><div class="prize-name" lang="el">' + p.name + '</div><p class="muted">' +
      (p.isNew ? 'New on your shelf.' + (p.left ? ' ' + p.left + ' left to collect.' : ' That is the full set!') : 'Another one for the shelf.') + '</p>';
  }

  return { get: get, set: set, esc: esc, shuffle: shuffle, subnav: subnav, speak: speak, say: say, hasVoice: function () { return !!voice; }, stopSpeech: function () { if (synth) synth.cancel(); },
    sound: sound, soundOn: soundOn, beads: beads, award: award, prizeHtml: prizeHtml };
})();
