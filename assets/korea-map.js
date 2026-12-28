// TRAVEL P.E. — Korea map for travel/korea/index.html (국내 도시별 이야기).
// Flat map of South Korea's 17 시·도 (assets/vendor/korea-admin1.js, Natural Earth, public domain) on a navy panel,
// neighbouring land from world-110m for context. Works from file:// (no fetch).
//
// City stories come from travel/korea-stories.js:
//   window.KOREA_STORIES = [{ "slug": "busan", "name_ko": "부산", "name_en": "Busan", "lon": 129.08, "lat": 35.18,
//                             "title": "…", "subtitle": "…", "hero": "travel/korea/busan/<photo>.webp",
//                             "href": "travel/korea/busan/index.html", "published": "YYYY-MM-DD" }]
//   A story about several cities adds "points": [{ "name_ko", "name_en", "lon", "lat" }, …] — one dot each, all opening that story.
//   Each city is an orange dot; hover = sky + tooltip; click opens its story. Cards with data-place="<slug>"
//   light up their city when hovered/focused.
//
//   KoreaMap.mount(wrap, { root: '../../', label: el, cards: '[data-place]' })
//   returns { places, focus(slug), release() } or null (no canvas / libraries missing → wrap gets .globe-off)
(() => {
  const HREF_OK = /^travel\/korea\/[a-z0-9_]+\/index\.html$/;
  const HREF_EN_OK = /^travel\/korea\/[a-z0-9_]+\/index\.en\.html$/;
  // English mode (assets/i18n.js): city / province names in English
  const EN = !!(window.TPE_I18N && window.TPE_I18N.en);
  const nameOf = s => (EN && s.name_en) || s.name_ko || '';
  const NEIGHBOURS = new Set(['156', '408', '392', '643']);   // China, North Korea, Japan, Russia (110m, context only)

  function mount(wrap, opts) {
    if (!wrap) return null;
    const o = Object.assign({ root: '', label: null, cards: '[data-place]' }, opts || {});
    const cvs = wrap.querySelector('canvas');
    const ctx = cvs && cvs.getContext ? cvs.getContext('2d') : null;
    const kor = window.KOREA_ADMIN1;
    if (!ctx || !window.d3 || !kor || !Array.isArray(kor.features)) { wrap.classList.add('globe-off'); return null; }

    let around = null;
    const topo = window.WORLD_110M;
    if (topo && window.topojson) {
      const obj = topo.objects.countries;
      around = { type: 'FeatureCollection', features: topojson.feature(topo, obj).features.filter(f => NEIGHBOURS.has(String(f.id).padStart(3, '0'))) };
    }
    const places = (Array.isArray(window.KOREA_STORIES) ? window.KOREA_STORIES : [])
      .filter(s => s && !s.hidden && HREF_OK.test(s.href || '') && typeof s.lon === 'number' && typeof s.lat === 'number' && isFinite(s.lon) && isFinite(s.lat))
      .map(s => {
        const pts = (Array.isArray(s.points) ? s.points : []).filter(q => q && Number.isFinite(q.lon) && Number.isFinite(q.lat));
        const en = EN && HREF_EN_OK.test(s.href_en || '');
        return { s, dots: pts.length ? pts : [s], href: o.root + (en ? s.href_en : s.href) };
      });

    const tip = wrap.querySelector('.globe-tip');
    const label = o.label;
    const proj = d3.geoMercator();
    const path = d3.geoPath(proj, ctx);
    let W = 0, H = 0, dpr = 1;
    let active = null, hover = null, hoverProv = null;

    function size() {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      W = cvs.clientWidth || 360;
      H = cvs.clientHeight || Math.round(W * 1.25);
      cvs.width = Math.round(W * dpr); cvs.height = Math.round(H * dpr);
      proj.fitExtent([[W * 0.06, H * 0.05], [W * 0.94, H * 0.95]], kor);
    }

    function draw() {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      ctx.beginPath(); path(d3.geoGraticule().step([1, 1])()); ctx.strokeStyle = 'rgba(56,189,248,.10)'; ctx.lineWidth = .6; ctx.stroke();
      if (around) {
        ctx.beginPath(); path(around); ctx.fillStyle = 'rgba(22,38,61,.75)'; ctx.fill();
        ctx.strokeStyle = 'rgba(125,211,252,.18)'; ctx.lineWidth = .6; ctx.stroke();
      }
      for (const f of kor.features) {
        ctx.beginPath(); path(f);
        ctx.fillStyle = f === hoverProv ? 'rgba(40,72,108,.98)' : 'rgba(30,52,80,.96)'; ctx.fill();
      }
      ctx.beginPath(); path(kor); ctx.strokeStyle = 'rgba(125,211,252,.30)'; ctx.lineWidth = .6; ctx.stroke();   // 시·도 borders
      ctx.beginPath(); path({ type: 'FeatureCollection', features: kor.features.filter(f => f === hoverProv) });
      ctx.strokeStyle = 'rgba(125,211,252,.75)'; ctx.lineWidth = 1.1; ctx.stroke();

      for (const p of places) {
        const lit = p === active || p === hover;
        for (const q of p.dots) {
        const [x, y] = proj([q.lon, q.lat]);
        ctx.fillStyle = lit ? 'rgba(56,189,248,.25)' : 'rgba(245,158,11,.22)';
        ctx.beginPath(); ctx.arc(x, y, lit ? 12 : 9, 0, 7); ctx.fill();
        ctx.fillStyle = lit ? '#38bdf8' : '#f59e0b';
        ctx.beginPath(); ctx.arc(x, y, lit ? 5 : 4, 0, 7); ctx.fill();
        ctx.strokeStyle = lit ? '#e0f2fe' : 'rgba(252,211,77,.95)'; ctx.lineWidth = 1.2; ctx.stroke();
        ctx.font = `${lit ? 700 : 600} 12px 'Noto Sans KR', 'Inter', sans-serif`;
        ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(7,13,23,.85)'; 
        // neighbouring cities of one story: the western name goes to the left, so the two do not overlap
        const left = p.dots.length > 1 && q.lon === Math.min(...p.dots.map(d => d.lon));
        const lx = left ? x - 10 : x + 10;
        ctx.textAlign = left ? 'right' : 'left';
        ctx.strokeText(nameOf(q), lx, y - 8);
        ctx.fillStyle = lit ? '#ffffff' : '#fde68a'; ctx.fillText(nameOf(q), lx, y - 8);
        }
      }
    }

    function setLabel(text) { if (label) label.textContent = text; }
    const idle = () => places.length ? `${places.length} ${places.length === 1 ? 'STORY' : 'STORIES'} · ${EN ? 'KOREA CITY STORIES' : '국내 도시별 이야기'}` : (EN ? '17 PROVINCES · CITY STORIES COMING SOON' : '17 시·도 · 도시 이야기 준비 중');
    const cardEls = () => Array.from(document.querySelectorAll(o.cards));
    const linkCard = p => cardEls().forEach(el => el.classList.toggle('is-linked', !!p && el.dataset.place === p.s.slug));
    function focus(slug) {
      const p = places.find(x => x.s.slug === slug);
      if (!p) return;
      active = p; setLabel(EN ? String(nameOf(p.s)).toUpperCase() : `${p.s.name_ko} · ${String(p.s.name_en || '').toUpperCase()}`); linkCard(p); draw();
    }
    function release() { active = null; setLabel(idle()); linkCard(hover); draw(); }
    cardEls().forEach(el => {
      el.addEventListener('mouseenter', () => focus(el.dataset.place));
      el.addEventListener('focus', () => focus(el.dataset.place));
      el.addEventListener('mouseleave', release);
      el.addEventListener('blur', release);
    });

    function at(ev) {
      const b = cvs.getBoundingClientRect();
      const x = ev.clientX - b.left, y = ev.clientY - b.top;
      let best = null, bd = 14;
      for (const p of places) {
        for (const q of p.dots) {
          const [px, py] = proj([q.lon, q.lat]);
          const d = Math.hypot(px - x, py - y);
          if (d < bd) { bd = d; best = p; }
        }
      }
      const ll = proj.invert([x, y]);
      const prov = ll ? kor.features.find(f => d3.geoContains(f, ll)) || null : null;
      return { place: best, prov };
    }
    cvs.addEventListener('pointermove', ev => {
      if (ev.pointerType !== 'mouse') return;
      const { place, prov } = at(ev);
      if (place !== hover || prov !== hoverProv) { hover = place; hoverProv = prov; linkCard(place || active); draw(); }
      cvs.style.cursor = place ? 'pointer' : 'default';
      if (tip) {
        const text = place ? (EN ? `Read the ${nameOf(place.s)} story →` : `${place.s.name_ko} 이야기 읽기 →`)
          : prov ? (EN && prov.properties.name_en) || prov.properties.name_ko : '';
        tip.hidden = !text;
        if (text) {
          const b = wrap.getBoundingClientRect();
          tip.textContent = text;
          tip.style.left = `${ev.clientX - b.left + 14}px`;
          tip.style.top = `${ev.clientY - b.top + 10}px`;
        }
      }
    });
    cvs.addEventListener('pointerleave', () => { hover = null; hoverProv = null; linkCard(active); if (tip) tip.hidden = true; draw(); });
    cvs.addEventListener('click', ev => {
      const { place } = at(ev);
      if (!place || !HREF_OK.test(place.s.href || '')) return;
      if (ev.ctrlKey || ev.metaKey) window.open(place.href, '_blank'); else location.href = place.href;
    });
    addEventListener('resize', () => { size(); draw(); });

    size(); setLabel(idle()); draw();
    return { places, focus, release };
  }

  window.KoreaMap = { mount };
})();
