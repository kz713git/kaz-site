// v39_tunnels.js — Exact Oedo-grade uniform 8-sided wireframe subway tunnels (file:// safe)
window.V39Tunnels = {
  build(THREE, groups, options = {}) {
    const T = THREE;
    const {
      radius = 0.82,      // 大江戸線と同等の堂々とした太さ
      sides = 8,          // 8角形
      ringStep = 3.8,     // 曲線も直線も「3.8単位ごと」に厳密等間隔！
      brightEvery = 4,    // 4リングごとに明るい断面リング
      maxSegs = 1400000,  // 全路線を完走できる余裕上限
      opacity = 0.42,
      fadeNear = 55.0,
      fadeFar = 240.0,
    } = options;

    const out = new T.Group();
    const segs = [];
    const cols = [];

    const objs = [];
    for (const grp of groups) {
      if (!grp) continue;
      grp.traverse((obj) => {
        if (obj.geometry && obj.geometry.attributes && obj.geometry.attributes.position && (obj.isLineSegments || obj.isLine)) {
          objs.push(obj);
        }
      });
    }
    const perObjBudget = objs.length ? Math.floor(maxSegs / objs.length) : maxSegs;

    const cosA = [], sinA = [];
    for (let j = 0; j < sides; j++) {
      const ang = (j / sides) * Math.PI * 2;
      cosA.push(Math.cos(ang) * radius);
      sinA.push(Math.sin(ang) * radius);
    }

    const up = new T.Vector3(0, 1, 0);
    const fwd = new T.Vector3();
    const right = new T.Vector3();
    const nUp = new T.Vector3();
    const fallback = new T.Color(0x5fb8d9);

    let totalEmitted = 0;
    let totalRings = 0;

    objs.forEach((obj, oIdx) => {
      const pos = obj.geometry.attributes.position.array;
      const col = obj.geometry.attributes.color ? obj.geometry.attributes.color.array : null;
      const step = obj.isLineSegments ? 2 : 1;
      const limit = Math.floor(pos.length / 3);

      let objEmitted = 0;
      let objRings = 0;
      let prevRing = null;
      let prevX = 1e9, prevY = 1e9, prevZ = 1e9;

      // 1つのリング＋縦リブ8本＋斜めトラス8本を描く共通処理
      const emitRingAt = (px, py, pz, dx, dy, dz, len, cr, cg, cb) => {
        fwd.set(dx / len, dy / len, dz / len);
        right.crossVectors(up, fwd);
        if (right.lengthSq() < 0.0001) right.set(1, 0, 0);
        else right.normalize();
        nUp.crossVectors(fwd, right).normalize();

        const curRing = new Array(sides);
        for (let j = 0; j < sides; j++) {
          curRing[j] = [
            px + right.x * cosA[j] + nUp.x * sinA[j],
            py + right.y * cosA[j] + nUp.y * sinA[j],
            pz + right.z * cosA[j] + nUp.z * sinA[j],
          ];
        }

        const ringMul = (objRings % brightEvery === 0) ? 1.55 : 0.72;
        for (let j = 0; j < sides; j++) {
          const j2 = (j + 1) % sides;
          segs.push(
            curRing[j][0], curRing[j][1], curRing[j][2],
            curRing[j2][0], curRing[j2][1], curRing[j2][2]
          );
          cols.push(cr * ringMul, cg * ringMul, cb * ringMul, cr * ringMul, cg * ringMul, cb * ringMul);
          objEmitted++;
        }
        objRings++;

        if (prevRing) {
          for (let j = 0; j < sides; j++) {
            const j2 = (j + 1) % sides;
            // 縦リブ
            segs.push(
              prevRing[j][0], prevRing[j][1], prevRing[j][2],
              curRing[j][0],  curRing[j][1],  curRing[j][2]
            );
            cols.push(cr * 0.65, cg * 0.65, cb * 0.65, cr * 0.65, cg * 0.65, cb * 0.65);
            objEmitted++;
            // 斜めトラス
            segs.push(
              prevRing[j][0], prevRing[j][1], prevRing[j][2],
              curRing[j2][0], curRing[j2][1], curRing[j2][2]
            );
            cols.push(cr * 0.45, cg * 0.45, cb * 0.45, cr * 0.45, cg * 0.45, cb * 0.45);
            objEmitted++;
          }
        }
        prevRing = curRing;
      };

      for (let i = 0; i + 1 < limit && objEmitted < perObjBudget; i += step) {
        const x0 = pos[i * 3], y0 = pos[i * 3 + 1], z0 = pos[i * 3 + 2];
        const x1 = pos[(i + 1) * 3], y1 = pos[(i + 1) * 3 + 1], z1 = pos[(i + 1) * 3 + 2];
        const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
        const d = Math.hypot(dx, dy, dz);
        if (d < 0.08) continue;

        const cr = col ? col[i * 3] : fallback.r;
        const cg = col ? col[i * 3 + 1] : fallback.g;
        const cb = col ? col[i * 3 + 2] : fallback.b;

        const jumped = Math.hypot(x0 - prevX, y0 - prevY, z0 - prevZ) > 0.8;
        if (jumped) {
          prevRing = null;
          emitRingAt(x0, y0, z0, dx, dy, dz, d, cr, cg, cb);
        }

        // ★ここがキモ！長い直線区間を ringStep ごとに等間隔で自動分割補間★
        const divs = Math.max(1, Math.round(d / ringStep));
        for (let s = 1; s <= divs && objEmitted < perObjBudget; s++) {
          const f = s / divs;
          emitRingAt(x0 + dx * f, y0 + dy * f, z0 + dz * f, dx, dy, dz, d, cr, cg, cb);
        }

        prevX = x1; prevY = y1; prevZ = z1;
      }

      totalEmitted += objEmitted;
      totalRings += objRings;
      console.log(`[v39]   tunnelObj#${oIdx}: ${objEmitted} segs (${objRings} uniform rings)`);
    });

    console.log(`[v39] Exact Oedo-grade uniform tunnels: ${totalEmitted} segs (${totalRings} rings) across ${objs.length} objects`);
    if (segs.length) {
      const g = new T.BufferGeometry();
      g.setAttribute("position", new T.Float32BufferAttribute(segs, 3));
      g.setAttribute("color", new T.Float32BufferAttribute(cols, 3));
      out.add(new T.LineSegments(g, new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: T.NormalBlending,
        uniforms: {
          uOpacity: { value: opacity },
          uFadeNear: { value: fadeNear },
          uFadeFar: { value: fadeFar },
        },
        vertexShader: `
          attribute vec3 color;
          varying vec3 vCol;
          varying float vDist;
          void main() {
            vCol = color;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vDist = length(mv.xyz);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: `
          uniform float uOpacity;
          uniform float uFadeNear;
          uniform float uFadeFar;
          varying vec3 vCol;
          varying float vDist;
          void main() {
            float df = 1.0 - smoothstep(uFadeNear, uFadeFar, vDist);
            float alpha = uOpacity * mix(0.035, 1.0, df);
            vec3 farTint = vec3(0.18, 0.30, 0.42);
            vec3 col = mix(farTint, vCol, mix(0.25, 1.0, df));
            gl_FragColor = vec4(col, alpha);
          }
        `,
      })));
    }
    return out;
  }
};
