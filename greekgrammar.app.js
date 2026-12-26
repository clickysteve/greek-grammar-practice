/* Greek Grammar — lessons + SRS engine (v2).
 * Reads GRAMMAR_LEVELS, GRAMMAR from greekgrammar.data.js.
 *
 * Practice and SRS are SEPARATE:
 *   - Practice = free drilling (5/10/20/custom/free). Tracks accuracy only; never moves the SRS schedule.
 *   - SRS reviews = the spaced system. Only review answers advance/demote a point's stage.
 *
 * localStorage 'gvm_grammar' (v2):
 *   { __version, __settings:{answerMode, sessionLength}, __lessons:{id:true},
 *     __open:{levelKey_collapsed:bool}, __srs:{id:{stage,due,seen,correct,incorrect,last}},
 *     __practice:{id:{seen,correct}} }
 */
(function () {
  'use strict';

  var LEVELS = window.GRAMMAR_LEVELS || [];
  var GRAMMAR = window.GRAMMAR || [];
  var byId = {};
  GRAMMAR.forEach(function (p) { byId[p.id] = p; });

  // The ONE shared scheduler (greeksuite.srs.js) — grammar, flashcards and
  // verbs all schedule through it, so "due" means the same thing everywhere.
  var SRS = window.GSSrs;
  var STAGE_HOURS = (SRS && SRS.STAGE_HOURS) || (window.GVSrsBridge && GVSrsBridge.STAGE_HOURS) || [4, 8, 24, 72, 168, 336, 720, 1440];
  var MASTER = (SRS && SRS.MASTER) || (window.GVSrsBridge && GVSrsBridge.MASTER) || STAGE_HOURS.length;
  var VERSION = 2;

  var KEY = 'gvm_grammar';
  var store = {};
  function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  try { store = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { store = {}; }
  if (store.__version !== VERSION) {
    // Version bump: back up the old store, then migrate — keep any progress
    // sections that still look valid instead of silently wiping everything.
    var backupKey = 'gvm_grammar_backup_' + (store.__version == null ? 'unversioned' : store.__version);
    try { localStorage.setItem(backupKey, JSON.stringify(store)); } catch (e) {}
    // Keep only the backup just written (plus any pre-import backup) — older
    // version backups otherwise accumulate in localStorage forever.
    try {
      for (var bi = localStorage.length - 1; bi >= 0; bi--) {
        var bk = localStorage.key(bi);
        if (bk && bk.indexOf('gvm_grammar_backup_') === 0 && bk !== backupKey && bk !== 'gvm_grammar_backup_preimport') localStorage.removeItem(bk);
      }
    } catch (e) {}
    var migrated = {};
    if (isObj(store.__srs)) {
      migrated.__srs = {};
      Object.keys(store.__srs).forEach(function (id) {
        var r = store.__srs[id];
        if (isObj(r) && typeof r.stage === 'number' && typeof r.due === 'number') migrated.__srs[id] = r;
      });
    }
    if (isObj(store.__practice)) {
      migrated.__practice = {};
      Object.keys(store.__practice).forEach(function (id) {
        var p = store.__practice[id];
        if (isObj(p) && typeof p.seen === 'number' && typeof p.correct === 'number') migrated.__practice[id] = p;
      });
    }
    if (isObj(store.__lessons)) migrated.__lessons = store.__lessons;
    if (isObj(store.__settings)) migrated.__settings = store.__settings;
    if (isObj(store.__open)) migrated.__open = store.__open;
    store = migrated;
  }
  store.__version = VERSION;
  if (!store.__settings) store.__settings = {};
  if (!store.__settings.answerMode) store.__settings.answerMode = 'choice';
  if (typeof store.__settings.sessionLength !== 'number') store.__settings.sessionLength = 5; // 0 = free
  if (!store.__lessons) store.__lessons = {};
  if (!store.__open) store.__open = {};
  if (!store.__srs) store.__srs = {};
  if (!store.__practice) store.__practice = {};
  function save() { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) {} }
  save(); // persist the (possibly reset/migrated) shape immediately

  /* ---------- state queries ---------- */
  function lessonRead(id) { return !!store.__lessons[id]; }
  function markLessonRead(id) { if (!store.__lessons[id]) { store.__lessons[id] = true; save(); } }
  function inSrs(id) { return !!store.__srs[id]; }
  function srsRec(id) { return store.__srs[id]; }
  function addToSrs(id) { if (!store.__srs[id]) { store.__srs[id] = { stage: 0, due: Date.now(), seen: 0, correct: 0, incorrect: 0, last: null }; save(); } }
  function removeFromSrs(id) { delete store.__srs[id]; save(); }
  function isMastered(id) { return inSrs(id) && store.__srs[id].stage >= MASTER; }
  function isDue(id) { var r = store.__srs[id]; return !!r && r.stage < MASTER && (r.due || 0) <= Date.now(); }
  function dueIds() { return GRAMMAR.filter(function (p) { return isDue(p.id); }).map(function (p) { return p.id; }); }
  function practiceAcc(id) { var p = store.__practice[id]; return p && p.seen ? Math.round(100 * p.correct / p.seen) : null; }

  function srsSchedule(id, correct) {
    var r = store.__srs[id]; if (!r) { addToSrs(id); r = store.__srs[id]; }
    r.seen += 1; r.last = Date.now();
    if (correct) r.correct += 1; else r.incorrect += 1;
    // All interval math lives in the shared scheduler (greeksuite.srs.js).
    var res = SRS.applyGrade(r.stage, !!correct);
    r.stage = res.stage;
    r.due = res.due;
    if (res.lapse) r.lapses = (r.lapses || 0) + 1; // leech signal
    save();
  }
  function recordPractice(id, right, total) {
    var p = store.__practice[id] || (store.__practice[id] = { seen: 0, correct: 0 });
    p.seen += total; p.correct += right;
  }

  function pointStatus(id) {
    if (isMastered(id)) return 'mastered';
    if (isDue(id)) return 'due';
    if (inSrs(id)) return 'learning';
    if (lessonRead(id)) return 'lesson';
    return 'new';
  }
  var STATUS_BADGE = { new: 'new', lesson: '✓ lesson read', due: 'due', mastered: '★ mastered' };

  /* ---------- helpers ---------- */
  function el(id) { return document.getElementById(id); }
  function escapeHtml(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function normGr(s) {
    return (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/ς/g, 'σ').replace(/[.,;!·]+$/g, '').replace(/\s+/g, ' ').trim();
  }
  function answerCorrect(item, given) {
    var g = normGr(given); if (!g) return false;
    return [item.answer].concat(item.accept || []).some(function (a) { return normGr(a) === g; });
  }
  function shuffle(a) { var c = a.slice(); for (var i = c.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = c[i]; c[i] = c[j]; c[j] = t; } return c; }
  function randItem(point) { return point.items[Math.floor(Math.random() * point.items.length)]; }
  function fmtDur(ms) { var h = ms / 3600000; if (h < 1) return Math.max(1, Math.round(h * 60)) + 'm'; if (h < 48) return Math.round(h) + 'h'; return Math.round(h / 24) + 'd'; }
  function whenLabel(id) {
    var r = store.__srs[id]; if (!r) return '';
    if (r.stage >= MASTER) return 'mastered';
    var ms = r.due - Date.now();
    if (ms <= 0) { return (-ms) < 3600000 ? 'due now' : 'overdue ' + fmtDur(-ms); }
    return 'in ' + fmtDur(ms);
  }

  /* ---------- top-level render ---------- */
  var root, state = { view: 'lessons', session: null };
  function render() { if (state.session) renderSession(); else renderShell(); }

  var LEN_MIN = 1, LEN_MAX = 30, prevLen = 5;
  function toolbarHtml() {
    var mode = store.__settings.answerMode;
    var len = store.__settings.sessionLength;
    var free = len === 0;
    var sliderVal = free ? prevLen : len;
    var hideEng = !!store.__settings.hideEnglish;
    var html = '<div class="g-modebar"><span class="g-modelabel">Answer:</span>' +
      '<button class="g-mode' + (mode === 'choice' ? ' active' : '') + '" data-mode="choice">Multiple choice</button>' +
      '<button class="g-mode' + (mode === 'type' ? ' active' : '') + '" data-mode="type">Type</button>' +
      '<span class="g-spacer-sm"></span>' +
      '<button class="g-eng' + (hideEng ? ' active' : '') + '" id="gEng">English: ' + (hideEng ? 'hidden' : 'shown') + '</button>';
    if (state.view === 'lessons') {
      html += '<span class="g-spacer-sm"></span><span class="g-modelabel">Practice length:</span>' +
        '<input type="range" id="gLenRange" class="g-lenrange" min="' + LEN_MIN + '" max="' + LEN_MAX + '" value="' + sliderVal + '"' + (free ? ' disabled' : '') + ' />' +
        '<span class="g-lenval" id="gLenVal">' + (free ? '∞' : sliderVal) + '</span>' +
        '<button class="g-free' + (free ? ' active' : '') + '" id="gFree">Free</button>';
    }
    html += '</div>';
    return html;
  }

  function footerHtml() {
    return '<div class="g-footer"><details class="g-footer-menu"><summary>Data and backup</summary>' +
      '<div class="g-footer-row">' +
        '<button id="gCloud">☁ Cloud backup</button>' +
        '<button id="gExport">Export file</button>' +
        '<button id="gImport">Import file</button>' +
        '<button id="gReset" class="g-danger">Reset all progress</button>' +
        '<input type="file" id="gImportFile" accept="application/json" style="display:none;" />' +
      '</div></details></div>';
  }

  function renderShell() {
    if (state.view === 'lesson') { renderLessonView(); return; }
    var tabs = '<div class="g-tabs">' +
      '<button class="g-tab' + (state.view === 'lessons' ? ' active' : '') + '" data-view="lessons">Lessons</button>' +
      '<button class="g-tab' + (state.view === 'reviews' ? ' active' : '') + '" data-view="reviews">Reviews ' +
        (dueIds().length ? '<span class="g-tab-due">' + dueIds().length + '</span>' : '') + '</button>' +
      '</div>';
    var setup = '<details class="g-setup" id="gSetup"' + (state.setupOpen ? ' open' : '') + '><summary>Question settings</summary>' + toolbarHtml() + '</details>';
    root.innerHTML = '<h1>Grammar</h1>' + tabs + (state.view === 'lessons' ? lessonsHtml() : reviewsHtml()) + setup + footerHtml();
    el('gSetup').addEventListener('toggle', function () { state.setupOpen = this.open; });
    wireToolbar(); wireFooter();
    root.querySelectorAll('.g-tab').forEach(function (b) {
      b.addEventListener('click', function () { state.view = b.getAttribute('data-view'); render(); });
    });
    if (state.view === 'lessons') wireLessons(); else wireReviews();
  }

  function wireToolbar() {
    root.querySelectorAll('.g-mode').forEach(function (b) { b.addEventListener('click', function () { store.__settings.answerMode = b.getAttribute('data-mode'); save(); render(); }); });
    var rng = el('gLenRange');
    if (rng) rng.addEventListener('input', function () {
      var n = parseInt(rng.value, 10); prevLen = n; store.__settings.sessionLength = n; save();
      var lv = el('gLenVal'); if (lv) lv.textContent = String(n);
    });
    var en = el('gEng');
    if (en) en.addEventListener('click', function () { store.__settings.hideEnglish = !store.__settings.hideEnglish; save(); render(); });
    var fr = el('gFree');
    if (fr) fr.addEventListener('click', function () {
      if (store.__settings.sessionLength === 0) { store.__settings.sessionLength = prevLen; }
      else { prevLen = store.__settings.sessionLength || prevLen; store.__settings.sessionLength = 0; }
      save(); render();
    });
  }
  function wireFooter() {
    el('gExport').addEventListener('click', exportProgress);
    el('gImport').addEventListener('click', function () { el('gImportFile').click(); });
    el('gImportFile').addEventListener('change', function () { if (this.files && this.files[0]) importProgress(this.files[0]); this.value = ''; });
    var cb = el('gCloud'); if (cb && window.GVBackup) cb.addEventListener('click', function () { GVBackup.openModal(); });
    el('gReset').addEventListener('click', function () {
      if (confirm('Reset ALL grammar progress (lessons read, SRS, practice stats)? This cannot be undone.')) {
        store = { __version: VERSION, __settings: store.__settings, __lessons: {}, __open: {}, __srs: {}, __practice: {} };
        save(); render();
      }
    });
  }

  /* ---------- Lessons view ---------- */
  function readPoints() { return GRAMMAR.filter(function (p) { return lessonRead(p.id); }); }
  // What to do next: the first unread lesson at (or after) the level you are on.
  function nextLesson() {
    var last = -1, all = []; // the data file is not in level order
    LEVELS.forEach(function (lv) { all = all.concat(GRAMMAR.filter(function (p) { return p.level === lv.key; })); });
    all.forEach(function (p, i) { if (lessonRead(p.id)) last = i; });
    var order = all.slice(last + 1).concat(all.slice(0, last + 1));
    return order.filter(function (p) { return !lessonRead(p.id); })[0] || null;
  }
  function lessonsHtml() {
    var html = '', nx = nextLesson(), rp = readPoints();
    if (nx) html += '<div class="g-next"><div><span>' + (rp.length ? 'Up next' : 'Start here') + ' (' + nx.level + ')</span><h2>' + escapeHtml(nx.title.replace(/ — /g, ', ')) + '</h2><p>' + escapeHtml(nx.short.replace(/ — /g, ', ')) + '</p></div><button id="gNextLesson">Open the lesson</button></div>';
    var cur = store.__settings.level || (nx && nx.level) || LEVELS[0].key;
    html += '<div class="g-levels">' + LEVELS.map(function (lv) {
      var pts = GRAMMAR.filter(function (p) { return p.level === lv.key; }), lr = pts.filter(function (p) { return lessonRead(p.id); }).length;
      return '<button class="g-lv' + (lv.key === cur ? ' active' : '') + '" data-lv="' + lv.key + '">' + lv.key + '<small>' + lr + ' of ' + pts.length + '</small></button>';
    }).join('') + '</div>';
    var lv = LEVELS.filter(function (l) { return l.key === cur; })[0] || LEVELS[0];
    var pts = GRAMMAR.filter(function (p) { return p.level === lv.key; }), ps = 0, pc = 0;
    pts.forEach(function (p) { var pr = store.__practice[p.id]; if (pr) { ps += pr.seen; pc += pr.correct; } });
    html += '<div class="g-level-head"><h2>' + escapeHtml(lv.label.replace(' — ', ', ')) + '</h2>' + (ps ? '<span class="g-level-prog">' + Math.round(100 * pc / ps) + '% right so far</span>' : '') +
      '<button class="g-practice" data-level="' + lv.key + '">Practise this level</button>' +
      (rp.length > 1 ? '<button id="gMegamix">Mix my ' + rp.length + ' lessons</button>' : '') + '</div><div class="g-points">';
    pts.forEach(function (p) {
      var st = pointStatus(p.id), acc = practiceAcc(p.id);
      var badge = st === 'learning' ? 'review ' + whenLabel(p.id) : { lesson: 'read', due: 'review now', mastered: 'mastered' }[st];
      html += '<div class="g-point st-' + st + '" data-point="' + p.id + '" tabindex="0" role="link">' +
        '<div class="g-point-main"><div class="g-point-title">' + escapeHtml(p.title.replace(/ — /g, ', ')) + '</div><div class="g-point-short">' + escapeHtml(p.short.replace(/ — /g, ', ')) + '</div></div>' +
        (lessonRead(p.id) ? '<div class="g-badges">' + (badge ? '<span class="g-badge st-' + st + '">' + badge + '</span>' : '') + (acc != null ? '<span class="g-acc ' + (acc >= 80 ? 'good' : acc >= 60 ? 'warn' : 'bad') + '">' + acc + '%</span>' : '') + '</div><button class="g-point-go" data-practice="' + p.id + '">Practise</button>' : '') + '</div>';
    });
    return html + '</div>';
  }
  function wireLessons() {
    var mm = el('gMegamix');
    if (mm) mm.addEventListener('click', function () {
      var qs = [];
      readPoints().forEach(function (p) { p.items.forEach(function (it) { qs.push({ pointId: p.id, item: it }); }); });
      startPractice(qs);
    });
    if (el('gNextLesson')) el('gNextLesson').addEventListener('click', function () { openPoint(nextLesson()); });
    root.querySelectorAll('[data-lv]').forEach(function (b) { b.addEventListener('click', function () { store.__settings.level = b.getAttribute('data-lv'); save(); render(); }); });
    root.querySelectorAll('.g-practice').forEach(function (b) {
      b.addEventListener('click', function (e) { e.stopPropagation(); startPractice(levelQuestions(b.getAttribute('data-level'))); });
    });
    root.querySelectorAll('.g-point-go').forEach(function (b) {
      b.addEventListener('click', function (e) { e.stopPropagation(); startPractice(pointQuestions(byId[b.getAttribute('data-practice')])); });
    });
    root.querySelectorAll('.g-point').forEach(function (d) {
      d.addEventListener('click', function () { openPoint(byId[d.getAttribute('data-point')]); });
      d.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target === d) openPoint(byId[d.getAttribute('data-point')]); });
    });
  }

  /* ---------- Reviews (SRS) view ---------- */
  function reviewsHtml() {
    var ids = GRAMMAR.filter(function (p) { return inSrs(p.id); }).map(function (p) { return p.id; });
    if (!ids.length) {
      return '<div class="g-empty"><div class="g-empty-icon">🗓️</div>' +
        '<p>No grammar points in your reviews yet.</p>' +
        '<p class="g-empty-sub">Open a lesson under <strong>Lessons</strong> and tap <strong>Add to reviews</strong> to start spaced repetition for the points you want to keep.</p></div>';
    }
    var now = Date.now();
    var overdue = 0, dueNow = 0, soon = 0, mastered = 0;
    ids.forEach(function (id) {
      var r = store.__srs[id];
      if (r.stage >= MASTER) mastered++;
      else if (r.due <= now) { if (now - r.due >= 3600000) overdue++; else dueNow++; }
      else soon++;
    });
    var dueCount = dueIds().length;
    var html = '<div class="g-hero"><div class="g-hero-num">' + dueCount + '</div>' +
      '<div class="g-hero-label">due for review</div>' +
      '<button class="btn-primary"' + (dueCount ? '' : ' disabled') + ' id="startReview">Start review session</button></div>' +
      '<div class="g-srsstats">' +
        '<div class="g-srsstat"><span class="n" style="color:var(--bad)">' + overdue + '</span>overdue</div>' +
        '<div class="g-srsstat"><span class="n" style="color:var(--warn)">' + dueNow + '</span>due now</div>' +
        '<div class="g-srsstat"><span class="n">' + soon + '</span>upcoming</div>' +
        '<div class="g-srsstat"><span class="n" style="color:var(--good)">' + mastered + '</span>mastered</div>' +
      '</div>';
    // Sort: not-mastered by due ascending (most overdue first), mastered last.
    ids.sort(function (a, b) {
      var ra = store.__srs[a], rb = store.__srs[b];
      var ma = ra.stage >= MASTER ? 1 : 0, mb = rb.stage >= MASTER ? 1 : 0;
      if (ma !== mb) return ma - mb;
      return ra.due - rb.due;
    });
    html += '<div class="g-srslist">';
    ids.forEach(function (id) {
      var p = byId[id], r = store.__srs[id];
      var od = r.stage < MASTER && r.due <= now;
      var cls = r.stage >= MASTER ? 'mastered' : (od && now - r.due >= 3600000 ? 'overdue' : (r.due <= now ? 'due' : 'soon'));
      html += '<div class="g-srsrow ' + cls + '" data-point="' + id + '">' +
        '<div class="g-srsrow-main"><div class="g-srsrow-title">' + escapeHtml(p.title) + '</div>' +
        '<div class="g-srsrow-sub">' + escapeHtml(p.level) + ' · step ' + r.stage + ' of ' + MASTER + '</div></div>' +
        '<span class="g-srsrow-when">' + whenLabel(id) + '</span>' +
        '<button class="g-srsrow-x" data-remove="' + id + '" title="remove from reviews">✕</button></div>';
    });
    html += '</div>';
    return html;
  }
  function wireReviews() {
    var sr = el('startReview'); if (sr) sr.addEventListener('click', startReview);
    root.querySelectorAll('.g-srsrow').forEach(function (rowEl) {
      rowEl.addEventListener('click', function (e) {
        if (e.target.closest('[data-remove]')) return;
        openPoint(byId[rowEl.getAttribute('data-point')]);
      });
    });
    root.querySelectorAll('[data-remove]').forEach(function (b) {
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        removeFromSrs(b.getAttribute('data-remove')); render();
      });
    });
  }

  /* ---------- lesson content (shared by full view + in-session reference) ---------- */
  function lessonHeaderHtml(p) {
    return '<div class="g-md-kicker">' + escapeHtml(p.level) + ' lesson' + '</div>' +
      '<h1 class="g-lesson-title">' + escapeHtml(p.title.replace(/ — /g, ', ')) + '</h1>' +
      '<p class="g-lesson-intro">' + escapeHtml(p.short.replace(/ — /g, ', ')) + '</p>';
  }
  function lessonDetailHtml(p) {
    var ex = (p.examples || []).map(function (e) {
      return '<div class="g-ex"><span class="g-ex-gr">' + escapeHtml(e.gr) + '</span><span class="g-ex-en">' + escapeHtml(e.en) + '</span>' + (window.UI ? UI.say(e.gr, true) : '') + '</div>';
    }).join('');
    return '<div class="g-md-body">' + p.explanation + '</div>' +
      (ex ? '<div class="g-md-ex"><div class="g-md-exh">Examples</div>' + ex + '</div>' : '') +
      (p.more ? '<div class="g-md-more"><div class="g-md-exh">Notes and common mistakes</div>' + p.more + '</div>' : '');
  }
  function lessonBodyHtml(p) { return lessonHeaderHtml(p) + lessonDetailHtml(p); } // for the in-session "Why?" popup

  // Open a point: go to the full lesson page (remembering where we came from).
  function openPoint(p) {
    if (state.view !== 'lesson') state.lessonBack = state.view;
    state.lessonPoint = p; state.view = 'lesson'; markLessonRead(p.id); render();
  }

  function renderLessonView() {
    var p = state.lessonPoint;
    var srs = inSrs(p.id);
    var lenTxt = store.__settings.sessionLength === 0 ? 'free run' : store.__settings.sessionLength + ' questions';
    root.innerHTML =
      '<button class="g-back" id="gBack">All lessons</button>' +
      '<div class="g-lesson">' + lessonHeaderHtml(p) +
      '<div class="g-lesson-cta">' +
        '<div class="g-cta-box"><div class="g-cta-h">Practice</div>' +
          '<p class="g-cta-p">Drill sentences for this point (' + lenTxt + '). Doesn’t affect your review schedule.</p>' +
          '<button class="btn-primary" id="gPractice">Start practice</button></div>' +
        '<div class="g-cta-box"><div class="g-cta-h">Spaced review</div>' +
          (srs
            ? '<p class="g-cta-p">Coming back for review ' + whenLabel(p.id) + '.</p><button id="gAddReviews" disabled>In your reviews</button>'
            : '<p class="g-cta-p">Have it come back at growing intervals, so it stays with you.</p><button id="gAddReviews">Add to reviews</button>') +
        '</div>' +
      '</div>' +
      '<div class="g-md-divider"></div>' +
      lessonDetailHtml(p) + '</div>';
    if (window.scrollTo) window.scrollTo(0, 0); // open lessons at the top, not mid-page
    el('gBack').addEventListener('click', function () { state.view = state.lessonBack || 'lessons'; state.lessonPoint = null; if (location.hash) history.replaceState(null, '', location.pathname); render(); });
    el('gPractice').addEventListener('click', function () { startPractice(pointQuestions(p)); });
    var add = el('gAddReviews');
    if (add && !srs) add.addEventListener('click', function () { addToSrs(p.id); render(); });
  }

  /* ---------- verb conjugation dropdown (reuses the Verb Memoriser data) ---------- */
  function verbTableHtml(lemma) {
    if (!window.GVShared || !lemma) return '';
    var v = GVShared.findVerbAppEntry(lemma);
    if (!v) return '';
    var persons = ['εγώ', 'εσύ', 'αυτός/ή', 'εμείς', 'εσείς', 'αυτοί'];
    var ov = (window.CONJUGATIONS || {})[v.english] || {};
    var tenses = [
      { key: 'present', label: 'Present', arr: ov.present || GVShared.verbPresentTable(v.present), one: v.present },
      { key: 'past', label: 'Simple past', arr: ov.past, one: v.past },
      { key: 'future', label: 'Future', arr: ov.future, one: v.future },
      { key: 'pastCont', label: 'Past continuous', arr: ov.pastCont, one: v.pastCont },
      { key: 'futureCont', label: 'Future continuous', arr: ov.futureCont, one: v.futureCont }
    ];
    var cards = tenses.map(function (t) {
      var body;
      if (t.arr && t.arr.length === 6) {
        body = persons.map(function (pn, i) {
          return '<div class="vm-row"><span class="vm-per">' + pn + '</span><span class="vm-form">' + escapeHtml(t.arr[i] || '') + '</span></div>';
        }).join('');
      } else if (t.one) {
        body = '<div class="vm-row"><span class="vm-per">εγώ</span><span class="vm-form">' + escapeHtml(t.one) + '</span></div>';
      } else { return ''; }
      return '<div class="vm-card ' + t.key + '"><div class="vm-k">' + t.label + '</div>' + body + '</div>';
    }).join('');
    return '<details class="g-verbdrop"><summary>Conjugation of <strong>' + escapeHtml(v.present) + '</strong> (' + escapeHtml(v.english) + ')</summary>' +
      '<div class="vm-grid">' + cards + '</div>' +
      '<a class="g-vlink" href="verbs.html">Drill this verb</a></details>';
  }

  // Compact reference popup (used by "Why?" during a session).
  function openLessonModal(p) {
    el('grammarModal').innerHTML =
      '<div class="modal-backdrop"></div><div class="modal-panel"><button class="modal-close">×</button>' +
      lessonBodyHtml(p) + '</div>';
    el('grammarModal').style.display = 'block';
    el('grammarModal').querySelector('.modal-backdrop').addEventListener('click', closeModal);
    el('grammarModal').querySelector('.modal-close').addEventListener('click', closeModal);
  }
  function closeModal() { var m = el('grammarModal'); m.style.display = 'none'; m.innerHTML = ''; }

  /* ---------- sessions ---------- */
  function pointQuestions(point) { return point.items.map(function (it) { return { pointId: point.id, item: it }; }); }
  function levelQuestions(levelKey) {
    var qs = [];
    GRAMMAR.filter(function (p) { return p.level === levelKey; }).forEach(function (p) { p.items.forEach(function (it) { qs.push({ pointId: p.id, item: it }); }); });
    return qs;
  }
  // A review tests every due point across ALL its sentences (not just one), so a
  // session is substantial. SRS still advances once per point (on aggregate accuracy).
  function reviewQuestions() {
    var qs = [];
    dueIds().forEach(function (id) { byId[id].items.forEach(function (it) { qs.push({ pointId: id, item: it }); }); });
    return qs;
  }
  function expandTo(base, n) {
    var out = [], pool = shuffle(base), i = 0;
    while (out.length < n) { if (i >= pool.length) { pool = shuffle(base); i = 0; } out.push({ pointId: pool[i].pointId, item: pool[i].item }); i++; }
    return out;
  }
  function startPractice(base) {
    if (!base.length) return;
    var n = store.__settings.sessionLength, free = n === 0;
    state.session = { kind: 'practice', free: free, pool: base.slice(), queue: free ? shuffle(base) : expandTo(base, n),
      target: free ? 0 : n, done: 0, correctCount: 0, results: {}, current: null, answered: false };
    nextQuestion();
  }
  function startReview() {
    var qs = reviewQuestions(); if (!qs.length) return;
    // How many items each due point contributes — a point only advances once ALL are done.
    var expected = {};
    qs.forEach(function (q) { expected[q.pointId] = (expected[q.pointId] || 0) + 1; });
    state.session = { kind: 'review', free: false, pool: null, queue: shuffle(qs), expected: expected, target: qs.length,
      done: 0, correctCount: 0, results: {}, current: null, answered: false };
    nextQuestion();
  }
  function nextQuestion() {
    var s = state.session;
    if (!s.queue.length) { if (s.free) { s.queue = shuffle(s.pool); } else { finishSession(); return; } }
    var q = s.queue.shift();
    s.current = { pointId: q.pointId, point: byId[q.pointId], item: q.item, counted: q.counted || false, choices: null };
    if (store.__settings.answerMode === 'choice') s.current.choices = shuffle(s.current.item.choices || []);
    s.answered = false;
    render();
  }
  function answer(given, forceWrong) {
    var s = state.session, cur = s.current;
    var correct = !forceWrong && answerCorrect(cur.item, given);
    try { if (window.GSStats && GSStats.touchStreak) GSStats.touchStreak(); } catch (e) {} // graded item = suite streak activity
    s.answered = true; s.lastCorrect = correct; s.done += 1;
    if (window.UI) { UI.sound(correct ? 'good' : 'bad'); UI.speak(cur.item.text.replace(/\s*\([^)]+\)\s*$/, '').replace('{b}', cur.item.answer)); }
    if (correct) s.correctCount += 1;
    if (!cur.counted) {
      cur.counted = true;
      var r = s.results[cur.pointId] || (s.results[cur.pointId] = { right: 0, total: 0 });
      r.total += 1; if (correct) r.right += 1;
    }
    if (!correct) s.queue.push({ pointId: cur.pointId, item: cur.item, counted: true });
    render();
  }
  function finishSession() {
    var s = state.session;
    var qTotal = 0, qRight = 0, skipped = 0;
    Object.keys(s.results).forEach(function (pid) {
      var r = s.results[pid]; qTotal += r.total; qRight += r.right;
      if (s.kind === 'review') {
        // Only advance/reschedule a point once ALL its items were answered this session.
        // Partially-done points are left untouched so they stay due (partial complete).
        var need = (s.expected && s.expected[pid]) || r.total;
        if (r.total >= need) srsSchedule(pid, r.total > 0 && r.right / r.total >= 0.6);
        else skipped += 1;
      } else {
        recordPractice(pid, r.right, r.total);
      }
    });
    save();
    var kind = s.kind;
    // Early quit on a review that left points unfinished (still in the queue or never reached).
    var partial = kind === 'review' && (skipped > 0 || s.queue.length > 0);
    state.session = null;
    state.lessonPoint = null;
    state.view = (kind === 'review') ? 'reviews' : 'lessons'; // return to the list, not the single lesson
    root.innerHTML = '<div class="g-done">' + (window.ART ? ART.svg('crossword', 120) : '') + '' +
      '<div class="g-done-title">' + (kind === 'review' ? (partial ? 'Review saved' : 'Review complete') : 'Practice complete') + '</div>' +
      '<div class="g-done-sub">' + qRight + ' / ' + qTotal + ' correct first try' +
        (partial ? ' · unfinished points stay due for review' : '') + '</div>' +
      '<button class="btn-primary" id="gBackDash">Back to grammar</button>' +
      '<div class="g-done-hint">press Enter</div></div>';
    el('gBackDash').addEventListener('click', render);
  }

  function renderSession() {
    var s = state.session, cur = s.current, item = cur.item, mode = store.__settings.answerMode;
    // Pull any trailing "(cue)" out of the sentence so it isn't styled like the sentence itself.
    var raw = item.text, cue = '';
    var pm = raw.match(/\s*\(([^)]+)\)\s*$/);
    if (pm) { cue = pm[1]; raw = raw.slice(0, pm.index); }
    var parts = raw.split('{b}');
    var pre = escapeHtml(parts[0] || ''), post = escapeHtml(parts[1] || '');
    var pre0 = parts[0] || '', post0 = parts[1] || '';
    var verbLemma = cue ? (cue.match(/[α-ωάέήίόύώϊϋΐΰ]{2,}/i) || [''])[0] : '';
    var cueHtml = cue ? '<div class="g-cue">' + escapeHtml(cue) + '</div>' : '';
    var verbHtml = verbLemma ? verbTableHtml(verbLemma) : '';
    var blankHtml;
    if (!s.answered) {
      blankHtml = mode === 'type'
        ? '<input type="text" id="gAnswerInput" class="g-blank-input" autocomplete="off" autocapitalize="off" spellcheck="false" />'
        : '<span class="g-blank">_____</span>';
    } else {
      blankHtml = '<span class="g-blank-filled ' + (s.lastCorrect ? 'ok' : 'bad') + '">' + escapeHtml(item.answer) + '</span>';
    }
    var answered = 0; Object.keys(s.results).forEach(function (k) { answered += s.results[k].total; });
    var progress = s.free ? ('Q' + (answered + 1) + ' · free run') : (Math.min(answered + 1, s.target) + ' / ' + s.target);

    var html = '<div class="g-session">' +
      '<div class="g-sess-top"><button id="gQuit" class="g-quit">Stop and save</button>' +
      '<span class="g-kindtag">' + (s.kind === 'review' ? 'review' : 'practice') + '</span>' +
      '<span class="g-progress">' + progress + '</span></div>' +
      '<div class="g-prompt-point">' + escapeHtml(cur.point.title) + '</div>' +
      '<div class="g-sentence">' + pre + blankHtml + post + '</div>' +
      cueHtml +
      (store.__settings.hideEnglish ? '' : '<div class="g-en">' + escapeHtml(item.en) + '</div>') +
      (item.hint ? '<div class="g-hint">' + escapeHtml(item.hint) + '</div>' : '') +
      verbHtml;
    if (!s.answered) {
      if (mode === 'choice') {
        html += '<div class="g-choices">' + cur.choices.map(function (c, i) {
          return '<button class="g-choice" data-c="' + escapeHtml(c) + '"><span class="g-choice-n">' + (i + 1) + '</span>' + escapeHtml(c) + '</button>';
        }).join('') + '</div>';
      } else {
        html += '<div class="g-type-actions"><button class="btn-primary" id="gSubmit">Check</button><button class="g-dontknow" id="gDontKnow">Don’t know</button></div>';
      }
    } else {
      html += '<div class="g-feedback ' + (s.lastCorrect ? 'ok' : 'bad') + '">' +
        (window.UI ? UI.say(pre0 + item.answer + post0) + ' ' : '') + (s.lastCorrect ? '<span lang="el">Σωστά!</span>' : 'Answer: ' + escapeHtml(item.answer) + ((item.accept && item.accept.length) ? ' (also: ' + item.accept.map(escapeHtml).join(', ') + ')' : '')) + '</div>' +
        '<div class="g-after"><button class="g-explain" id="gExplain">Why?</button><button class="btn-primary" id="gNext">Next</button></div>';
    }
    html += '</div>';
    root.innerHTML = html;

    el('gQuit').addEventListener('click', finishSession);
    if (!s.answered) {
      if (mode === 'choice') root.querySelectorAll('.g-choice').forEach(function (b) { b.addEventListener('click', function () { answer(b.getAttribute('data-c')); }); });
      else { var inp = el('gAnswerInput'); if (inp) inp.focus(); el('gSubmit').addEventListener('click', function () { answer(el('gAnswerInput').value); }); el('gDontKnow').addEventListener('click', function () { answer('', true); }); }
    } else {
      el('gExplain').addEventListener('click', function () { openLessonModal(cur.point); });
      el('gNext').addEventListener('click', nextQuestion);
    }
  }

  /* ---------- export / import ---------- */
  function exportProgress() {
    var blob = new Blob([JSON.stringify(store, null, 2)], { type: 'application/json' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'greek-grammar-progress.json';
    document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(a.href);
  }
  function importProgress(file) {
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var d = JSON.parse(reader.result);
        if (!isObj(d)) throw 0;
        var sections = ['__srs', '__practice', '__lessons'].filter(function (k) { return isObj(d[k]); });
        if (!sections.length) throw 0; // not a grammar progress file
        try { localStorage.setItem('gvm_grammar_backup_preimport', JSON.stringify(store)); } catch (e2) {}
        sections.forEach(function (k) {
          if (!isObj(store[k])) store[k] = {};
          Object.keys(d[k]).forEach(function (id) { store[k][id] = d[k][id]; });
        });
        if (isObj(d.__settings)) Object.keys(d.__settings).forEach(function (k) { store.__settings[k] = d.__settings[k]; });
        store.__version = VERSION; save(); render(); alert('Grammar progress imported.');
      }
      catch (e) { alert('Could not read that file.'); }
    };
    reader.readAsText(file);
  }

  /* ---------- keyboard ---------- */
  document.addEventListener('keydown', function (e) {
    if (el('grammarModal') && el('grammarModal').style.display === 'block') { if (e.key === 'Escape') closeModal(); return; }
    var s = state.session;
    if (!s) {
      // On the "Practice/Review complete" screen, Enter (or Space) goes back to grammar.
      if (el('gBackDash') && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); el('gBackDash').click(); }
      return;
    }
    if (!s.answered) {
      if (store.__settings.answerMode === 'choice' && /^[1-4]$/.test(e.key)) { var idx = parseInt(e.key, 10) - 1; if (s.current.choices[idx]) answer(s.current.choices[idx]); }
      else if (store.__settings.answerMode === 'type' && e.key === 'Enter') { var inp = el('gAnswerInput'); if (inp) answer(inp.value); }
    } else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); nextQuestion(); }
  });

  /* ---------- init ---------- */
  root = el('grammarRoot');
  function fromHash() { var p = byId[location.hash.slice(1)]; if (p && !state.session) openPoint(p); else if (!root.innerHTML) render(); }
  window.addEventListener('hashchange', fromHash);
  fromHash();
  if (window.GVBackup) GVBackup.init();
})();
