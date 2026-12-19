/* TRAVEL P.E. — Korean / English switch (one file for every page).

   Load in <head> after the page's dictionaries:
     <script src="assets/i18n/en-common.js"></script>   (portal bar, footer, shared words)
     <script src="assets/i18n/en-<page>.js"></script>    (this page / tool)
     <script src="assets/i18n.js"></script>

   Language: ?lang=ko|en (also remembered) > the visitor's choice (localStorage 'tpe-lang', set by the KO|EN
   button) > the browser: Korean if a browser language is Korean or the time zone is Asia/Seoul, else English.
   GitHub Pages has no server, so the visitor's country is never looked up (no IP service, nothing sent anywhere).

   Two kinds of page:
   - Pages with dictionaries (portal, travel hubs, tools): the Korean HTML stays as it is. In English mode every
     text node / title / placeholder / aria-label / alt whose text is in the dictionary is swapped:
       TPE_EN.text  = { "exact Korean text": "English" }        (whitespace-normalized whole text)
       TPE_EN.parts = [["Korean piece", "English"], …]           (substring swaps for JS-built strings: units, terms)
     Text that is not in the dictionary stays Korean (only main titles and contents are translated).
     A MutationObserver translates text the page's own scripts write later (results, A4 sheets).
     Switching: tool pages (body.sj-tool-page) switch in place and keep their inputs; other pages reload.
   - Blog pages (<link rel="alternate" hreflang="en|ko">): each language is its own file (index.html /
     index.en.html). The page follows the language and the KO|EN button goes to the other file.

   window.TPE_I18N = { lang, en, t(s), pick(obj, field), add(dict), set(lang) }
     pick(story, 'name') → name_en in English (else name_ko); pick(story, 'title') → title_en (else title). */
