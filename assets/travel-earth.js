// TRAVEL P.E. — realistic earth for the globes (blog route locator + site story globe). No external image:
// land/sea come from the same world map, colours and clouds are painted by code (not satellite data).
// Master copy: templates/earth.js -> inlined in every blog page (render_blog.py), copied to site/assets/travel-earth.js.
//   const earth = TravelEarth(land, onReady);   // paints the texture in small slices, so the page never freezes
//   earth.ready                                 // false until painted (draw the plain globe meanwhile)
//   earth.render(rot, px) -> canvas px*px       // rot = d3 rotation [lambda, phi, gamma]
window.TravelEarth = (land, onReady) => {
    const TW = 1024, TH = 512, D = Math.PI / 180;
    const mk = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
    // land mask + blurred mask (blur = distance from the coast -> shallow water)
    const eq = d3.geoEquirectangular().translate([TW / 2, TH / 2]).scale(TW / (2 * Math.PI)).precision(.2);
    const m = mk(TW, TH), mc = m.getContext('2d', { willReadFrequently: true });
    mc.fillStyle = '#fff'; mc.beginPath(); d3.geoPath(eq, mc)(land); mc.fill();
    const mask = mc.getImageData(0, 0, TW, TH).data;
    const s = mk(TW / 32, TH / 32), sc = s.getContext('2d'); sc.imageSmoothingQuality = 'high'; sc.drawImage(m, 0, 0, s.width, s.height);
    const b = mk(TW, TH), bc = b.getContext('2d', { willReadFrequently: true }); bc.imageSmoothingQuality = 'high'; bc.drawImage(s, 0, 0, TW, TH);
    const near = bc.getImageData(0, 0, TW, TH).data;
    // value noise on the sphere (3D, so there is no seam at 180 degrees)
    const P = new Uint8Array(512); { let q = 11; for (let i = 0; i < 256; i++) { q = (q * 16807) % 2147483647; P[i] = P[i + 256] = q & 255; } }
    const f = t => t * t * (3 - 2 * t), mix = (a, c, t) => a + (c - a) * t;
    const vn = (x, y, z) => {
      const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), u = f(x - X), v = f(y - Y), w = f(z - Z);
      const h = (i, j, k) => P[P[P[(X + i) & 255] + ((Y + j) & 255)] + ((Z + k) & 255)] / 255;
      return mix(mix(mix(h(0,0,0), h(1,0,0), u), mix(h(0,1,0), h(1,1,0), u), v), mix(mix(h(0,0,1), h(1,0,1), u), mix(h(0,1,1), h(1,1,1), u), v), w);
    };
    const fbm = (x, y, z, o) => { let a = .5, r = 0, n = 0; for (let i = 0; i < o; i++) { r += a * vn(x, y, z); n += a; a *= .5; x *= 2.03; y *= 2.03; z *= 2.03; } return r / n; };
    // [lon, lat, half-width, half-height, strength]
    const DRY = [[0,23,20,8,1],[22,23,16,8,1],[46,23,11,9,1],[57,32,10,6,.8],[63,42,12,6,.7],[84,39,9,4,.9],[105,43,12,5,.8],[71,27,5,5,.7],[133,-25,15,8,.95],[20,-24,7,7,.7],[-111,32,8,8,.7],[-69,-23,3,8,.9],[-69,-44,4,8,.6],[45,7,6,6,.6]];
    const HIGH = [[88,32,13,5,1],[74,37,6,4,.9],[-71,-20,3,13,.8],[-77,-6,3,9,.6],[-72,-40,2,10,.7],[-113,46,6,10,.6],[-125,56,8,7,.6],[10,46.5,5,1.4,.9],[44,42.5,5,1.3,.8],[36,31,1.5,3,.15],[40,39,6,2.5,.5],[38,9,4,5,.5],[100,50,14,4,.4]];
    const blob = (L, lon, lat) => { let r = 0; for (const [x, y, w, h, k] of L) { const v = k * Math.exp(-(((lon - x) / w) ** 2 + ((lat - y) / h) ** 2)); if (v > r) r = v; } return r; };
    const ss = (a, c, x) => { x = Math.max(0, Math.min(1, (x - a) / (c - a))); return x * x * (3 - 2 * x); };
    const tex = new Uint8Array(TW * TH * 4), cloud = new Uint8Array(TW * TH);
    const row = j => {
      let i = j * TW;
      const lat = 90 - (j + .5) / TH * 180, cl = Math.cos(lat * D), y = Math.sin(lat * D), al = Math.abs(lat);
      for (let k = 0; k < TW; k++, i++) {
        const lon = (k + .5) / TW * 360 - 180, x = cl * Math.cos(lon * D), z = cl * Math.sin(lon * D);
        const n = fbm(x * 7 + 9, y * 7 + 9, z * 7 + 9, 4), fine = fbm(x * 30 + 40, y * 30 + 40, z * 30 + 40, 3);
        const l = mask[i * 4 + 3] / 255, sh = near[i * 4 + 3] / 255;
        // ocean
        const shallow = ss(.15, 1, sh) * .6;
        let r = mix(8, 34, shallow) + n * 6, g = mix(34, 96, shallow) + n * 10, u = mix(78, 128, shallow) + n * 14;
        { const sea = ss(76, 86, lat + n * 8); r = mix(r, 214, sea); g = mix(g, 226, sea); u = mix(u, 236, sea); }
        if (l > 0) {
          const dry = ss(.22, .7, blob(DRY, lon, lat) + (n - .5) * .5), high = blob(HIGH, lon, lat), wet = Math.exp(-((lat / 13) ** 2));
          let R1 = mix(98, 42, wet), G1 = mix(112, 82, wet), B1 = mix(62, 38, wet);                                   // grassland -> rainforest
          const bor = ss(44, 58, lat); R1 = mix(R1, 62, bor); G1 = mix(G1, 80, bor); B1 = mix(B1, 50, bor);            // boreal forest
          const tun = ss(62, 72, al); R1 = mix(R1, 138, tun); G1 = mix(G1, 134, tun); B1 = mix(B1, 116, tun);          // tundra
          R1 = mix(R1, 206, dry); G1 = mix(G1, 172, dry); B1 = mix(B1, 118, dry);
          const hi2 = ss(.25, .8, high + (fine - .5) * .5) * .8; R1 = mix(R1, 142, hi2); G1 = mix(G1, 122, hi2); B1 = mix(B1, 98, hi2);
          const green = lon > -58 && lon < -18 && lat > 60 ? 1 : 0;
          const ice = Math.max(ss(74, 80, lat + n * 6), ss(62, 68, -lat), green * ss(60, 66, lat + n * 4), ss(.55, .95, high * ss(.45, .7, fine) * 1.4));
          R1 = mix(R1, 236, ice); G1 = mix(G1, 241, ice); B1 = mix(B1, 246, ice);
          const e = fbm(x * 30 + 40.05, y * 30 + 40.05, z * 30 + 40, 3), relief = 1 + (fine - e) * (3 + high * 9) + (n - .5) * .35;
          r = mix(r, R1 * relief, l); g = mix(g, G1 * relief, l); u = mix(u, B1 * relief, l);
        }
        const q = i * 4; tex[q] = Math.max(0, Math.min(255, r)); tex[q + 1] = Math.max(0, Math.min(255, g)); tex[q + 2] = Math.max(0, Math.min(255, u)); tex[q + 3] = l * 255;
        // clouds: warped noise, thinner over the dry belts, thicker at the equator and in the westerlies
        const wp = fbm(x * 3 + 5, y * 3 + 5, z * 3 + 5, 3) * 1.6, c = fbm(x * 4 + wp, y * 9 + wp, z * 4 + 20, 5);
        const belt = .06 * Math.exp(-(((lat - 4) / 8) ** 2)) + .09 * Math.exp(-(((al - 55) / 14) ** 2)) - .08 * Math.exp(-(((al - 24) / 9) ** 2));
        cloud[i] = 255 * ss(.56, .78, c + belt);
      }
    };
    // per-frame projection (inverse orthographic, sun fixed relative to the viewer)
    let S = 0, cv, cc, img, geo;
    function prepare(px) {
      S = px; cv = mk(px, px); cc = cv.getContext('2d'); img = cc.createImageData(px, px); geo = [];
      const L = [-.62, .42, .66], r = px / 2;
      const H = [L[0], L[1], L[2] + 1], hl = Math.hypot(...H);
      for (let j = 0; j < px; j++) for (let i = 0; i < px; i++) {
        const x = (i + .5 - r) / r, y = (r - j - .5) / r, d = x * x + y * y; if (d >= 1) continue;
        const z = Math.sqrt(1 - d), lam = x * L[0] + y * L[1] + z * L[2];
        const day = ss(-.12, .75, lam), rim = Math.pow(1 - z, 3), spec = Math.pow(Math.max(0, (x * H[0] + y * H[1] + z * H[2]) / hl), 46);
        geo.push(j * px + i, x, y, z, day, rim, spec, Math.min(1, (1 - Math.sqrt(d)) * r));
      }
      geo = new Float32Array(geo);
    }
    function render(rot, px) {
      if (px !== S) prepare(px);
      const o = img.data, lam0 = -rot[0] * D, ph = -rot[1] * D, sp = Math.sin(ph), cp = Math.cos(ph), ga = (rot[2] || 0) * D, sg = Math.sin(ga), cg = Math.cos(ga), kx = TW / (2 * Math.PI), ky = TH / Math.PI;
      const amb = .10, cloudK = .55, drift = lam0 * .04;
      for (let a = 0; a < geo.length; a += 8) {
        const vx = geo[a + 1], vy = geo[a + 2], z = geo[a + 3], x = vx * cg + vy * sg, y = vy * cg - vx * sg;
        const la = Math.asin(Math.max(-1, Math.min(1, y * cp + z * sp))), lo = lam0 + Math.atan2(x, z * cp - y * sp);
        let u = (lo + Math.PI) * kx - .5, v = Math.max(0, Math.min(TH - 1.001, (Math.PI / 2 - la) * ky - .5));
        u = ((u % TW) + TW) % TW; const u0 = u | 0, v0 = v | 0, fu = u - u0, fv = v - v0, u1 = (u0 + 1) % TW;
        const p = v0 * TW + u0, q = v0 * TW + u1, p2 = p + TW, q2 = q + TW, A = (1 - fu) * (1 - fv), B = fu * (1 - fv), C = (1 - fu) * fv, E = fu * fv;
        const s4 = c => tex[p * 4 + c] * A + tex[q * 4 + c] * B + tex[p2 * 4 + c] * C + tex[q2 * 4 + c] * E;
        const ld = s4(3) / 255, cu = ((u0 + ((drift * kx) | 0)) % TW + TW) % TW, cu1 = (cu + 1) % TW;
        const cd = (cloud[v0 * TW + cu] * A + cloud[v0 * TW + cu1] * B + cloud[(v0 + 1) * TW + cu] * C + cloud[(v0 + 1) * TW + cu1] * E) / 255 * cloudK;
        const day = geo[a + 4], lit = amb + (1.12 - amb) * day, rim = geo[a + 5], sp1 = geo[a + 6] * (1 - ld) * (1 - cd) * 120 * day;
        let r = s4(0), g = s4(1), b = s4(2);
        const gr = r * .3 + g * .59 + b * .11; r = (r * .8 + gr * .2) * .84; g = (g * .8 + gr * .2) * .86; b = (b * .8 + gr * .2) * .98 + 6;   // toned down to sit on the navy panel
        r += (244 - r) * cd; g += (247 - g) * cd; b += (250 - b) * cd;
        const hz = rim * (.25 + .75 * day);
        const t = geo[a] * 4;
        o[t] = r * lit + sp1 + 70 * hz; o[t + 1] = g * lit + sp1 * .95 + 150 * hz + 3; o[t + 2] = b * lit + sp1 * .85 + 235 * hz + 9; o[t + 3] = 255 * geo[a + 7];
      }
      cc.putImageData(img, 0, 0); return cv;
    }
    const api = { ready: false, render };
    let j = 0;
    (function slice() {
      const t = performance.now();
      while (j < TH && performance.now() - t < 14) row(j++);
      if (j < TH) setTimeout(slice, 0);
      else { api.ready = true; if (onReady) onReady(); }
    })();
    return api;
};
