// TRAVEL P.E. — story globe, shared by travel.html (hub hero) and travel/world/index.html (country list).
// Countries with a story (travel/stories.js) are orange; hover = sky + tooltip; click one to open its story.
// Works from file:// (no fetch): d3, topojson, WORLD_110M and TRAVEL_STORIES come from <script> tags.
//
//   TravelGlobe.mount(wrap, { root: '../../', mode: 'world', label: el })
//     wrap  = element holding a <canvas> (+ optional .globe-tip)
//     root  = path from the page back to the site root ('' for travel.html); story hrefs in stories.js are root-relative
//     mode  = 'hub'   → very slow continuous spin (spinDegPerSec, default 1.6°/s ≈ one turn in 3¾ min), slight tilt,
//                       spin resumes a few seconds after a drag
//             'world' → faster idle spin until the first interaction; hovering/focusing a [data-story] card turns
//                       the globe to that country
//   returns { pins, focus(slug), release(), emphasize(on), destroy() } or null (no canvas / libraries missing → wrap gets .globe-off)
(() => {
  const HREF_OK = /^travel\/world\/[a-z0-9_]+\/index\.html$/;   // only links publish.py makes (root-relative)
  const iso3 = x => String(x).padStart(3, '0');
  // English mode (assets/i18n.js): country names, labels and links to the English edition (stories.js href_en)
  const EN = !!(window.TPE_I18N && window.TPE_I18N.en);
  const nameOf = s => (EN && s.name_en) || s.name_ko || '';
  const SEOUL = [126.98, 37.57];
  const clampLat = v => Math.max(-60, Math.min(60, v));
  const easeInOut = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

  function mount(wrap, opts) {
    if (!wrap) return null;
    const o = Object.assign({ root: '', mode: 'world', spinDegPerSec: null, label: null, cards: '[data-story]', resumeMs: 4000 }, opts || {});
    const hub = o.mode === 'hub';
    const cvs = wrap.querySelector('canvas');
    const topo = window.WORLD_110M;
    const ctx = cvs && cvs.getContext ? cvs.getContext('2d') : null;
    if (!ctx || !window.d3 || !window.topojson || !topo) { wrap.classList.add('globe-off'); return null; }

    const obj = topo.objects.countries;
    const features = topojson.feature(topo, obj).features;
    const land = topojson.merge(topo, obj.geometries);
    const borders = topojson.mesh(topo, obj, (a, b) => a !== b);
    const grat = d3.geoGraticule10();
    const earth = window.TravelEarth ? TravelEarth(land, () => fadeIn()) : null;   // plain globe if missing or failed
    const alpha = () => earth.alpha ? earth.alpha() : earth.ready ? 1 : 0;
    function fadeIn() { if (gone) return; if (!raf) draw(); if (earth.ready && alpha() < 1) requestAnimationFrame(fadeIn); }
    const byIso = new Map(features.map(f => [iso3(f.id), f]));
    const pins = (Array.isArray(window.TRAVEL_STORIES) ? window.TRAVEL_STORIES : []).map(s => {
      if (!s || s.hidden || !HREF_OK.test(s.href || '')) return null;
      const f = s.iso_num != null ? byIso.get(iso3(s.iso_num)) || null : null;
      const c = s.center || (f ? d3.geoCentroid(f) : null);
      const en = EN && /^travel\/world\/[a-z0-9_]+\/index\.en\.html$/.test(s.href_en || '');
      return c ? { s, f, c, href: o.root + (en ? s.href_en : s.href) } : null;
    }).filter(Boolean);

    const tip = wrap.querySelector('.globe-tip');
    const label = o.label;
    const proj = d3.geoOrthographic().clipAngle(90).precision(0.4);
    const path = d3.geoPath(proj, ctx);
    const reduce = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
    const speed = (o.spinDegPerSec != null ? o.spinDegPerSec : hub ? 1.6 : 6) / 1000;   // degrees per ms
    const TILT = hub ? -14 : 0;                // axial tilt (view roll) for the hub hero
    const aim = c => [-c[0], -clampLat(c[1]) * 0.85, TILT];
    const visible = pt => d3.geoDistance(pt, [-rot[0], -rot[1]]) < Math.PI / 2 - 0.02;

    let W = 0, R = 0, dpr = 1, gone = false;
    let rot = hub ? [-50, -22, TILT] : aim(SEOUL);   // hub starts over Europe/West Asia, drifting west to the Americas
    let spinning = !reduce;          // hub: always (after a pause); world: until the first interaction
    let onScreen = true, pageVisible = !document.hidden, tween = null, raf = 0, last = 0, resumeT = 0;
    let active = null;               // pin focused from a card (stays after leaving)
    let hover = null;                // pin under the pointer
    let emph = false;                // hub: category card hovered → all story countries glow
    let spot = null;                 // hub: a place that is not a story (e.g. 대한민국) {c, name, f}

    function size() {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      W = cvs.clientWidth || 360;
      cvs.width = cvs.height = Math.round(W * dpr);
      R = W * 0.45;
    }

    function draw() {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, W);
      proj.rotate(rot).translate([W / 2, W / 2]).scale(R);
      let g = ctx.createRadialGradient(W / 2, W / 2, R * .96, W / 2, W / 2, R * 1.1);
      g.addColorStop(0, 'rgba(96,170,255,.40)'); g.addColorStop(1, 'rgba(56,189,248,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(W / 2, W / 2, R * 1.1, 0, 7); ctx.fill();
      const plain = !earth || earth.failed;
      if (!plain) {   // dark disc; the earth and the pins fade in over it
        g = ctx.createRadialGradient(W / 2 - R * .35, W / 2 - R * .4, R * .1, W / 2, W / 2, R);
        g.addColorStop(0, '#13243b'); g.addColorStop(.6, '#0b1626'); g.addColorStop(1, '#070d17');
        ctx.beginPath(); path({ type: 'Sphere' }); ctx.fillStyle = g; ctx.fill();
        ctx.globalAlpha = alpha();
      }
      if (earth && earth.ready) {   // realistic earth (assets/travel-earth.js); size capped so the endless spin stays light
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(earth.render(rot, Math.min(640, Math.round(R * 2 * Math.min(dpr, 1.5)))), W / 2 - R, W / 2 - R, R * 2, R * 2);
        ctx.beginPath(); path(borders); ctx.strokeStyle = 'rgba(255,255,255,.18)'; ctx.lineWidth = .5; ctx.stroke();
      } else if (plain) {
        g = ctx.createRadialGradient(W / 2 - R * .35, W / 2 - R * .4, R * .1, W / 2, W / 2, R);
        g.addColorStop(0, '#1b3352'); g.addColorStop(.6, '#0e1c30'); g.addColorStop(1, '#070d17');
        ctx.beginPath(); path({ type: 'Sphere' }); ctx.fillStyle = g; ctx.fill();
        ctx.beginPath(); path(grat); ctx.strokeStyle = 'rgba(56,189,248,.13)'; ctx.lineWidth = .6; ctx.stroke();
        ctx.beginPath(); path(land); ctx.fillStyle = 'rgba(30,52,80,.96)'; ctx.fill();
        ctx.strokeStyle = 'rgba(125,211,252,.55)'; ctx.lineWidth = .8; ctx.stroke();
        ctx.beginPath(); path(borders); ctx.strokeStyle = 'rgba(125,211,252,.18)'; ctx.lineWidth = .5; ctx.stroke();
      }

      for (const p of pins) {
        const lit = p === active || p === hover;
        if (p.f) {
          ctx.beginPath(); path(p.f);
          ctx.fillStyle = lit ? 'rgba(56,189,248,.80)' : emph ? 'rgba(251,191,36,.92)' : 'rgba(245,158,11,.72)'; ctx.fill();
          ctx.strokeStyle = lit ? '#e0f2fe' : 'rgba(252,211,77,.95)'; ctx.lineWidth = emph && !lit ? 1.8 : 1.1; ctx.stroke();
        }
        if (!visible(p.c)) continue;
        const [x, y] = proj(p.c);
        if (emph && !lit) {
          ctx.strokeStyle = 'rgba(251,191,36,.75)'; ctx.lineWidth = 1.2;
          ctx.beginPath(); ctx.arc(x, y, 9, 0, 7); ctx.stroke();
        }
        ctx.fillStyle = lit ? '#e0f2fe' : '#fbbf24';
        ctx.beginPath(); ctx.arc(x, y, lit ? 3.6 : 2.6, 0, 7); ctx.fill();
        if (lit) {
          ctx.strokeStyle = 'rgba(248,250,252,.9)'; ctx.lineWidth = 1;
          const s = 11;
          for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
            ctx.beginPath(); ctx.moveTo(x + dx * s, y + dy * (s - 5)); ctx.lineTo(x + dx * s, y + dy * s); ctx.lineTo(x + dx * (s - 5), y + dy * s); ctx.stroke();
          }
        }
        ctx.font = `${lit ? 700 : 600} 12px 'Noto Sans KR', 'Inter', sans-serif`;
        ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(7,13,23,.85)'; ctx.strokeText(nameOf(p.s), x + 8, y - 8);
        ctx.fillStyle = lit ? '#ffffff' : '#fde68a'; ctx.fillText(nameOf(p.s), x + 8, y - 8);
      }
      if (spot) {
        if (spot.f) {
          ctx.beginPath(); path(spot.f); ctx.fillStyle = 'rgba(56,189,248,.92)'; ctx.fill();
          ctx.strokeStyle = '#e0f2fe'; ctx.lineWidth = 1.1; ctx.stroke();
        }
        if (visible(spot.c)) {
          const [x, y] = proj(spot.c);
          ctx.fillStyle = '#e0f2fe'; ctx.beginPath(); ctx.arc(x, y, 3.6, 0, 7); ctx.fill();
          ctx.strokeStyle = 'rgba(248,250,252,.9)'; ctx.lineWidth = 1;
          const s = 11;
          for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
            ctx.beginPath(); ctx.moveTo(x + dx * s, y + dy * (s - 5)); ctx.lineTo(x + dx * s, y + dy * s); ctx.lineTo(x + dx * (s - 5), y + dy * s); ctx.stroke();
          }
          ctx.font = "700 12px 'Noto Sans KR', 'Inter', sans-serif";
          ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(7,13,23,.85)'; ctx.strokeText(spot.name, x + 8, y - 8);
          ctx.fillStyle = '#ffffff'; ctx.fillText(spot.name, x + 8, y - 8);
        }
      }
      ctx.globalAlpha = 1;
      ctx.beginPath(); path({ type: 'Sphere' }); ctx.strokeStyle = 'rgba(125,211,252,.35)'; ctx.lineWidth = 1; ctx.stroke();
    }

    const running = () => tween || (spinning && onScreen && pageVisible);
    function frame(now) {
      raf = 0;
      if (hub && !tween && last && now - last < 30) { raf = requestAnimationFrame(frame); return; }
      const dt = last ? Math.min(64, now - last) : 16; last = now;
      if (tween) {
        const k = Math.min(1, (now - tween.t0) / tween.ms), e = easeInOut(k);
        rot = [tween.from[0] + tween.d[0] * e, tween.from[1] + tween.d[1] * e, TILT];
        if (k >= 1) tween = null;
      } else if (spinning) {
        rot = [(rot[0] + dt * speed) % 360, rot[1], TILT];
      }
      draw();
      if (running()) raf = requestAnimationFrame(frame);
      else last = 0;
    }
    const kick = () => { if (!raf && running()) raf = requestAnimationFrame(frame); };

    function pauseSpin() {
      spinning = false;
      clearTimeout(resumeT);
      if (hub && !reduce) resumeT = setTimeout(() => { if (!drag && !active) { spinning = true; kick(); } }, o.resumeMs);
    }

    function turnTo(p) {
      pauseSpin();
      const to = aim(p.c);
      if (reduce) { tween = null; rot = to; draw(); return; }
      const dl = ((to[0] - rot[0]) % 360 + 540) % 360 - 180;     // shortest way round
      tween = { from: rot.slice(), d: [dl, to[1] - rot[1]], t0: performance.now(), ms: 900 };
      kick();
    }

    function setLabel(p) {
      if (!label) return;
      const text = p ? (EN ? String(p.s.name_en || p.s.name_ko).toUpperCase() : `${p.s.name_ko} · ${String(p.s.name_en || '').toUpperCase()}`)
        : hub ? `${pins.length} COUNTRIES` : `${pins.length} COUNTRIES · ${EN ? 'WORLD STORIES' : '해외 나라별 이야기'}`;
      label.textContent = hub ? `STORY GLOBE · ${text}` : text;
    }

    const cardEls = () => Array.from(document.querySelectorAll(o.cards));
    function linkCard(p) {
      cardEls().forEach(el => el.classList.toggle('is-linked', !!p && el.dataset.story === p.s.slug));
    }

    // world mode: cards (rendered from stories.js before mount) turn the globe
    const focus = slug => {
      const p = pins.find(x => x.s.slug === slug);
      if (!p) return;
      spot = null; active = p; setLabel(p); linkCard(p); turnTo(p);
    };
    // turn to any place (not a story): [lon, lat], a label, and optionally its ISO number to light the country
    const lookAt = (c, name, iso) => {
      if (!Array.isArray(c) || !isFinite(c[0]) || !isFinite(c[1])) return;
      active = null; linkCard(null);
      spot = { c, name: String(name || ''), f: iso != null ? byIso.get(iso3(iso)) || null : null };
      if (label) label.textContent = hub ? `STORY GLOBE · ${spot.name}` : spot.name;
      turnTo(spot);
    };
    if (!hub) cardEls().forEach(el => {
      const go = () => focus(el.dataset.story);
      el.addEventListener('mouseenter', go);
      el.addEventListener('focus', go);
    });

    // pointer on the globe: drag to turn, hover/click a coloured country
    function pinAt(ev) {
      const b = cvs.getBoundingClientRect();
      const pt = proj.invert([ev.clientX - b.left, ev.clientY - b.top]);
      if (!pt || !visible(pt)) return null;
      return pins.find(p => p.f && d3.geoContains(p.f, pt))
        || pins.find(p => d3.geoDistance(p.c, pt) < 0.06) || null;
    }
    function hideTip() { if (tip) tip.hidden = true; }
    let drag = null;
    cvs.addEventListener('pointerdown', ev => {
      if (ev.button !== 0) return;          // left button / touch / pen only
      drag = { x: ev.clientX, y: ev.clientY, rot: rot.slice(), moved: false };
      spinning = false; tween = null; clearTimeout(resumeT);
      if (cvs.setPointerCapture) cvs.setPointerCapture(ev.pointerId);
    });
    cvs.addEventListener('pointermove', ev => {
      if (drag) {
        const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
        if (drag.moved) {
          const k = 90 / R;
          rot = [drag.rot[0] + dx * k, Math.max(-70, Math.min(70, drag.rot[1] - dy * k)), TILT];
          draw();
          return;
        }
      }
      if (ev.pointerType !== 'mouse') return;   // hover tooltip only for a mouse
      const p = pinAt(ev);
      if (p !== hover) { hover = p; linkCard(p || active); draw(); }
      cvs.style.cursor = p ? 'pointer' : 'grab';
      if (tip) {
        tip.hidden = !p;
        if (p) {
          const b = wrap.getBoundingClientRect();
          tip.textContent = EN ? `Read the ${nameOf(p.s)} story →` : `${p.s.name_ko} 이야기 읽기 →`;
          tip.style.left = `${ev.clientX - b.left + 14}px`;
          tip.style.top = `${ev.clientY - b.top + 10}px`;
        }
      }
    });
    cvs.addEventListener('pointerup', ev => {
      const d = drag; drag = null;
      if (d) pauseSpin();
      if (d && d.moved) return;
      const p = pinAt(ev);
      if (!d || !p || !HREF_OK.test(p.s.href || '')) return;
      if (ev.ctrlKey || ev.metaKey) window.open(p.href, '_blank'); else location.href = p.href;
    });
    cvs.addEventListener('pointercancel', () => {   // touch scroll that started on the globe
      drag = null; hover = null; hideTip(); linkCard(active); pauseSpin(); draw();
    });
    cvs.addEventListener('pointerleave', () => {
      if (drag) return;
      hover = null; linkCard(active); hideTip(); draw();
    });

    let io = null;
    if (window.IntersectionObserver) {
      io = new IntersectionObserver(es => {
        onScreen = es[es.length - 1].isIntersecting;
        kick();
      });
      io.observe(wrap);
    }
    const onVis = () => { pageVisible = !document.hidden; kick(); };
    const onResize = () => { size(); draw(); };
    document.addEventListener('visibilitychange', onVis);
    addEventListener('resize', onResize);

    size(); setLabel(null); draw(); kick();

    return {
      pins,
      focus,
      lookAt,
      release() { active = null; spot = null; setLabel(null); linkCard(hover); if (hub) pauseSpin(); if (!raf) draw(); },
      emphasize(on) { emph = !!on; if (!raf) draw(); },
      destroy() {
        gone = true;
        if (raf) cancelAnimationFrame(raf);
        raf = 0; spinning = false; clearTimeout(resumeT);
        if (io) io.disconnect();
        document.removeEventListener('visibilitychange', onVis);
        removeEventListener('resize', onResize);
      },
    };
  }

  window.TravelGlobe = { mount };
})();