(function () {
  'use strict';
  if (window.TPE_I18N) return;
  var KEY = 'tpe-lang', root = document.documentElement;
  var HANGUL = /[\u3131-\u318e\uac00-\ud7a3]/;
  function stored() { try { var v = localStorage.getItem(KEY); return v === 'ko' || v === 'en' ? v : null; } catch (e) { return null; } }
  function store(v) { try { localStorage.setItem(KEY, v); } catch (e) { /* private mode: this page only */ } }
  function detect() {
    var ls = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || ''];
    for (var i = 0; i < ls.length; i++) if (/^ko\b/i.test(ls[i] || '')) return 'ko';
    try { if (Intl.DateTimeFormat().resolvedOptions().timeZone === 'Asia/Seoul') return 'ko'; } catch (e) { /* old browser */ }
    return 'en';
  }
  var q = /[?&]lang=(ko|en)\b/.exec(location.search);
  if (q) store(q[1]);
  var lang = (q && q[1]) || stored() || detect();

  // ---------- blog pages: one file per language ----------
  function alt(l) {
    var a = document.querySelector('link[rel="alternate"][hreflang="' + l + '"]');
    return a && a.getAttribute('href');
  }
  var pageLang = (root.getAttribute('lang') || 'ko').slice(0, 2);
  var isBlog = !!(alt('en') || (pageLang === 'en' && alt('ko')));
  if (isBlog && lang !== pageLang && alt(lang)) {
    location.replace(alt(lang) + location.hash);
    return;
  }

  // ---------- dictionary ----------
  var D = window.TPE_EN || (window.TPE_EN = {});
  var text = {}, parts = [];
  function norm(s) { return String(s).replace(/\s+/g, ' ').trim(); }
  function add(d) {
    if (!d) return;
    var t = d.text || {};
    Object.keys(t).forEach(function (k) { if (t[k]) text[norm(k)] = t[k]; });
    // pieces of one character (e.g. 분, 건) would also change Korean words in the user's own data: ignored
    (d.parts || []).forEach(function (p) { if (p && p[0] && p[0].length > 1 && p[1] != null) parts.push([p[0], p[1]]); });
    parts.sort(function (a, b) { return b[0].length - a[0].length; });   // longest piece first
  }
  add(D);
  (D.more || []).forEach(add);
  var hasDict = Object.keys(text).length > 0 || parts.length > 0;

  // ---------- Chart.js (tools): labels drawn on <canvas> are not DOM text ----------
  // dataset labels, axis / chart titles, category labels, annotation labels: swapped before each update,
  // the Korean kept per object so switching back restores it (a label the page changes later is kept as the new one).
  var chartRec = new WeakMap();
  function swapProp(obj, key) {
    if (!obj || typeof obj[key] !== 'string') return;
    var rec = chartRec.get(obj) || {}, cur = obj[key], r = rec[key];
    var ko = r && (cur === r.en || cur === r.ko) ? r.ko : cur;
    rec[key] = { ko: ko, en: t(ko) }; chartRec.set(obj, rec);
    obj[key] = lang === 'en' ? rec[key].en : ko;
  }
  function swapChart(c) {
    if (!hasDict) return;
    var cfg = c.config || {}, data = cfg.data || c.data || {}, o = cfg.options || {};
    (data.datasets || []).forEach(function (d) { swapProp(d, 'label'); });
    if (Array.isArray(data.labels)) for (var i = 0; i < data.labels.length; i++) swapProp(data.labels, i);
    var pl = o.plugins || {};
    if (pl.title) swapProp(pl.title, 'text');
    Object.keys(o.scales || {}).forEach(function (k) { var sc = o.scales[k]; if (sc && sc.title) swapProp(sc.title, 'text'); });
    var an = pl.annotation && pl.annotation.annotations;
    if (an) Object.keys(an).forEach(function (k) { var a = an[k]; if (a && a.label) swapProp(a.label, 'content'); });
  }
  function hookCharts() {
    var C = window.Chart;
    if (!C || !C.register || C.__tpeI18n) return;
    C.__tpeI18n = true;
    C.register({ id: 'tpe-i18n', beforeUpdate: function (c) { try { swapChart(c); } catch (e) { /* never break a chart */ } } });
  }
  function redrawCharts() {
    var C = window.Chart;
    if (!C || !C.instances) return;
    Object.keys(C.instances).forEach(function (k) { try { C.instances[k].update('none'); } catch (e) { /* ignore */ } });
  }
  hookCharts();
  // always: the visitor-visible admin button (assets/admin.js), also on English blog pages
  add({ text: { '관리자': 'Admin', '사이트 관리자 로그인': 'Site admin login', '관리자 모드 ·': 'Admin mode ·', '로그아웃': 'Log out' } });
  function t(s) {
    if (lang !== 'en' || s == null) return s;
    s = String(s);
    if (!HANGUL.test(s)) return s;
    var n = norm(s);
    if (Object.prototype.hasOwnProperty.call(text, n)) {
      var lead = /^\s*/.exec(s)[0], tail = /\s*$/.exec(s)[0];
      return lead + text[n] + tail;
    }
    var out = s;
    for (var i = 0; i < parts.length && HANGUL.test(out); i++) {
      if (out.indexOf(parts[i][0]) >= 0) out = out.split(parts[i][0]).join(parts[i][1]);
    }
    return out;
  }
  function pick(o, field) {
    if (!o) return '';
    if (field === 'name') return lang === 'en' ? (o.name_en || o.name_ko || '') : (o.name_ko || '');
    return lang === 'en' ? (o[field + '_en'] || o[field] || '') : (o[field] || '');
  }

  // ---------- DOM swap (dictionary pages) ----------
  var ATTRS = ['title', 'placeholder', 'aria-label', 'alt', 'label'];   // label = <optgroup label>
  var SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, NOSCRIPT: 1, CODE: 1, PRE: 1 };
  var done = new Map();   // node → { ko, en } (text) or { attr: {ko, en} } (element)
  var applying = false;
  function skipped(el) {
    for (; el && el !== document; el = el.parentNode) {
      if (el.nodeType === 1 && (SKIP[el.nodeName] || el.isContentEditable || el.hasAttribute('data-i18n-skip'))) return true;
    }
    return false;
  }
  function swapText(n) {
    var v = n.nodeValue;
    if (!v || !HANGUL.test(v) || skipped(n.parentNode)) return;
    var e = t(v);
    if (e !== v) { done.set(n, { ko: v, en: e }); n.nodeValue = e; }
  }
  function swapAttrs(el) {
    if (el.nodeType !== 1 || skipped(el)) return;
    for (var i = 0; i < ATTRS.length; i++) {
      var a = ATTRS[i], v = el.getAttribute(a);
      if (!v || !HANGUL.test(v)) continue;
      var e = t(v);
      if (e === v) continue;
      var rec = done.get(el) || {};
      rec[a] = { ko: v, en: e }; done.set(el, rec);
      el.setAttribute(a, e);
    }
    if ((el.nodeName === 'INPUT') && /^(button|submit|reset)$/i.test(el.type) && HANGUL.test(el.value)) {
      var r = done.get(el) || {}, ev = t(el.value);
      if (ev !== el.value) { r.value = { ko: el.value, en: ev }; done.set(el, r); el.value = ev; }
    }
  }
  function walk(node) {
    if (!node) return;
    if (node.nodeType === 3) { swapText(node); return; }
    if (node.nodeType !== 1 && node.nodeType !== 9 && node.nodeType !== 11) return;
    if (node.nodeType === 1) { if (SKIP[node.nodeName]) return; swapAttrs(node); }
    var w = document.createTreeWalker(node, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) { return n.nodeType === 1 && SKIP[n.nodeName] ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT; },
    });
    var list = [];
    while (w.nextNode()) list.push(w.currentNode);
    list.forEach(function (n) { if (n.nodeType === 3) swapText(n); else swapAttrs(n); });
  }
  var obs = null;
  function observe() {
    if (obs || !window.MutationObserver) return;
    obs = new MutationObserver(function (ms) {
      if (applying || lang !== 'en') return;
      applying = true;
      try {
        ms.forEach(function (m) {
          if (m.type === 'characterData') swapText(m.target);
          else if (m.type === 'attributes') swapAttrs(m.target);
          else m.addedNodes.forEach(walk);
        });
        obs.takeRecords();   // our own swaps: not fed back to this callback
        if (done.size > 5000) done.forEach(function (r, n) { if (!n.isConnected) done.delete(n); });   // pages that rebuild DOM often
      } finally { applying = false; }
    });
    obs.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }
  var titleKo = null, metaKo = null;
  function applyAll() {
    applying = true;
    try {
      walk(document.body);
      if (titleKo == null) titleKo = document.title;
      document.title = t(titleKo);
      var md = document.querySelector('meta[name="description"]');
      if (md) { if (metaKo == null) metaKo = md.getAttribute('content'); md.setAttribute('content', t(metaKo)); }
    } finally { if (obs) obs.takeRecords(); applying = false; }
    observe();
  }
  function restoreAll() {
    applying = true;
    try {
      done.forEach(function (rec, n) {
        if (n.nodeType === 3) { if (n.nodeValue === rec.en) n.nodeValue = rec.ko; return; }
        Object.keys(rec).forEach(function (a) {
          if (a === 'value') { if (n.value === rec.value.en) n.value = rec.value.ko; }
          else if (n.getAttribute(a) === rec[a].en) n.setAttribute(a, rec[a].ko);
        });
      });
      done.clear();
      if (titleKo != null) document.title = titleKo;
      var md = document.querySelector('meta[name="description"]');
      if (md && metaKo != null) md.setAttribute('content', metaKo);
    } finally { if (obs) obs.takeRecords(); applying = false; }
  }

  // ---------- KO | EN button ----------
  var CSS = '.tpe-lang{display:inline-flex;align-items:center;gap:0;margin:0 8px;border:1px solid rgba(148,163,184,.32);border-radius:7px;overflow:hidden;' +
    'background:rgba(255,255,255,.04);flex:0 0 auto;vertical-align:middle}' +
    '.tpe-lang button{all:unset;cursor:pointer;font:700 11px/1 "JetBrains Mono",ui-monospace,monospace;letter-spacing:.06em;color:#94a3b8;padding:6px 9px}' +
    '.tpe-lang button:hover{color:#fff}.tpe-lang button[aria-pressed="true"]{background:#0284c7;color:#fff}' +
    '.tpe-lang button:focus-visible{outline:2px solid #38bdf8;outline-offset:-2px}' +
    '.tpe-lang.tpe-float{position:fixed;right:12px;bottom:12px;z-index:90;background:#0f1b2d}' +
    'html.tpe-hold body{opacity:0}@media print{.tpe-lang{display:none!important}}';
  function mount() {
    var old = document.querySelectorAll('.tpe-lang');   // a copy saved inside the page has no handlers: rebuild
    for (var i = 0; i < old.length; i++) old[i].parentNode.removeChild(old[i]);
    if (!document.getElementById('tpe-lang-css')) {
      var st = document.createElement('style'); st.id = 'tpe-lang-css'; st.textContent = CSS; document.head.appendChild(st);
    }
    var box = document.createElement('div');
    box.className = 'tpe-lang'; box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'Language / 언어');
    box.setAttribute('data-i18n-skip', '');
    [['ko', 'KO', '한국어'], ['en', 'EN', 'English']].forEach(function (b) {
      var x = document.createElement('button');
      x.type = 'button'; x.textContent = b[1]; x.title = b[2]; x.lang = b[0];
      x.setAttribute('aria-pressed', String(b[0] === lang));
      x.addEventListener('click', function () { set(b[0]); });
      box.appendChild(x);
    });
    var slot = document.querySelector('.sj-portal-credit, .portal-credit');
    if (slot && slot.parentNode) slot.parentNode.insertBefore(box, slot);
    else {
      var bar = document.querySelector('.sj-portal-bar-inner, .portal-inner');
      if (bar) bar.appendChild(box); else { box.classList.add('tpe-float'); document.body.appendChild(box); }
    }
  }
  function paintButtons() {
    var bs = document.querySelectorAll('.tpe-lang button');
    for (var i = 0; i < bs.length; i++) bs[i].setAttribute('aria-pressed', String(bs[i].lang === lang));
  }
  function set(l) {
    if (l !== 'ko' && l !== 'en') return;
    store(l);
    var q = stored() === l ? '' : '?lang=' + l;   // storage blocked: the next page learns the choice from the URL
    if (isBlog) { if (l !== pageLang && alt(l)) location.href = alt(l).split('?')[0] + q + location.hash; return; }
    if (l === lang) return;
    var inPlace = document.body && document.body.classList.contains('sj-tool-page');
    if (!inPlace) {   // portal / travel pages draw cards and globe labels from the language: just reload
      if (q || /[?&]lang=/.test(location.search)) {   // ?lang= would win over the new choice: replace / drop it
        var s = location.search.replace(/([?&])lang=(ko|en)(&|$)/, '$1').replace(/[?&]$/, '');
        if (q) s = (s ? s + '&' : '?') + q.slice(1);
        location.href = location.pathname + s + location.hash;
      } else location.reload();
      return;
    }
    lang = l; api.lang = l; api.en = l === 'en';
    root.setAttribute('lang', l);
    if (l === 'en') applyAll(); else restoreAll();
    redrawCharts();
    paintButtons();
    try { window.dispatchEvent(new CustomEvent('tpe:lang', { detail: { lang: l } })); } catch (e) { /* old browser */ }
  }

  /** translate a subtree right now (A4 sheet before fitting/printing; the observer would run a moment later) */
  function applyNow(node) {
    if (lang !== 'en' || (!hasDict && !isBlog)) return;
    var was = applying; applying = true;
    try { walk(node || document.body); } finally { if (obs) obs.takeRecords(); applying = was; }
  }
  // Ctrl+P / browser print: everything swapped before the page is laid out for paper
  window.addEventListener('beforeprint', function () { if (document.body) applyNow(document.body); });

  var api = window.TPE_I18N = { lang: lang, en: lang === 'en', t: t, pick: pick, set: set, apply: applyNow,
    add: function (d) { add(d); if (lang === 'en' && document.body) applyAll(); } };

  if (!isBlog && hasDict && lang === 'en') {
    root.setAttribute('lang', 'en');
    root.classList.add('tpe-hold');   // no flash of Korean before the swap
    if (!document.getElementById('tpe-hold-css')) {
      var st0 = document.createElement('style'); st0.id = 'tpe-hold-css'; st0.textContent = 'html.tpe-hold body{opacity:0}'; document.head.appendChild(st0);
    }
    setTimeout(function () { root.classList.remove('tpe-hold'); }, 1500);   // never leave the page hidden
  }
  function ready() {
    hookCharts();
    mount();
    if ((!isBlog && hasDict && lang === 'en') || (isBlog && pageLang === 'en')) applyAll();
    root.classList.remove('tpe-hold');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready);
  else ready();
})();
