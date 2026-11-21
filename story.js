// Scroll story: one orthographic globe whose camera follows a timeline of scroll positions (in screens),
// with the cards, spirals, flight and contact boxes placed from the same clock. Colours come from the CSS tokens.
(() => {
  const D = Math.PI / 180, RE = 6371, MU = 398600.4418;
  const cv = document.getElementById('globe'), ctx = cv.getContext('2d');
  const $ = id => document.getElementById(id);
  const root = document.documentElement;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const lerp = (a, b, t) => a + (b - a) * t;
  const lerpAng = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
  const back = t => { const c = 1.6; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; };   // ease out with a small overshoot
  const unit = (la, lo) => [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];

  // land: [lat*100, lon*100, flag], flag 1 India, 2 Germany. India and Germany sit on a 5x finer grid; every 5th row
  // and column of it ("core") is drawn at any zoom, the rest ("extra") fades in as the camera closes in
  const L = window.LAND || [], dots = [0, 1, 2].map(() => ({ core: [], extra: [] }));
  const fineBoxes = [[4, 38, 64, 100], [44, 59, -2, 22]];
  for (let i = 0; i < L.length; i += 3) {
    const la = L[i] / 100, lo = L[i + 1] / 100, b = fineBoxes.find(([a, z, c, d]) => la >= a - 1e-6 && la <= z && lo >= c && lo <= d);
    let core = true;
    if (b) { const ki = Math.round((la - b[0]) / 0.32), st = 0.32 / Math.cos(la * D), kj = Math.round((lo - b[2]) / st); core = ki % 5 === 0 && kj % 5 === 0; }
    dots[L[i + 2]][core ? 'core' : 'extra'].push(unit(la * D, lo * D));
  }
  const PUNE = unit(18.52 * D, 73.86 * D), BREMEN = unit(53.08 * D, 8.80 * D);

  // orbit (same model as the first version): circular 575 km sun-synchronous, J2 RAAN drift
  const A = RE + 575, INC = 97.7 * D, N = Math.sqrt(MU / A ** 3), EPOCH = Date.UTC(2026, 0, 1);
  const gmst = t => ((280.46061837 + 360.98564736629 * ((t / 86400000 + 2440587.5) - 2451545)) % 360) * D;
  function sat(t) {
    const s = (t - EPOCH) / 1000, u = N * s, O = 40 * D + 0.9856 * D / 86400 * s - gmst(t);
    const cu = Math.cos(u), su = Math.sin(u), cO = Math.cos(O), sO = Math.sin(O), ci = Math.cos(INC), si = Math.sin(INC);
    return [cO * cu - sO * su * ci, sO * cu + cO * su * ci, su * si];
  }

  // colours of the active draft
  let col = {};
  const hex = h => { h = h.trim().replace('#', ''); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); };
  function readColours() {
    const cs = getComputedStyle(root), v = n => cs.getPropertyValue(n).trim();
    col = { surf: v('--globe-surface'), dot: v('--globe-dot'), glow: v('--globe-glow'), orbit: v('--globe-orbit') };
    col.dotRGB = hex(col.dot); col.glowRGB = hex(col.glow);
  }
  const mix = k => `rgb(${col.dotRGB.map((c, i) => Math.round(lerp(c, col.glowRGB[i], k))).join(',')})`;

  // camera
  let W = 0, H = 0, dpr = 1, wide = true, cam = { lam: 0, phi: 0, R: 1, cx: 0, cy: 0 };
  const view = v => {
    const cl = Math.cos(-cam.lam), sl = Math.sin(-cam.lam), cp = Math.cos(cam.phi), sp = Math.sin(cam.phi);
    const x1 = v[0] * cl - v[1] * sl, y1 = v[0] * sl + v[1] * cl, z1 = v[2];
    return [y1, z1 * cp - x1 * sp, x1 * cp + z1 * sp];
  };
  const proj = (v, k = 1) => { const p = view(v); return [cam.cx + p[0] * cam.R * k, cam.cy - p[1] * cam.R * k, p[2], Math.hypot(p[0], p[1]) * k > 1]; };

  function poses(t) {
    const m = Math.min(W, H), auto = 0.6 + t * 0.00012;
    return {
      intro: { lam: auto, phi: 0.3, R: m * (wide ? 0.33 : 0.4), cx: W / 2, cy: H * (wide ? 0.42 : 0.4) },
      india: { lam: 79 * D, phi: 21 * D, R: m * (wide ? 1.9 : 1.75), cx: W * (wide ? 0.32 : 0.5), cy: H * (wide ? 0.52 : 0.33) },
      spiralIN: { lam: 79 * D, phi: 21 * D, R: m * 0.55, cx: W / 2, cy: H / 2 },
      germany: { lam: 10 * D, phi: 51 * D, R: m * (wide ? 3.6 : 3.2), cx: W * (wide ? 0.27 : 0.5), cy: H * (wide ? 0.5 : 0.31) },
      spiralDE: { lam: 10 * D, phi: 51 * D, R: m * 0.55, cx: W / 2, cy: H / 2 },
      end: { lam: auto, phi: 0.35, R: m * 0.42, cx: W / 2, cy: H / 2 }
    };
  }
  // the timeline, in screens of scroll: camera legs [start, end, from, to]
  const legs = [[0.6, 2.0, 'intro', 'india'], [5.3, 6.0, 'india', 'spiralIN'], [7.5, 9.0, 'spiralIN', 'germany'], [13.3, 14, 'germany', 'spiralDE'], [15.5, 16.3, 'spiralDE', 'end']];
  const FINALE = 16.15;
  function camAt(s, t) {
    const P = poses(t);
    let pose = P.intro;
    for (const [a, b, f, to] of legs) {
      if (s < a) break;
      const k = smooth(a, b, s), F = P[f], T = P[to];
      pose = { lam: lerpAng(F.lam, T.lam, k), phi: lerp(F.phi, T.phi, k), R: Math.exp(lerp(Math.log(F.R), Math.log(T.R), k)), cx: lerp(F.cx, T.cx, k), cy: lerp(F.cy, T.cy, k) };
    }
    return pose;
  }

  function size() {
    dpr = Math.min(2, devicePixelRatio || 1); W = innerWidth; H = innerHeight; wide = W > 860;
    cv.width = W * dpr; cv.height = H * dpr;
    measure();
  }

  // cards: final positions measured with transforms cleared, so each can pop out of its city
  const decks = [{ el: $('deckIN'), city: PUNE, start: 2.2, step: 0.9, end: 5.4 }, { el: $('deckDE'), city: BREMEN, start: 9.1, step: 0.9, end: 13.4 }];
  decks.forEach(d => { d.cards = [...d.el.querySelectorAll('.card')]; });
  const chipSets = [{ el: $('chipsIN'), start: 2.4, end: 5.4 }, { el: $('chipsDE'), start: 9.2, end: 13.5, pos: 'de' }];
  chipSets.forEach(cs => { cs.items = [...cs.el.children]; });
  const chipPos = {
    wide: [[0.08, 0.42], [0.34, 0.2], [0.03, 0.6], [0.33, 0.8], [0.1, 0.88], [0.42, 0.34]],
    narrow: [[0.04, 0.3], [0.45, 0.25], [0.06, 0.43], [0.4, 0.5], [0.08, 0.57], [0.5, 0.36]],
    de: [[0.02, 0.3], [0.1, 0.42], [0.02, 0.56], [0.1, 0.68], [0.02, 0.8], [0.1, 0.9]]
  };
  const spirals = [{ el: $('spiralIN'), from: 5.5, to: 7.6 }, { el: $('spiralDE'), from: 13.6, to: 15.6 }];
  spirals.forEach(sp => { sp.items = [...sp.el.querySelectorAll('.sc')]; });
  const boxes = [...$('grid').children];

  function measure() {
    // the Bremen block shrinks to fit short screens, between the top bar and the draft switcher
    const de = decks[1]; de.scale = 1; de.el.style.transform = '';
    if (wide) { de.scale = Math.min(1, (H - 84 - 80) / de.el.offsetHeight); de.el.style.transformOrigin = 'top right'; de.el.style.transform = `scale(${de.scale})`; }
    decks.forEach(d => d.cards.forEach(c => { c.style.transform = 'none'; const r = c.getBoundingClientRect(); c.home = [r.left + r.width / 2, r.top + r.height / 2]; }));
    chipSets.forEach(cs => cs.items.forEach(ch => { ch.w = ch.offsetWidth; }));
    spirals.forEach(sp => sp.items.forEach(el => { el.w = el.offsetWidth; el.h = el.offsetHeight; }));
  }

  let sm = 0, last = performance.now();
  const T0 = Date.now();
  function frame(now) {
    const dt = now - last; last = now;
    const s = scrollY / H;
    sm = reduced ? s : sm + (s - sm) * Math.min(1, dt / 90);
    cam = camAt(sm, now);

    const spiralVis = sp => smooth(sp.from, sp.from + 0.4, sm) * (1 - smooth(sp.to - 0.2, sp.to + 0.2, sm));
    const sv1 = spiralVis(spirals[0]), sv2 = spiralVis(spirals[1]);

    // canvas
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const dim = 1 - 0.7 * Math.max(sv1, sv2) - 0.55 * smooth(FINALE - 0.05, FINALE + 0.85, sm);
    const orbitA = (1 - smooth(0.5, 1.3, sm)) + smooth(15.7, 16.5, sm);
    const glowIN = smooth(1.2, 2.0, sm) * (1 - smooth(7.5, 8.6, sm));
    const glowDE = smooth(8.2, 9.0, sm) * (1 - smooth(15.5, 16.3, sm));
    const T = 2 * Math.PI / N * 1000, simT = T0 + (Date.now() - T0) * (reduced ? 1 : 60);   // real time, 60x faster since load
    if (orbitA > 0.01) drawOrbit(simT, T, false, orbitA * dim);
    ctx.globalAlpha = dim;
    ctx.beginPath(); ctx.arc(cam.cx, cam.cy, cam.R, 0, 7); ctx.fillStyle = col.surf; ctx.fill();
    ctx.strokeStyle = col.dot; ctx.globalAlpha = 0.3 * dim; ctx.lineWidth = 1; ctx.stroke();
    const ds = clamp(cam.R * 0.0026, 1.3, 4.4), extraA = smooth(0.75, 1.5, cam.R / Math.min(W, H));
    const draw1 = (set, c, a) => {
      ctx.fillStyle = c;
      for (const v of set) {
        const p = view(v); if (p[2] <= 0.02) continue;
        const x = cam.cx + p[0] * cam.R, y = cam.cy - p[1] * cam.R;
        if (x < -6 || y < -6 || x > W + 6 || y > H + 6) continue;
        ctx.globalAlpha = (0.2 + 0.6 * p[2]) * a * dim;
        ctx.fillRect(x - ds / 2, y - ds / 2, ds, ds);
      }
    };
    const drawSet = (sets, c) => { draw1(sets.core, c, 1); if (extraA > 0.01) draw1(sets.extra, c, extraA); };
    drawSet(dots[0], col.dot);
    drawSet(dots[1], mix(glowIN));
    drawSet(dots[2], mix(glowDE));
    if (orbitA > 0.01) drawOrbit(simT, T, true, orbitA * dim);
    const fl = smooth(7.8, 8.9, sm), flA = smooth(7.6, 7.9, sm) * (1 - smooth(13.3, 13.9, sm));
    if (flA > 0.01) drawFlight(fl, flA * dim);
    pin(PUNE, 'PUNE', glowIN * (1 - sv1), now); pin(BREMEN, 'BREMEN', glowDE * (1 - sv2), now);
    ctx.globalAlpha = 1;

    // intro, bar, chapter titles
    $('intro').style.opacity = 1 - smooth(0.25, 0.8, sm);
    $('barName').style.opacity = smooth(0.7, 1.1, sm);
    $('progress').style.width = (scrollY / (document.documentElement.scrollHeight - H) * 100) + '%';
    $('chapter').textContent = sm < 1.6 ? '' : sm < 5.6 ? 'India · 2020–2024' : sm < 7.7 ? 'India, in one turn' : sm < 8.9 ? 'Pune → Bremen' : sm < 13.6 ? 'Germany · 2024–now' : sm < 15.8 ? 'Germany, in one turn' : 'Contact';
    fade($('chIN'), smooth(1.7, 2.1, sm) * (1 - smooth(5.2, 5.6, sm)));
    fade($('chDE'), smooth(8.8, 9.1, sm) * (1 - smooth(13.3, 13.7, sm)));
    $('flight').style.opacity = smooth(7.7, 8.0, sm) * (1 - smooth(8.8, 9.1, sm));

    // cards pop out of their city, then leave together
    for (const d of decks) {
      const o = proj(d.city), exit = smooth(d.end - 0.2, d.end + 0.25, sm);
      d.cards.forEach((c, i) => {
        const k = clamp((sm - (d.start + i * d.step)) / 0.5), e = reduced ? (k > 0 ? 1 : 0) : back(k);
        const ks = d.scale || 1;
        let tf = `translate(${(o[0] - c.home[0]) * (1 - e) / ks}px, ${((o[1] - c.home[1]) * (1 - e) - exit * 40) / ks}px) scale(${0.12 + 0.88 * e})`;
        let a = clamp(k * 3) * (1 - exit);
        if (!wide) {   // a phone keeps a deck: newer cards push the older ones up and back
          let newer = 0; for (let j = i + 1; j < d.cards.length; j++) newer += clamp((sm - (d.start + j * d.step)) / 0.5);
          tf += ` translateY(${-newer * 14}px) scale(${1 - 0.05 * newer})`;
          a *= clamp(2 - newer);
        }
        c.style.transform = tf; c.style.opacity = a; c.classList.toggle('on', a > 0.6);
      });
    }

    // drifting project chips
    for (const cs of chipSets) {
      const pos = chipPos[wide ? (cs.pos || 'wide') : 'narrow'], exit = 1 - smooth(cs.end - 0.3, cs.end, sm);
      cs.items.forEach((ch, i) => {
        const a = smooth(cs.start + i * 0.32, cs.start + i * 0.32 + 0.35, sm) * exit;
        const x = clamp(pos[i][0] * W + Math.sin(now / 2400 + i * 1.7) * 10, 8, W - ch.w - 8), y = pos[i][1] * H + Math.cos(now / 2900 + i) * 8 - (1 - a) * 20;
        ch.style.transform = `translate(${x}px, ${y}px)`; ch.style.opacity = a * 0.92; ch.classList.toggle('on', a > 0.5);
      });
    }

    // spirals: skill cards wind down a helix from the top of the screen to the bottom
    spirals.forEach((sp, n) => {
      const vis = n ? sv2 : sv1;
      sp.el.style.opacity = vis;
      if (vis <= 0) return;
      // the cards sit edge to edge on a helix around a vertical axis; the scroll turns it so each card swings
      // round to the front in turn, and each step down the ribbon drops by one pitch
      const qq = clamp((sm - (sp.from + 0.1)) / (sp.to - sp.from - 0.2)), cnt = sp.items.length;
      const R = wide ? Math.min(W * 0.34, 470) : W * 0.46, step = (sp.items[0].w + 8) / R, pitch = wide ? 50 : 34;
      const rot = -0.9 + qq * ((cnt - 1) * step + 1.8);
      sp.items.forEach((el, k) => {
        const phi = k * step - rot, c = Math.cos(phi);
        const x = Math.sin(phi) * R, z = c * R, y = (k - rot / step) * pitch;
        el.style.transform = `translate3d(${x - el.w / 2}px, ${y - el.h / 2}px, ${z}px) rotateZ(14deg) rotateX(24deg)`;   // undo the ring tilt so every card faces the viewer
        el.style.opacity = 0.16 + 0.84 * clamp((c + 0.35) / 1.35);
      });
    });

    // finale: boxes fly in from all around to the grid
    boxes.forEach((b, i) => {
      const k = clamp((sm - FINALE) / 0.75 - i * 0.06), e = reduced ? 1 : 1 - (1 - k) ** 3;
      const ang = i / boxes.length * Math.PI * 2 + 0.4, dist = Math.max(W, H) * 0.85;
      b.style.transform = `translate(${Math.cos(ang) * dist * (1 - e)}px, ${Math.sin(ang) * dist * (1 - e)}px) rotate(${(1 - e) * (i % 2 ? 18 : -18)}deg)`;
      b.style.opacity = reduced ? 1 : clamp(k * 2);
    });

    requestAnimationFrame(frame);
  }

  const fade = (el, a) => { el.style.opacity = a; el.style.transform = `translateY(${(1 - a) * 16}px)`; };

  function drawOrbit(simT, T, front, a) {
    for (const [from, to, dash, al] of [[simT - T, simT, [], 0.9], [simT, simT + T / 2, [3, 4], 0.5]]) {
      ctx.setLineDash(dash); ctx.beginPath(); let pen = false;
      for (let tt = from; tt <= to; tt += 20000) {
        const q = proj(sat(tt), 1.6), vis = q[2] > 0 || q[3];
        if (vis === front) { pen ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); pen = true; } else pen = false;
      }
      ctx.strokeStyle = col.orbit; ctx.globalAlpha = a * al * (front ? 1 : 0.5); ctx.lineWidth = front ? 2 : 1.2; ctx.stroke();
    }
    ctx.setLineDash([]);
    const q = proj(sat(simT), 1.6);
    if ((q[2] > 0 || q[3]) === front) { ctx.globalAlpha = a; ctx.beginPath(); ctx.arc(q[0], q[1], 4.5, 0, 7); ctx.fillStyle = col.orbit; ctx.fill(); }
  }

  function drawFlight(f, a) {
    const om = Math.acos(PUNE[0] * BREMEN[0] + PUNE[1] * BREMEN[1] + PUNE[2] * BREMEN[2]);
    const at = u => { const s1 = Math.sin((1 - u) * om) / Math.sin(om), s2 = Math.sin(u * om) / Math.sin(om);
      return [PUNE[0] * s1 + BREMEN[0] * s2, PUNE[1] * s1 + BREMEN[1] * s2, PUNE[2] * s1 + BREMEN[2] * s2]; };
    ctx.beginPath(); let head = null;
    for (let u = 0; u <= f + 1e-6; u += 0.01) {
      const q = proj(at(u), 1 + 0.12 * Math.sin(Math.PI * u));
      u === 0 ? ctx.moveTo(q[0], q[1]) : ctx.lineTo(q[0], q[1]); head = q;
    }
    ctx.strokeStyle = col.glow; ctx.lineWidth = 2.4; ctx.setLineDash([6, 5]); ctx.globalAlpha = a; ctx.stroke(); ctx.setLineDash([]);
    if (head && f < 0.999) { ctx.beginPath(); ctx.arc(head[0], head[1], 5.5, 0, 7); ctx.fillStyle = col.glow; ctx.fill(); }
  }

  function pin(v, name, a, now) {
    if (a < 0.02) return;
    const q = proj(v); if (q[2] <= 0) return;
    const pulse = reduced ? 0 : (now / 1600) % 1;
    ctx.globalAlpha = a * (1 - pulse); ctx.strokeStyle = col.glow; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(q[0], q[1], 6 + pulse * 24, 0, 7); ctx.stroke();
    ctx.globalAlpha = a; ctx.fillStyle = col.dot; ctx.beginPath(); ctx.arc(q[0], q[1], 6, 0, 7); ctx.fill();
    ctx.font = '700 13px "IBM Plex Mono", monospace'; ctx.fillText(name, q[0] + 14, q[1] + 5);
  }

  // project chips open a detail card that pops out of the chip
  const G = 'https://github.com/pruthvirajshinde2468-source/';
  const details = {
    drone: ['g2', 'PYI Technologies · 2022', 'Educational mini drone kit', 'A Wi-Fi controlled drone kit for students. Gyroscope, barometer and accelerometer are fused for stable flight, on custom PCB layouts and a 3D CAD frame. Changing hardware and software together raised flight stability by 15%.', ['Arduino ATmega', 'Sensor fusion', 'PCB', 'SolidWorks']],
    ev: ['g1', 'B.Tech research', 'Wireless EV charging optimisation', 'Concept, schematic and full circuit design in EasyEDA that raised wireless power transfer efficiency by 12%. The work was published as co-authored research, ISBN 9789334061840.', ['Circuit design', 'EasyEDA', 'Power electronics']],
    bird: ['g3', 'Registered copyright · 2024', 'Bird deterrent device', 'A non-harmful UV-light deterrent for solar farms, wind farms and power stations. Concept and 3D model in Fusion 360, with ESP32-CAM object detection. Registered copyright, Diary No. 9515/2024-CO/L.', ['ESP32-CAM', 'Fusion 360', 'Computer vision']],
    effi: ['g4', 'SAE India · season 12', 'Effi-Cycle with Phoenix Racing', 'A hybrid electric and pedal cycle: an optimised gear system and power transmission calculations. The team finished 14th in India.', ['Powertrain', 'Design', 'Teamwork']],
    gauge: ['g2', 'PYI Technologies · 2022', 'Automated thickness measurement', 'A sheet-metal thickness gauge built on strain gauges, with error-compensation algorithms that cancel the noise from machine vibration.', ['Strain gauges', 'DAQ', 'Prototyping']],
    paper: ['g1', 'Publication', 'Research on wireless EV charging', 'Co-author of the published research behind the wireless charging circuit that gained 12% transfer efficiency. ISBN 9789334061840.', ['Research', 'Power electronics']],
    comm: ['g3', 'Signal processing', 'Digital communication link', 'A full link simulation: Hamming (7,4) error correction, QPSK and 16-QAM over AWGN, matched filtering, upsampling and a GEO satellite path-loss model.', ['MATLAB', 'Python', 'Telecom'], G + 'communication-system-simulation'],
    thermal: ['g2', 'Simulation', 'Thermal network simulator', 'A lumped-parameter tool for aerospace heat dissipation. Thermal nodes, conductances and boundary conditions are modelled as object-oriented elements.', ['Python', 'OOP', 'Thermal']],
    ber: ['g1', 'Communication link results', 'BER against SNR', 'The link judged by its numbers: bit error rate against signal-to-noise ratio for QPSK and 16-QAM, with and without Hamming (7,4) coding, plus constellation diagrams after the noisy channel.', ['BER', 'Constellations', 'AWGN'], G + 'communication-system-simulation'],
    yamcs: ['g4', 'CubeSat mission operations', 'Telemetry limits in YAMCS', 'A YAMCS mission database of EPS parameters, alarm limits and commands. Limit breaks feed anomaly detection tied to formal SOPs, run by a JSON-driven procedure executor.', ['YAMCS', 'SOPs', 'Python']],
    bot: ['g3', 'AI and automation', 'AI finance Telegram bot', 'A Telegram bot on the Google Gemini API for financial analysis, built as a multi-agent workflow in AgentScope with careful prompt design.', ['Gemini API', 'AgentScope', 'Python'], G + 'Personal_Finance_advisor'],
    tle: ['g2', 'Orbit propagation', 'TLE propagation with Skyfield', 'The pass scheduler runs on real MOVE-II TLE data: Skyfield propagates the orbit and finds each ground-station pass. The launch window optimizer uses it for sun angles and RAAN drift.', ['Skyfield', 'TLE', 'Orbits'], G + 'launch-window-optimizer']
  };
  const dl = $('detail'); let openChip = null, openY = 0;
  function openDetail(chip) {
    const [g, k, title, body, tags, link] = details[chip.dataset.d];
    $('detailTop').className = 'detail__top ' + g; $('detailK').textContent = k; $('detail-h').textContent = title; $('detailP').textContent = body;
    $('detailT').replaceChildren(...tags.map(t => { const sp = document.createElement('span'); sp.textContent = t; return sp; }));
    $('detailL').hidden = !link; if (link) $('detailL').href = link;
    openChip?.setAttribute('aria-expanded', 'false');
    openChip = chip; openY = scrollY; chip.setAttribute('aria-expanded', 'true');
    dl.hidden = false;
    const c = chip.getBoundingClientRect(), w = dl.offsetWidth, h = dl.offsetHeight;
    if (wide) {   // beside the chip, kept on screen and clear of the card column
      dl.style.left = clamp(c.left, 16, W * 0.5 - w) + 'px';
      dl.style.top = clamp(c.bottom + 10, 70, H - h - 70) + 'px';
    }
    const d = dl.getBoundingClientRect();
    if (!reduced) dl.animate([{ transform: `translate(${c.left + c.width / 2 - d.left - d.width / 2}px, ${c.top + c.height / 2 - d.top - d.height / 2}px) scale(.15)`, opacity: 0 }, { transform: 'none', opacity: 1 }],
      { duration: 420, easing: 'cubic-bezier(.2,1.4,.4,1)' });
    $('detailX').focus({ preventScroll: true });
  }
  function closeDetail(focusBack) {
    if (!openChip) return;
    const chip = openChip; openChip = null; chip.setAttribute('aria-expanded', 'false');
    const done = () => { if (!openChip) dl.hidden = true; if (focusBack) chip.focus({ preventScroll: true }); };
    if (reduced) done(); else dl.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.9)' }], { duration: 160 }).onfinish = done;
  }
  document.querySelectorAll('.chip').forEach(ch => ch.addEventListener('click', e => { e.stopPropagation(); if (openChip === ch) closeDetail(true); else openDetail(ch); }));
  $('detailX').addEventListener('click', () => closeDetail(true));
  dl.addEventListener('click', e => e.stopPropagation());
  document.addEventListener('click', () => closeDetail(false));
  addEventListener('keydown', e => { if (e.key === 'Escape') closeDetail(true); });
  addEventListener('scroll', () => { if (openChip && Math.abs(scrollY - openY) > H * 0.35) closeDetail(false); }, { passive: true });

  readColours();

  addEventListener('resize', size);
  document.fonts?.ready.then(measure);
  size();
  requestAnimationFrame(frame);

  // contact: the form opens the visitor's mail app; copy puts the address on the clipboard
  const MAIL = 'pruthvirajshinde2468@gmail.com';
  // Web3Forms access key (public by design: it only lets this form email Pruthviraj). Empty = mail-app fallback.
  const W3F_KEY = '337ffba4-cc7a-478c-a3f2-2260decee1ff';
  const mailApp = f => { location.href = `mailto:${MAIL}?subject=${encodeURIComponent('Hello from ' + f.get('name'))}&body=${encodeURIComponent(f.get('message') + '\n\n' + f.get('name') + ', ' + f.get('email'))}`; };
  $('form').addEventListener('submit', async e => {
    e.preventDefault();
    const form = e.target, f = new FormData(form), st = $('formStatus'), btn = $('send');
    if (!W3F_KEY) return mailApp(f);
    f.append('access_key', W3F_KEY); f.append('subject', 'Portfolio message from ' + f.get('name')); f.append('from_name', 'Portfolio contact form');
    btn.disabled = true; st.className = 'form-status'; st.textContent = 'Sending…';
    try {
      const r = await fetch('https://api.web3forms.com/submit', { method: 'POST', headers: { Accept: 'application/json' }, body: f });
      const j = await r.json();
      if (!j.success) throw new Error(j.message || 'not sent');
      form.reset(); st.className = 'form-status ok'; st.textContent = 'Sent. Thank you, I will reply soon.';
    } catch {
      st.className = 'form-status err'; st.textContent = 'Could not send from here. Opening your mail app instead.';
      mailApp(f);
    } finally { btn.disabled = false; }
  });
  $('copy').addEventListener('click', e => {
    navigator.clipboard?.writeText(MAIL).then(() => { e.target.textContent = 'Copied'; }, () => getSelection().selectAllChildren($('mail')));
  });

  // self-check: Pune to Bremen is about 6,700 km on the great circle
  const km = Math.acos(PUNE[0] * BREMEN[0] + PUNE[1] * BREMEN[1] + PUNE[2] * BREMEN[2]) * RE;
  console.assert(Math.abs(km - 6700) < 150, 'Pune-Bremen distance ' + km);
})();
