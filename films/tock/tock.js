/* The Tock: a turned enamel drum, a cut chrome collar with the seconds engraved in it, a fluted dome and a bar to twist it by.
   Units of kit/stage.js. Diameter 4.1, height 3.3. Numbers: n faces the front (and the pointer) when the top is at ry = n * STEP. */
window.Tock = (() => {
  const T = window.THREE, STEP = 360 / 12, TAU = Math.PI * 2;

  /* A profile [[r, y, fillet], …] with every corner rounded: each edge gets its bevel. */
  function rounded(pts, seg = 8) {
    const out = [];
    pts.forEach(([r, y, f = 0], i) => {
      const p = new T.Vector2(r, y);
      if (!f || !i || i === pts.length - 1) return out.push(p);
      const a = new T.Vector2(pts[i - 1][0], pts[i - 1][1]), b = new T.Vector2(pts[i + 1][0], pts[i + 1][1]);
      const u = a.sub(p), v = b.sub(p), k = Math.min(f, u.length() * 0.48, v.length() * 0.48);
      const s = u.clone().setLength(k).add(p), e = v.clone().setLength(k).add(p);
      for (let j = 0; j <= seg; j++) { const t = j / seg; out.push(new T.Vector2((1 - t) * (1 - t) * s.x + 2 * t * (1 - t) * p.x + t * t * e.x, (1 - t) * (1 - t) * s.y + 2 * t * (1 - t) * p.y + t * t * e.y)); }
    });
    return out;
  }
  /* Turned on a lathe; `cut(angle, y)` takes radius away (flutes, notches). The seam is welded. */
  function turned(profile, cut, around = 720) {
    const g = new T.LatheGeometry(profile, around), p = g.attributes.position, n = profile.length;
    if (cut) for (let i = 0; i <= around; i++) for (let j = 0; j < n; j++) {
      const k = i * n + j, x = p.getX(k), z = p.getZ(k), r = Math.hypot(x, z); if (r < 1e-4) continue;
      const r2 = r - cut((i % around) / around * TAU, profile[j].y, r); p.setX(k, x * r2 / r); p.setZ(k, z * r2 / r);
    }
    g.computeVertexNormals();
    const m = g.attributes.normal;
    for (let j = 0; j < n; j++) {
      const a = j, b = around * n + j, x = m.getX(a) + m.getX(b), y = m.getY(a) + m.getY(b), z = m.getZ(a) + m.getZ(b), l = Math.hypot(x, y, z) || 1;
      m.setXYZ(a, x / l, y / l, z / l); m.setXYZ(b, x / l, y / l, z / l);
    }
    return g;
  }

  /* The collar: figures and ticks cut into the metal and filled with paint. A colour map, a normal map for the cut, a roughness map. */
  function collarMaps(metal, ink, round, slant) {
    const W = 8192, H = Math.round(W * slant / round), make = () => Object.assign(document.createElement("canvas"), { width: W, height: H });
    const mask = make(), g = mask.getContext("2d");
    g.fillStyle = "#000"; g.fillRect(0, 0, W, H); g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "alphabetic";
    g.font = `850 ${Math.round(H * 0.6)}px Archivo`; g.fontStretch = "semi-condensed";
    for (let n = 0; n < 12; n++) {
      for (const wrap of [-W, 0, W]) {
        const x = ((1 - n / 12) % 1) * W + wrap;
        g.fillText(String(n), x, H * 0.74);
        g.fillRect(x - 9, H * 0.82, 18, H * 0.18);
        for (let k = 1; k < 5; k++) g.fillRect(x + (k * W) / 60 - 4, H * 0.89, 8, H * 0.11);
      }
    }
    const colour = make(), c = colour.getContext("2d");
    c.fillStyle = metal; c.fillRect(0, 0, W, H);
    const fill = make(), f = fill.getContext("2d"); f.drawImage(mask, 0, 0); f.globalCompositeOperation = "multiply"; f.fillStyle = ink; f.fillRect(0, 0, W, H);
    const src = g.getImageData(0, 0, W, H).data, col = c.getImageData(0, 0, W, H), rgb = new T.Color(ink).getStyle().match(/\d+/g).map(Number);
    for (let i = 0; i < src.length; i += 4) { const a = src[i] / 255; if (a) for (let k = 0; k < 3; k++) col.data[i + k] = col.data[i + k] * (1 - a) + rgb[k] * a; }
    c.putImageData(col, 0, 0);
    const soft = make(), s = soft.getContext("2d"); s.filter = "blur(4px)"; s.drawImage(mask, 0, 0);
    const h = s.getImageData(0, 0, W, H).data, normal = make(), nc = normal.getContext("2d"), nd = nc.createImageData(W, H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const at = (xx, yy) => h[(Math.min(H - 1, Math.max(0, yy)) * W + ((xx + W) % W)) * 4] / 255;
      const dx = (at(x + 2, y) - at(x - 2, y)) * 1.6, dy = (at(x, y + 2) - at(x, y - 2)) * 1.6, l = Math.hypot(dx, dy, 1), i = (y * W + x) * 4;
      nd.data[i] = (dx / l * 0.5 + 0.5) * 255; nd.data[i + 1] = (-dy / l * 0.5 + 0.5) * 255; nd.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; nd.data[i + 3] = 255;
    }
    nc.putImageData(nd, 0, 0);
    const tex = (cv, srgb) => Object.assign(new T.CanvasTexture(cv), { anisotropy: 16, wrapS: T.RepeatWrapping, ...(srgb && { colorSpace: T.SRGBColorSpace }) });
    return { map: tex(colour, true), normalMap: tex(normal) };
  }

  /* build(S, colour, { collar, ink }) → { root, top, cap }. root: move the whole. top: collar, dome and bar, twisted by top.ry. */
  function build(S, hex, o = {}) {
    const root = S.ball(0.001, { y: 0, x: o.x || 0, z: o.z || 0 }), top = S.ball(0.001, { y: 0, in: root }), cap = S.ball(0.001, { y: 0, in: top });
    const add = (actor, geo, mat) => { const m = new T.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; actor.node.add(m); return m; };
    const enamel = Studio.matter("enamel", hex);
    const chrome = Studio.matter("chrome", "#e9eaec");
    const rubber = Studio.matter("rubber", "#0b0b0d");

    /* foot, then the enamel body with a groove under the collar */
    const foot = add(root, turned(rounded([[0, 0.0], [1.78, 0.0, 0.06], [1.82, 0.14], [0, 0.14]])), rubber);
    add(root, turned(rounded([[0, 0.12], [1.74, 0.12, 0.05], [2.05, 0.38, 0.34], [2.07, 1.2, 0.09], [1.93, 1.25, 0.03], [1.93, 1.31], [0, 1.31]])), enamel);
    /* the name, printed on the belly under the pointer */
    const art = Object.assign(document.createElement("canvas"), { width: 1024, height: 256 }), g = art.getContext("2d");
    g.fillStyle = "#000"; g.fillRect(0, 0, 1024, 256); g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "middle"; g.font = "900 210px Archivo"; g.fillText("Tock", 512, 138);
    const print = Studio.matter("satin", o.collar ? "#141417" : "#ffffff"); Object.assign(print, { alphaMap: Object.assign(new T.CanvasTexture(art), { anisotropy: 16 }), alphaTest: 0.5 });
    const R = 2.078, H = 0.36, open = (H * 4) / R;
    add(root, new T.CylinderGeometry(R, R, H, 64, 1, true, -open / 2, open), print).position.y = 0.62;
    /* the pointer: a chrome tongue on the body, at the front, reaching up to the figures */
    const tongue = [[0, 0], [0.1, 0.0], [0.135, 0.035], [0.12, 0.09], [0.035, 0.38], [0.012, 0.405], [0, 0.41]].map(([x, y]) => new T.Vector2(x, y));
    const arrow = add(root, new T.LatheGeometry(tongue, 48), chrome); arrow.scale.z = 0.75; // round: it reflects the strips and the black between
    arrow.position.set(0, 0.86, 2.07);

    /* a bead of chrome, the collar with the figures, a second bead */
    add(top, turned(rounded([[1.9, 1.3], [2.07, 1.31, 0.03], [2.085, 1.38, 0.03], [2.02, 1.4]])), chrome);
    const low = [2.03, 1.39], high = [1.74, 2.03], slant = Math.hypot(high[0] - low[0], high[1] - low[1]);
    const band = []; for (let j = 0; j <= 12; j++) { const t = j / 12; band.push(new T.Vector2(low[0] + (high[0] - low[0]) * t + Math.sin(t * Math.PI) * 0.025, low[1] + (high[1] - low[1]) * t)); }
    const maps = collarMaps(o.collar || "#d9dadd", o.ink || "#08080a", TAU * 1.9, slant);
    const dial = Studio.matter("metal", "#ffffff"); Object.assign(dial, maps); dial.normalScale = new T.Vector2(1.1, 1.1);
    add(top, turned(band, null, 360), dial);

    /* the dome: a fluted grip ring, a gap, the crown */
    add(cap, turned(rounded([[0, 2.02], [1.73, 2.02, 0.025], [1.77, 2.07, 0.02], [1.74, 2.1, 0.03], [1.76, 2.38, 0.09], [1.56, 2.44, 0.03], [1.52, 2.42], [0, 2.42]], 6), (a, y) => {
      const k = Math.min(1, Math.max(0, (y - 2.09) / 0.05)) * Math.min(1, Math.max(0, (2.41 - y) / 0.06)); if (!k || y > 2.42) return 0;
      const w = Math.abs(((a / TAU) * 56) % 1 - 0.5) * 2; return k * 0.065 * Math.min(1, Math.max(0, (w - 0.35) / 0.4));
    }, 1680), enamel);
    add(cap, turned(rounded([[0, 2.36], [1.5, 2.38, 0.03], [1.49, 2.47, 0.06], [1.22, 2.66, 0.4], [0.7, 2.78, 0.5], [0, 2.8]], 10)), enamel);
    /* the bar: an arched blade with a generous bevel, its index let into it */
    const bar = new T.Shape(); bar.moveTo(-1.16, 2.62); bar.lineTo(1.16, 2.62); bar.quadraticCurveTo(1.22, 3.24, 0.72, 3.31); bar.quadraticCurveTo(0, 3.4, -0.72, 3.31); bar.quadraticCurveTo(-1.22, 3.24, -1.16, 2.62);
    const blade = new T.ExtrudeGeometry(bar, { depth: 0.22, bevelEnabled: true, bevelThickness: 0.14, bevelSize: 0.13, bevelSegments: 10, curveSegments: 48 });
    blade.translate(0, 0, -0.11); blade.rotateY(Math.PI / 2); // runs from back to front, like a hand of a clock
    const fin = add(cap, blade, enamel);
    const index = add(cap, new T.CapsuleGeometry(0.055, 1.05, 8, 24), chrome); index.rotation.x = Math.PI / 2; index.position.set(0, 3.465, 0.14);
    /* the hand's long shadow: a gnomon the camera does not see, inside the fin, only for the view from above */
    const rod = S.matter("matte", "#000000").clone(); Object.assign(rod, { colorWrite: false, depthWrite: false });
    const gnomon = add(cap, new T.BoxGeometry(0.2, 4.9, 0.26), rod); gnomon.visible = false;
    const hand = (on = false) => { gnomon.visible = on; fin.receiveShadow = index.receiveShadow = !on; gnomon.position.set(0, 3.4 + 2.45, 0.7); };
    /* the bell's neck, seen when the crown hammers */
    add(top, new T.CylinderGeometry(1.6, 1.6, 0.5, 96), chrome).position.y = 2.08;

    return { root, top, cap, enamel, hand, foot };
  }
  return { build, STEP };
})();
