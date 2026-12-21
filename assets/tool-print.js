/* ==========================================================================
   TRAVEL P.E. — Engineering tool A4 preview + print (one form for all 6 tools)
   Styles: shared-theme.css ("A4 preview / print").  Local file, no CDN.
   Do not load assets/admin.js on tool pages (see CLAUDE.md §8).

   SJPrint.setup({
     title:  'A4 … 미리보기',                       // modal heading
     badge:  'A4 세로 · 1장' | () => string,        // small pill next to the title
     orientation: 'portrait' | 'landscape',        // default portrait
     render: () => Node | {node, restore} | null,  // the sheet; null = nothing to print yet
     fit:    () => boolean,                        // default true: shrink to one A4 page
     controls: Node,                               // optional extra controls in the bar
     emptyMessage: '먼저 계산을 실행하세요.'
   })
   SJPrint.open() / SJPrint.refresh() / SJPrint.close() / SJPrint.print()
   Any element with [data-sj-print] opens the preview.
   Ctrl+P on the page prints the same sheet (opened silently, closed after).
   ========================================================================== */
(function () {
  'use strict';
  var MM = 96 / 25.4;
  // printable box = A4 minus @page margins (10mm top/sides, 12mm bottom; shared-theme.css)
  var BOX = { portrait: { w: 190, h: 274 }, landscape: { w: 277, h: 187 } };
  var DISCLAIMER = '모든 계산은 사용자가 직접 검토/검증 필요합니다. · © Travel P.E. · 무단 복제·재배포 금지';
  var ICON_DOC = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>';
  var ICON_PRINT = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>';

  var cfg = null, modal, content, fitBox, paper, scaler, msg, restoreFn = null, silent = false, lastFocus = null;

  function badgeText() { return typeof cfg.badge === 'function' ? cfg.badge() : (cfg.badge || ''); }
  function orient() { return cfg.orientation === 'landscape' ? 'landscape' : 'portrait'; }

  function build() {
    modal = document.createElement('div');
    modal.id = 'sjp-modal';
    modal.className = 'sjp-modal';
    modal.hidden = true;
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'sjp-title');
    modal.innerHTML =
      '<div class="sjp-bar">' +
        '<div class="sjp-bar-left"><span class="sjp-ico">' + ICON_DOC + '</span><div>' +
          '<div class="sjp-title-row"><h3 id="sjp-title" class="sjp-title"></h3><span class="sjp-badge"></span></div>' +
          '<p class="sjp-note">미리보기를 확인한 뒤 [A4 PDF 저장 / 인쇄] → 인쇄 창에서 \'PDF로 저장\'을 고르세요.</p>' +
        '</div></div>' +
        '<div class="sjp-bar-right"><span class="sjp-controls"></span>' +
          '<button type="button" class="sjp-btn-print">' + ICON_PRINT + '<span>A4 PDF 저장 / 인쇄</span></button>' +
          '<button type="button" class="sjp-btn-close" title="닫기 (Esc)" aria-label="닫기">✕</button>' +
        '</div>' +
      '</div>' +
      '<div class="sjp-desk"><div class="sjp-scaler"><div class="sjp-paper">' +
        '<div class="sjp-fit"><div class="sjp-content"></div></div>' +
        '<p class="sjp-msg" hidden></p>' +
        '<div class="sjp-paper-foot">' + DISCLAIMER + '</div>' +
      '</div></div></div>';
    document.body.appendChild(modal);
    content = modal.querySelector('.sjp-content');
    fitBox = modal.querySelector('.sjp-fit');
    paper = modal.querySelector('.sjp-paper');
    scaler = modal.querySelector('.sjp-scaler');
    msg = modal.querySelector('.sjp-msg');
    modal.querySelector('.sjp-btn-print').addEventListener('click', print);
    modal.querySelector('.sjp-btn-close').addEventListener('click', close);
    modal.querySelector('.sjp-desk').addEventListener('click', function (e) { if (e.target === e.currentTarget) close(); });
    if (cfg.controls) modal.querySelector('.sjp-controls').appendChild(cfg.controls);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !modal.hidden) close(); });
    window.addEventListener('resize', function () { if (!modal.hidden) scalePaper(); });
  }

  function clear() {
    if (restoreFn) { try { restoreFn(); } catch (e) { /* keep going */ } }
    restoreFn = null;
    content.innerHTML = '';
  }

  // Lay the sheet out in the printable box; shrink (never enlarge) to one page.
  function fit() {
    var box = BOX[orient()], bw = box.w * MM, bh = box.h * MM;
    var doFit = cfg.fit ? cfg.fit() !== false : true;
    fitBox.classList.toggle('sjp-nofit', !doFit);
    fitBox.style.width = box.w + 'mm';
    fitBox.style.height = doFit ? box.h + 'mm' : '';
    content.style.transform = '';
    content.style.width = bw + 'px';
    if (!doFit) return 1;
    var z = 1;
    for (var i = 0; i < 5; i++) {
      content.style.width = (bw / z) + 'px';
      var w = Math.max(content.scrollWidth, content.offsetWidth), h = content.scrollHeight;
      var nz = Math.min(1, bw / w, bh / h);
      if (Math.abs(nz - z) < 0.002) { z = nz; break; }
      z = nz;
    }
    content.style.width = (bw / z) + 'px';
    var h2 = content.scrollHeight, w2 = Math.max(content.scrollWidth, content.offsetWidth);
    z = Math.min(z, bw / w2, bh / h2) * 0.995;
    content.style.transform = z < 0.999 ? 'scale(' + z.toFixed(4) + ')' : '';
    return z;
  }

  function scalePaper() {
    var avail = modal.querySelector('.sjp-desk').clientWidth - 32;
    var pw = paper.offsetWidth, ph = paper.offsetHeight;
    var s = Math.min(1, avail / pw);
    paper.style.transform = s < 1 ? 'scale(' + s.toFixed(4) + ')' : '';
    scaler.style.width = Math.ceil(pw * s) + 'px';
    scaler.style.height = Math.ceil(ph * s) + 'px';
  }

  function refresh() {
    if (!cfg || !modal) return false;
    clear();
    var out = null;
    try { out = cfg.render(); } catch (e) { console.error('[SJPrint] render failed', e); }
    var node = out && out.node ? out.node : out;
    if (out && out.restore) restoreFn = out.restore;
    modal.querySelector('.sjp-badge').textContent = badgeText();
    modal.classList.toggle('sjp-landscape', orient() === 'landscape');
    document.body.classList.toggle('sjp-landscape', orient() === 'landscape');
    if (!node) {
      msg.textContent = cfg.emptyMessage || '먼저 계산을 실행하세요.';
      msg.hidden = false;
      fitBox.hidden = true;
      modal.querySelector('.sjp-btn-print').disabled = true;
      scalePaper();
      return false;
    }
    msg.hidden = true;
    fitBox.hidden = false;
    modal.querySelector('.sjp-btn-print').disabled = false;
    content.appendChild(node);
    if (window.TPE_I18N && window.TPE_I18N.en) window.TPE_I18N.apply(modal);   // English mode: swap now, then fit (assets/i18n.js)
    fit();
    scalePaper();
    // re-fit when pictures finish loading (their height changes the page)
    var imgs = content.querySelectorAll('img');
    for (var i = 0; i < imgs.length; i++) {
      if (!imgs[i].complete) imgs[i].addEventListener('load', function () { if (!modal.hidden) { fit(); scalePaper(); } });
    }
    return true;
  }

  function open(opts) {
    if (!cfg) return false;
    silent = !!(opts && opts.silent);
    if (!silent) lastFocus = document.activeElement;
    modal.querySelector('#sjp-title').textContent = cfg.title || 'A4 미리보기';
    modal.hidden = false;
    document.body.classList.add('sjp-open');
    var ok = refresh();
    modal.querySelector('.sjp-desk').scrollTop = 0;
    if (!silent) modal.querySelector(ok ? '.sjp-btn-print' : '.sjp-btn-close').focus();
    return ok;
  }

  function close() {
    if (!modal || modal.hidden) return;
    clear();
    modal.hidden = true;
    document.body.classList.remove('sjp-open');
    silent = false;
    if (lastFocus && lastFocus.focus) { try { lastFocus.focus(); } catch (e) { /* ignore */ } }
  }

  function print() {
    if (!modal || modal.hidden || fitBox.hidden) return;
    fit();
    window.print();
  }

  // Ctrl+P / browser menu: print the same one-page sheet
  window.addEventListener('beforeprint', function () {
    if (!cfg || !modal) return;
    if (modal.hidden) { if (!open({ silent: true })) close(); }
    else if (!fitBox.hidden) fit();
  });
  window.addEventListener('afterprint', function () { if (silent) close(); });

  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-sj-print]');
    if (b) { e.preventDefault(); open(); }
  });

  // Deep-copy a live region for the sheet: canvases become images, ids are dropped.
  function snapshot(node) {
    var copy = node.cloneNode(true);
    var src = node.querySelectorAll('canvas'), dst = copy.querySelectorAll('canvas');
    for (var i = 0; i < dst.length; i++) {
      var img = document.createElement('img');
      try { img.src = src[i].toDataURL('image/png'); } catch (e) { /* tainted canvas */ }
      // intrinsic size up front, so the sheet can be measured before the image decodes
      img.width = src[i].width || 1;
      img.height = src[i].height || 1;
      img.style.width = '100%';
      img.style.height = 'auto';
      img.style.display = 'block';
      dst[i].parentNode.replaceChild(img, dst[i]);
    }
    // ids would duplicate the live page: keep them as data-sjp-id for the caller's clean-up
    var withId = [copy].concat([].slice.call(copy.querySelectorAll('[id]')));
    for (var j = 0; j < withId.length; j++) {
      if (!withId[j].id) continue;
      withId[j].setAttribute('data-sjp-id', withId[j].id);
      withId[j].removeAttribute('id');
    }
    return copy;
  }

  // Move an existing element into the sheet and put it back on close.
  function borrow(el, prep) {
    var mark = document.createComment('sjp-home');
    el.parentNode.insertBefore(mark, el);
    var saved = el.getAttribute('style');
    if (prep) prep(el);
    return {
      node: el,
      restore: function () {
        if (saved === null) el.removeAttribute('style'); else el.setAttribute('style', saved);
        mark.parentNode.insertBefore(el, mark);
        mark.parentNode.removeChild(mark);
      }
    };
  }

  window.SJPrint = {
    setup: function (c) {
      cfg = c;
      if (document.body) build(); else document.addEventListener('DOMContentLoaded', build);
    },
    open: function () { return open(); },
    refresh: refresh,
    close: close,
    print: print,
    snapshot: snapshot,
    borrow: borrow
  };
})();
