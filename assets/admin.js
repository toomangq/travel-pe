/* TRAVEL P.E. — site admin: one login for the whole site (every page loads this file).

   Visitors see only a small [관리자] button in the portal bar. The owner logs in once per browser tab:
   the password decrypts assets/admin-key.js (AES-GCM, key = PBKDF2-SHA256(password, salt, 600k)) into a
   GitHub fine-grained token for this repo (Contents read/write only). The token lives only in
   sessionStorage of this tab (gone on logout / tab close) and is never logged or shown.
   Real write protection is GitHub's: saving = a commit through the GitHub REST API (Git Data API,
   one commit for several files); GitHub Pages republishes in about a minute.

   Admin features
   - travel/world/index.html, travel/korea/index.html ([data-admin-list]): [목록 관리] → reorder, hide/show,
     delete (entry + its travel/<kind>/<slug>/ files) → one commit.
   - blog pages (travel/<kind>/<slug>/index.html): the page's own edit toolbar is shown in admin mode
     (window.TravelPEAuth shim) and its [저장] commits that page (TravelPEAuth.savePage).
   Stale-copy guard: every commit checks the files' blob sha at the branch head, and the ref update is
   not forced — if the site changed meanwhile, nothing is written and the owner is asked to reload.

   The first part (core) has no DOM access, so tests can load it in node with a mocked fetch:
     const core = require('./admin.js');   */
