// TRAVEL P.E. — 기술 노트 from instrument/posts.js (hrefs are relative to the site root):
// the cards of instrument/notes/index.html (#tech-notes-grid) and the count / names on the hub instrumentation.html.
(function () {
  'use strict';
  // only links and pictures publish_tech.py makes
  var HREF_OK = /^instrument\/[a-z0-9_]+\/index(\.en)?\.html$/, COVER_OK = /^instrument\/[a-z0-9_]+\/[a-z0-9_-]+\.(webp|png|jpg|svg)$/;
  var L = window.TPE_I18N || { en: false, pick: function (o, f) { return o[f] || ''; } };
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function put(id, text) { var n = document.getElementById(id); if (n) n.textContent = text; }
  var posts = (Array.isArray(window.INSTRUMENT_POSTS) ? window.INSTRUMENT_POSTS : []).filter(function (p) { return p && !p.hidden && HREF_OK.test(p.href || ''); });

  // hub
  put('hub-notes-count', String(posts.length));
  put('hub-notes-chip', ('0' + posts.length).slice(-2) + (posts.length === 1 ? ' Note' : ' Notes'));
  var names = document.getElementById('hub-notes-names');
  if (names) posts.slice(0, 3).forEach(function (p) { names.appendChild(el('span', 'spec-tag', L.pick(p, 'title'))); });

  // list page
  var grid = document.getElementById('tech-notes-grid');
  if (!grid) return;
  var root = grid.dataset.root || '';
  posts.forEach(function (p) {
    var a = el('a', 'tn-card');
    a.href = root + (L.en && HREF_OK.test(p.href_en || '') ? p.href_en : p.href);
    var cover = el('div', 'tn-cover');
    if (COVER_OK.test(p.cover || '')) {
      var img = el('img'); img.src = root + p.cover; img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
      cover.appendChild(img);
    }
    cover.appendChild(el('span', 'tn-cat', L.pick(p, 'category')));
    var body = el('div', 'tn-card-body'), tags = el('div', 'tn-card-tags'), foot = el('div', 'tn-card-foot');
    (L.en && p.tags_en || p.tags || []).forEach(function (t) { tags.appendChild(el('span', '', t)); });
    foot.appendChild(el('span', '', '글 읽기 →'));
    foot.appendChild(el('span', '', p.published || ''));
    body.appendChild(el('h3', '', L.pick(p, 'title')));
    body.appendChild(el('p', '', L.pick(p, 'subtitle')));
    body.appendChild(tags); body.appendChild(foot);
    a.appendChild(cover); a.appendChild(body); grid.appendChild(a);
  });
  put('tech-notes-count', String(posts.length));
  document.getElementById('tech-notes-empty').hidden = posts.length > 0;
})();