(function (root, factory) {
  const core = factory();
  if (typeof module === 'object' && module.exports) module.exports = core;
  else root.TravelPEAdminCore = core;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const SLUG = /^[a-z0-9_]+$/;
  const REPO = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;
  const BRANCH = /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/;
  const KINDS = {
    world: { file: 'travel/stories.js', name: 'TRAVEL_STORIES', dir: 'travel/world/' },
    korea: { file: 'travel/korea-stories.js', name: 'KOREA_STORIES', dir: 'travel/korea/' },
  };
  const NO_KEY = '관리자 키가 아직 설정되지 않았습니다 (scripts/set_admin_key.py)';

  const b64bytes = s => Uint8Array.from(atob(String(s).replace(/\s+/g, '')), c => c.charCodeAt(0));
  const utf8 = bytes => new TextDecoder().decode(bytes);

  function checkKeyRecord(rec) {
    if (!rec || typeof rec !== 'object') throw new Error(NO_KEY);
    if (rec.v !== 1 || !Number.isInteger(rec.iter) || rec.iter < 100000 || !REPO.test(rec.repo || '') ||
        !BRANCH.test(rec.branch || '') || !rec.salt || !rec.iv || !rec.data) throw new Error('관리자 키 파일 형식이 맞지 않습니다 (scripts/set_admin_key.py 로 다시 만드세요)');
    return rec;
  }

  /** password + admin-key.js record → token. Throws Error('bad-password') on a wrong password. */
  async function decryptToken(rec, password, subtle) {
    checkKeyRecord(rec);
    const base = await subtle.importKey('raw', new TextEncoder().encode(String(password)), 'PBKDF2', false, ['deriveKey']);
    const key = await subtle.deriveKey({ name: 'PBKDF2', salt: b64bytes(rec.salt), iterations: rec.iter, hash: 'SHA-256' },
      base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    let plain;
    try { plain = await subtle.decrypt({ name: 'AES-GCM', iv: b64bytes(rec.iv) }, key, b64bytes(rec.data)); }
    catch (e) { throw new Error('bad-password'); }
    const token = utf8(new Uint8Array(plain)).trim();
    if (!/^[A-Za-z0-9_]{20,255}$/.test(token)) throw new Error('bad-password');
    return token;
  }

  class GitHubError extends Error {
    constructor(status, message, stale) { super(message); this.status = status; this.stale = !!stale; }
  }
  const STALE = '사이트가 그 사이 바뀌었습니다 (다른 탭·publish.py 등). 새로 고침한 뒤 다시 해 주세요.';

  /** Small GitHub REST client for one repo/branch. fetchImpl is injectable for tests. */
  function GitHub({ token, repo, branch, fetchImpl }) {
    if (!REPO.test(repo || '') || !BRANCH.test(branch || '')) throw new Error('저장소 설정이 잘못되었습니다');
    const f = fetchImpl || ((...a) => fetch(...a));
    const base = 'https://api.github.com/repos/' + repo;

    // stale: a 409/422 here means "the branch moved" (ref update) — elsewhere it is a real error, shown as GitHub says
    async function req(method, path, body, stale) {
      const headers = { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token, 'X-GitHub-Api-Version': '2022-11-28' };
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      let res;
      try { res = await f(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store' }); }
      catch (e) { throw new GitHubError(0, 'GitHub에 연결하지 못했습니다 (인터넷 연결 확인)'); }
      let data = null;
      try { data = await res.json(); } catch (e) { /* empty body */ }
      if (res.ok) return data;
      const s = res.status;
      if (s === 401) throw new GitHubError(s, '토큰이 만료되었거나 잘못되었습니다. scripts/set_admin_key.py 로 새 토큰을 넣으세요.');
      if (s === 403 || s === 404) throw new GitHubError(s, `권한이 없습니다 (HTTP ${s}). 토큰이 이 저장소(${repo})의 Contents 읽기/쓰기 권한을 가졌는지 확인하세요.`);
      if (stale && (s === 409 || s === 422)) throw new GitHubError(s, STALE, true);
      const why = data && typeof data.message === 'string' ? ': ' + data.message.slice(0, 300) : '';   // GitHub's text, never the token
      throw new GitHubError(s, `GitHub 오류 (HTTP ${s})${why}`);
    }

    const api = {
      repo, branch,
      async verify() {
        const r = await req('GET', '');
        if (r && r.permissions && r.permissions.push === false) throw new GitHubError(403, '이 토큰으로는 저장소에 쓸 수 없습니다');
        return true;
      },
      /** head commit, its tree and every blob path → sha */
      async snapshot() {
        const ref = await req('GET', '/git/ref/heads/' + branch);
        const head = ref.object.sha;
        const commit = await req('GET', '/git/commits/' + head);
        const tree = await req('GET', '/git/trees/' + commit.tree.sha + '?recursive=1');
        if (tree.truncated) throw new GitHubError(0, '저장소 파일 목록이 너무 커서 읽지 못했습니다');
        const files = new Map();
        tree.tree.forEach(e => { if (e.type === 'blob') files.set(e.path, e.sha); });
        return { head, tree: commit.tree.sha, files };
      },
      async readBlob(sha) {
        const b = await req('GET', '/git/blobs/' + sha);
        return utf8(b64bytes(b.content || ''));
      },
      /** { path, text, sha } of a file at the branch head (sha null if missing) */
      async readFile(path, snap) {
        snap = snap || await api.snapshot();
        const sha = snap.files.get(path) || null;
        return { path, sha, text: sha ? await api.readBlob(sha) : null, snap };
      },
      /** One commit: files {path: text}, deletes [paths], expect {path: blob sha the editor started from}. */
      async commit({ message, files = {}, deletes = [], expect = {} }) {
        const snap = await api.snapshot();
        for (const [p, sha] of Object.entries(expect)) {
          if ((snap.files.get(p) || null) !== sha) throw new GitHubError(409, STALE, true);
        }
        const entries = Object.entries(files).map(([path, content]) => ({ path, mode: '100644', type: 'blob', content }));
        deletes.filter(p => snap.files.has(p) && !(p in files)).forEach(path => entries.push({ path, mode: '100644', type: 'blob', sha: null }));
        if (!entries.length) return null;
        const tree = await req('POST', '/git/trees', { base_tree: snap.tree, tree: entries });
        const commit = await req('POST', '/git/commits', { message, tree: tree.sha, parents: [snap.head] });
        await req('PATCH', '/git/refs/heads/' + branch, { sha: commit.sha, force: false }, true);
        return commit.sha;
      },
    };
    return api;
  }

  // ---------- story lists (travel/stories.js, travel/korea-stories.js) ----------
  /** Strict parse: only // comment lines, then `window.NAME = [JSON];` and every entry a publish.py entry. */
  function parseList(kind, text) {
    const k = KINDS[kind];
    if (!k) throw new Error('unknown list ' + kind);
    const m = new RegExp('^([\\s\\S]*?)window\\.' + k.name + '\\s*=\\s*(\\[[\\s\\S]*\\])\\s*;\\s*$').exec(String(text || ''));
    const bad = () => new Error(k.file + ' 형식이 예상과 달라 관리할 수 없습니다 (JSON 형식: 큰따옴표, 마지막 쉼표 없음)');
    if (!m || m[1].split('\n').some(l => l.trim() && !l.trim().startsWith('//'))) throw bad();
    let list;
    try { list = JSON.parse(m[2]); } catch (e) { throw bad(); }
    if (!Array.isArray(list)) throw bad();
    const seen = new Set();
    list.forEach(s => {
      if (!s || typeof s !== 'object' || !SLUG.test(s.slug || '') || s.href !== k.dir + s.slug + '/index.html' || seen.has(s.slug)) throw bad();
      seen.add(s.slug);
    });
    return { header: m[1], list };
  }
  const serializeList = (kind, header, list) => header + 'window.' + KINDS[kind].name + ' = ' + JSON.stringify(list, null, 2) + ';\n';

  /** Build the commit for a managed list.
      loaded = { text, sha } of the list file as read; rows = [{ entry, hidden, deleted }] in the new order;
      paths = every file path at the head (snapshot.files keys). */
  function planListSave(kind, loaded, rows, paths) {
    const k = KINDS[kind];
    const { header } = parseList(kind, loaded.text);
    const keep = [], gone = [];
    rows.forEach(r => {
      if (!r || !r.entry || !SLUG.test(r.entry.slug || '')) throw new Error('잘못된 항목');
      if (r.deleted) { gone.push(r.entry.slug); return; }
      const e = Object.assign({}, r.entry);
      if (r.hidden) e.hidden = true; else delete e.hidden;
      keep.push(e);
    });
    const deletes = [...paths].filter(p => gone.some(s => p.startsWith(k.dir + s + '/')));
    const nHidden = keep.filter(e => e.hidden).length;
    const message = `admin: ${k.file} 정리 — ${keep.length}개 (숨김 ${nHidden})` + (gone.length ? `, 삭제 ${gone.join(', ')}` : '');
    return { message, files: { [k.file]: serializeList(kind, header, keep) }, deletes, expect: { [k.file]: loaded.sha } };
  }

  // ---------- page guards ----------
  /** true if any <script src> comes from another origin than the page (then no token for this page) */
  function foreignScript(srcs, origin) {
    return [...srcs].some(src => {
      if (!src) return false;
      try { return new URL(src, origin === 'null' ? undefined : origin).origin !== origin; } catch (e) { return true; }
    });
  }
  /** true if the page is shown inside a frame (login is refused there: clickjacking) */
  function framed(win) {
    try { return win.top !== win.self; } catch (e) { return true; }
  }

  // ---------- blog page save ----------
  const BLOG_PATH = /^travel\/(world|korea)\/[a-z0-9_]+\/index(\.en)?\.html$/;   // Korean page or its English edition
  const CHANGED = '저장소의 이 페이지가 이 탭을 연 뒤에 바뀌었습니다 (다른 곳에서 저장했거나 publish.py로 다시 올림, 또는 사이트 반영 전). 그래도 이 내용으로 덮어쓸까요?';
  /** The repo copy of a blog page with only #article, .hero-text and the #blog-data JSON replaced.
      parts = { article, hero } (already sanitized by the page) + data (the page's DATA to save).
      doc = the repo copy parsed with DOMParser (inert: nothing in it runs). */
  function mergeBlogPage(text, doc, parts) {
    if (!parts || typeof parts !== 'object' || typeof parts.article !== 'string' || typeof parts.hero !== 'string' ||
        !parts.data || typeof parts.data !== 'object') throw new Error('저장할 내용 형식이 맞지 않습니다 (페이지를 새로 고친 뒤 다시 저장하세요)');
    const art = doc.querySelector('#article'), hero = doc.querySelector('.hero-text'), data = doc.querySelector('#blog-data');
    if (!art || !hero || !data) throw new Error('저장소의 페이지에서 본문 자리(#article·.hero-text·#blog-data)를 찾지 못했습니다');
    art.innerHTML = parts.article;
    hero.innerHTML = parts.hero;
    const d = Object.assign({}, parts.data, { edited: true });   // publish.py refuses to overwrite such a page without --force
    data.textContent = JSON.stringify(d).replace(/</g, '\\u003c');
    const dt = /^\s*(<!DOCTYPE[^>]*>)/i.exec(text);
    return (dt ? dt[1] : '<!DOCTYPE html>') + '\n' + doc.documentElement.outerHTML;   // no extra tail: it would grow the body on every save
  }
  /** Commit the edited regions of a blog page. confirm(msg) asks the owner; parser = new DOMParser().
      Returns false if the owner declined (repo page changed since this tab opened it). */
  async function savePage({ api, pagePath, parts, expectBuild, confirm, parser }) {
    if (!BLOG_PATH.test(pagePath || '')) throw new Error('이 페이지는 사이트 안의 블로그 페이지가 아니라 저장할 수 없습니다');
    const cur = await api.readFile(pagePath);
    if (!cur.sha || cur.text == null) throw new Error(pagePath + ' 이(가) 저장소에 없습니다');
    const doc = parser.parseFromString(cur.text, 'text/html');
    let build = null;
    try { build = JSON.parse(doc.querySelector('#blog-data').textContent).build; } catch (e) { /* checked in merge */ }
    if (build && expectBuild && build !== expectBuild && !(confirm && confirm(CHANGED))) return false;
    const html = mergeBlogPage(cur.text, doc, parts);
    await api.commit({ message: 'admin: ' + pagePath + ' 본문 수정', files: { [pagePath]: html }, expect: { [pagePath]: cur.sha } });
    return true;
  }

  return { KINDS, NO_KEY, STALE, BLOG_PATH, checkKeyRecord, decryptToken, GitHub, GitHubError, parseList, serializeList, planListSave,
           foreignScript, framed, mergeBlogPage, savePage };
});

(function () {
  'use strict';
  if (typeof document === 'undefined' || !window.TravelPEAdminCore || window.TravelPEAdmin) return;
  const core = window.TravelPEAdminCore;
  const SKEY = 'travelpe:admin';
  const me = document.currentScript;
  const ROOT = new URL('../', me && me.src ? me.src : location.href).href;   // admin.js sits in <root>/assets/
  const pagePath = (() => {
    const here = location.href.split(/[?#]/)[0];
    if (!here.startsWith(ROOT)) return '';
    let p;
    try { p = decodeURIComponent(here.slice(ROOT.length)); } catch (e) { return ''; }   // malformed %-escape: not a site page
    if (!p || p.endsWith('/')) p += 'index.html';
    else if (!p.endsWith('.html')) p += '.html';   // clean URL (vercel.json): /travel -> travel.html
    return p;
  })();
  const store = (() => { try { return window.sessionStorage; } catch (e) { return null; } })();
  let memo = null;   // fallback when storage is blocked (this page only)

  // A script from another site could read the token from this page: then this page gets no session.
  const foreign = () => core.foreignScript([...document.querySelectorAll('script[src]')].map(n => n.getAttribute('src') && n.src), location.origin);
  function session() {
    if (foreign()) return null;
    let s = memo;
    try { if (!s && store) s = JSON.parse(store.getItem(SKEY) || 'null'); } catch (e) { s = null; }
    return s && typeof s.token === 'string' && s.repo && s.branch ? s : null;
  }
  const listeners = [];
  const emit = () => listeners.slice().forEach(fn => { try { fn(!!session()); } catch (e) { /* ignore */ } });
  function setSession(s) {
    memo = s;
    try { if (store) s ? store.setItem(SKEY, JSON.stringify(s)) : store.removeItem(SKEY); } catch (e) { /* memo keeps it */ }
    paint(); emit();
  }
  const gh = () => { const s = session(); if (!s) throw new Error('관리자 로그인이 필요합니다'); return core.GitHub(s); };

  // ---------- key file (loaded only when someone opens the login dialog) ----------
  let keyLoad = null;
  function loadKey() {
    if (window.TRAVELPE_ADMIN) return Promise.resolve(window.TRAVELPE_ADMIN);
    if (keyLoad) return keyLoad;
    keyLoad = new Promise(res => {
      const s = document.createElement('script');
      s.src = ROOT + 'assets/admin-key.js?t=' + Date.now();
      s.setAttribute('data-tpa', '');
      s.onload = () => res(window.TRAVELPE_ADMIN || null);
      s.onerror = () => { keyLoad = null; res(null); };
      document.head.append(s);
    });
    return keyLoad;
  }

  async function login(password) {
    if (core.framed(window)) throw new Error('다른 페이지 안(프레임)에서는 관리자 로그인을 할 수 없습니다. 사이트 주소를 직접 여세요.');
    if (foreign()) throw new Error('이 페이지에 다른 사이트의 스크립트가 있어 관리자 모드를 쓸 수 없습니다 (브라우저 확장 프로그램을 끄고 다시 해 보세요).');
    const rec = await loadKey();
    if (!rec) throw new Error(core.NO_KEY);
    if (!window.crypto || !crypto.subtle) throw new Error('이 주소(https가 아님)에서는 관리자 로그인을 할 수 없습니다');
    let token;
    try { token = await core.decryptToken(rec, password, crypto.subtle); }
    catch (e) { throw new Error(e.message === 'bad-password' ? '비밀번호가 맞지 않습니다' : e.message); }
    const s = { token, repo: rec.repo, branch: rec.branch };
    await core.GitHub(s).verify();
    setSession(s);
  }
  const logout = () => setSession(null);

  // ---------- UI ----------
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; n.setAttribute('data-tpa', ''); return n; };
  const CSS = `
.tpa-btn{font:600 11px 'JetBrains Mono',ui-monospace,monospace;letter-spacing:.02em;padding:4px 9px;border-radius:6px;cursor:pointer;
  border:1px solid rgba(148,163,184,.35);background:transparent;color:#94a3b8;margin:0 8px;white-space:nowrap}
.tpa-btn:hover{color:#fff;border-color:rgba(125,211,252,.6)}
.tpa-float{position:fixed;right:12px;bottom:12px;z-index:200;background:#0f1b2d}
.tpa-chip{display:inline-flex;align-items:center;gap:6px;font:600 11px 'JetBrains Mono',ui-monospace,monospace;color:#fbbf24;margin:0 8px;white-space:nowrap}
.tpa-chip button{font:inherit;color:#e2e8f0;background:transparent;border:1px solid rgba(148,163,184,.4);border-radius:6px;padding:3px 8px;cursor:pointer}
.tpa-chip button:hover{color:#fff;border-color:#f59e0b}
.tpa-ov{position:fixed;inset:0;z-index:300;background:rgba(7,13,23,.72);display:flex;align-items:center;justify-content:center;padding:20px;
  font-family:'Inter','Noto Sans KR',-apple-system,'Malgun Gothic',sans-serif}
.tpa-box{width:min(380px,100%);background:#0f1b2d;color:#f8fafc;border:1px solid #1e314a;border-radius:14px;padding:22px 22px 18px;box-shadow:0 22px 50px rgba(3,8,18,.5)}
.tpa-box.wide{width:min(720px,100%);max-height:calc(100vh - 40px);display:flex;flex-direction:column}
.tpa-box h3{margin:0 0 6px;font-size:17px}
.tpa-box p{margin:0 0 12px;font-size:13px;color:#94a3b8;line-height:1.6}
.tpa-box input{width:100%;box-sizing:border-box;padding:10px 12px;border-radius:8px;border:1px solid #1e314a;background:#070d17;color:#fff;font-size:15px}
.tpa-err{min-height:18px;margin:8px 0 2px;font-size:12.5px;color:#fca5a5;line-height:1.5}
.tpa-ok{color:#86efac}
.tpa-row{display:flex;justify-content:flex-end;gap:8px;margin-top:10px;flex-wrap:wrap}
.tpa-row button,.tpa-item button{font:600 12.5px 'Inter','Noto Sans KR',sans-serif;padding:7px 12px;border-radius:8px;cursor:pointer;border:1px solid #1e314a;background:#16263d;color:#e2e8f0}
.tpa-row button.primary{background:#0284c7;border-color:#0284c7;color:#fff}
.tpa-row button:disabled{opacity:.5;cursor:default}
.tpa-list{overflow:auto;margin:4px 0 0;padding:0;list-style:none;flex:1;min-height:60px}
.tpa-item{display:flex;align-items:center;gap:8px;padding:8px 10px;margin:0 0 6px;border:1px solid #1e314a;border-radius:10px;background:#070d17}
.tpa-item .h{cursor:grab;color:#64748b;font-size:16px;user-select:none;padding:0 2px}
.tpa-item .n{flex:1;min-width:0;font-size:13.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tpa-item .n small{color:#64748b;font:500 11px 'JetBrains Mono',monospace;margin-left:6px}
.tpa-item button{padding:5px 9px;font-size:12px}
.tpa-item.hid .n{opacity:.5}
.tpa-item.hid .n::after{content:' · 숨김';color:#fbbf24;font-size:11.5px}
.tpa-item.del{border-style:dashed}
.tpa-item.del .n{text-decoration:line-through;opacity:.45}
.tpa-item.drag{opacity:.4}
.tpa-item.over{border-color:#38bdf8}
.tpa-manage{margin-left:10px}
@media print{[data-tpa]{display:none!important}}`;

  let btn, chip, manageBtn;
  function portalSlot() { return document.querySelector('.sj-portal-credit, .portal-credit'); }
  function mountButtons() {
    const st = el('style'); st.textContent = CSS; document.head.append(st);
    btn = el('button', 'tpa-btn', '관리자'); btn.type = 'button'; btn.title = '사이트 관리자 로그인';
    btn.onclick = openLogin;
    chip = el('span', 'tpa-chip'); chip.append(el('span', '', '관리자 모드 ·'));
    const out = el('button', '', '로그아웃'); out.type = 'button'; out.onclick = () => { logout(); };
    chip.append(out);
    const slot = portalSlot();
    if (slot) { slot.before(btn); slot.before(chip); }
    else { btn.classList.add('tpa-float'); chip.classList.add('tpa-float'); document.body.append(btn, chip); }
    const list = document.querySelector('[data-admin-list]');
    if (list && core.KINDS[list.getAttribute('data-admin-list')]) {
      manageBtn = el('button', 'tpa-btn tpa-manage', '목록 관리'); manageBtn.type = 'button';
      manageBtn.onclick = () => openManage(list.getAttribute('data-admin-list'));
      const title = list.querySelector('.category-title') || list;
      title.append(manageBtn);
    }
    paint();
  }
  function paint() {
    if (!btn) return;
    const on = !!session();
    btn.hidden = on; chip.hidden = !on;
    chip.style.display = on ? '' : 'none';
    if (manageBtn) manageBtn.hidden = !on;
  }

  function overlay(wide, onEscape) {
    const ov = el('div', 'tpa-ov'); ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true');
    const box = el('div', 'tpa-box' + (wide ? ' wide' : ''));
    ov.append(box);
    const close = () => ov.remove();
    ov.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); (onEscape || close)(); } });
    document.body.append(ov);
    return { ov, box, close };
  }

  function openLogin() {
    const { box, close } = overlay(false);
    const form = el('form'); form.autocomplete = 'off';
    const pw = el('input'); pw.type = 'password'; pw.autocomplete = 'current-password'; pw.setAttribute('aria-label', '관리자 비밀번호');
    const err = el('div', 'tpa-err'); err.setAttribute('role', 'alert');
    const row = el('div', 'tpa-row');
    const cancel = el('button', '', '취소'); cancel.type = 'button'; cancel.onclick = close;
    const ok = el('button', 'primary', '로그인'); ok.type = 'submit';
    row.append(cancel, ok);
    form.append(el('h3', '', '관리자 로그인'), el('p', '', '한 번 로그인하면 이 탭에서 사이트의 모든 페이지를 관리할 수 있습니다 (탭을 닫거나 로그아웃하면 끝).'), pw, err, row);
    box.append(form);
    loadKey().then(rec => { if (!rec) { err.textContent = core.NO_KEY; } });
    setTimeout(() => pw.focus(), 0);
    form.addEventListener('submit', async e => {
      e.preventDefault();
      ok.disabled = true; err.textContent = '확인 중…'; err.classList.add('tpa-ok');
      try { await login(pw.value); close(); }
      catch (x) { err.classList.remove('tpa-ok'); err.textContent = x.message; pw.select(); }
      finally { ok.disabled = false; }
    });
  }

  // ---------- list manager (world / korea) ----------
  async function openManage(kind) {
    const k = core.KINDS[kind];
    const ask = { close: null };   // [닫기] and Escape go through the same unsaved-changes check
    const { box, close } = overlay(true, () => ask.close());
    const msg = el('div', 'tpa-err'); msg.setAttribute('role', 'status');
    const ul = el('ul', 'tpa-list');
    const row = el('div', 'tpa-row');
    const cancel = el('button', '', '닫기'); cancel.type = 'button';
    const save = el('button', 'primary', '변경 저장'); save.type = 'button'; save.disabled = true;
    row.append(cancel, save);
    box.append(el('h3', '', (kind === 'world' ? '해외 나라별' : '국내 도시별') + ' 목록 관리'),
      el('p', '', '≡ 끌기 또는 ▲▼로 순서를 바꾸고, 숨기기나 삭제를 고른 뒤 [변경 저장].'),
      el('p', '', '· 숨기기: 목록·지도에서만 빠집니다. 글 페이지 주소는 그대로 공개되어 주소를 아는 사람은 볼 수 있습니다.'),
      el('p', '', '· 삭제: 글과 사진 파일을 지우지만, 공개 저장소의 기록(히스토리)에는 남아 누구나 찾아볼 수 있습니다.'),
      ul, msg, row);
    let rows = [], loaded = null, paths = [], dirty = false;
    const setDirty = v => { dirty = v; save.disabled = !dirty; };
    ask.close = () => { if (!dirty || confirm('저장하지 않은 변경이 있습니다. 닫을까요?')) close(); };
    cancel.onclick = ask.close;

    function draw() {
      ul.textContent = '';
      rows.forEach((r, i) => {
        const li = el('li', 'tpa-item' + (r.hidden ? ' hid' : '') + (r.deleted ? ' del' : ''));
        li.draggable = !r.deleted; li.dataset.i = String(i);
        const n = el('span', 'n', r.entry.name_ko || r.entry.slug);
        n.append(el('small', '', r.entry.slug + (r.entry.published ? ' · ' + r.entry.published : '')));
        const b = (t, title, fn, dis) => { const x = el('button', '', t); x.type = 'button'; x.title = title; x.disabled = !!dis; x.onclick = fn; return x; };
        li.append(el('span', 'h', '≡'), n);
        if (r.deleted) li.append(b('되살리기', '삭제 취소', () => { r.deleted = false; setDirty(true); draw(); }));
        else li.append(
          b('▲', '위로', () => move(i, i - 1), i === 0),
          b('▼', '아래로', () => move(i, i + 1), i === rows.length - 1),
          b(r.hidden ? '보이기' : '숨기기', r.hidden ? '다시 보이게' : '목록·지도에서 숨기기', () => { r.hidden = !r.hidden; setDirty(true); draw(); }),
          b('삭제', '이 이야기와 사진 파일 삭제', () => {
            if (!confirm(`'${r.entry.name_ko || r.entry.slug}' 이야기를 삭제할까요?\n글과 사진 파일(${k.dir}${r.entry.slug}/)도 함께 지워집니다. [변경 저장]을 눌러야 실제로 지워집니다.`)) return;
            r.deleted = true; setDirty(true); draw();
          }));
        li.addEventListener('dragstart', e => { li.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(i)); });
        li.addEventListener('dragend', () => li.classList.remove('drag'));
        li.addEventListener('dragover', e => { e.preventDefault(); li.classList.add('over'); });
        li.addEventListener('dragleave', () => li.classList.remove('over'));
        li.addEventListener('drop', e => {
          e.preventDefault(); li.classList.remove('over');
          const from = parseInt(e.dataTransfer.getData('text/plain'), 10);
          if (Number.isInteger(from)) move(from, i);
        });
        ul.append(li);
      });
      if (!rows.length) ul.append(el('li', 'tpa-item', '아직 올린 이야기가 없습니다.'));
    }
    function move(from, to) {
      if (to < 0 || to >= rows.length || from === to) return;
      const [r] = rows.splice(from, 1); rows.splice(to, 0, r); setDirty(true); draw();
    }
    async function load() {
      msg.classList.add('tpa-ok'); msg.textContent = '저장소에서 지금 목록을 읽는 중…';
      const f = await gh().readFile(k.file);
      if (f.text == null) throw new Error(k.file + ' 이(가) 저장소에 없습니다');
      const { list } = core.parseList(kind, f.text);
      loaded = { text: f.text, sha: f.sha }; paths = [...f.snap.files.keys()];
      rows = list.map(entry => ({ entry, hidden: !!entry.hidden, deleted: false }));
      setDirty(false); draw(); msg.textContent = '';
    }
    save.onclick = async () => {
      const del = rows.filter(r => r.deleted);
      if (del.length && !confirm(`${del.map(r => r.entry.name_ko || r.entry.slug).join(', ')} — 글과 사진 파일을 삭제합니다. 저장할까요?`)) return;
      save.disabled = true; msg.classList.add('tpa-ok'); msg.textContent = '저장하는 중…';
      try {
        await gh().commit(core.planListSave(kind, loaded, rows, paths));
      } catch (x) { msg.classList.remove('tpa-ok'); msg.textContent = x.message; save.disabled = !dirty; return; }
      const done = '저장했습니다. 1~2분 뒤 사이트에 반영됩니다 (그 뒤 새로 고침).';
      msg.classList.add('tpa-ok'); msg.textContent = done; setDirty(false);
      try { await load(); msg.textContent = done; }
      catch (x) {   // saved, but the list could not be re-read: never keep editing on the old sha
        loaded = null; rows = []; draw(); save.disabled = true;
        msg.textContent = done + ' 다만 목록을 다시 읽지 못했습니다 — 계속 고치려면 페이지를 새로 고치세요.';
      }
    };
    try { await load(); } catch (x) { msg.classList.remove('tpa-ok'); msg.textContent = x.message; }
  }

  // ---------- blog pages: edit toolbar shim + save to the repo ----------
  // parts = { article, hero, data } from the page: only those regions of the repo copy change
  const savePage = (parts, expectBuild) => core.savePage({ api: gh(), pagePath, parts, expectBuild,
    confirm: m => window.confirm(m), parser: new DOMParser() });
  if (!window.TravelPEAuth && document.getElementById('blog-data')) {
    window.TravelPEAuth = {
      isUnlocked: () => !!session(),
      async unlock() { openLogin(); return false; },
      lock: logout,
      onChange(fn) { listeners.push(fn); },
      savePage,
    };
  }

  window.TravelPEAdmin = { isLoggedIn: () => !!session(), login, logout, openLogin, onChange: fn => listeners.push(fn), savePage, pagePath };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountButtons);
  else mountButtons();
})();
