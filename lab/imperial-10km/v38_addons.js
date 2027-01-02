// v38_addons.js (clean classic script - works on file://, localhost, Cloudflare Pages)
window.V38 = {
  init(THREE) {
    const T = THREE;

    // 1) 大江戸線ヒーロースプライン用 8角形ワイヤーフレーム・トンネル
    function buildWireframeTunnels(curve, options = {}) {
      const {
        radius = 0.85,
        tubularSegments = 64,
        radialSegments = 8,
        color = 0x5fb8d9,
        opacity = 0.36,
        ringEvery = 4,
      } = options;

      const grp = new T.Group();
      const tubeGeo = new T.TubeGeometry(curve, tubularSegments, radius, radialSegments, false);
      const wireMat = new T.LineBasicMaterial({
        color, transparent: true, opacity,
        blending: T.AdditiveBlending, depthWrite: false,
      });
      grp.add(new T.LineSegments(new T.WireframeGeometry(tubeGeo), wireMat));

      const ringMat = new T.LineBasicMaterial({
        color, transparent: true, opacity: Math.min(1, opacity * 1.9),
        blending: T.AdditiveBlending, depthWrite: false,
      });
      const pts = curve.getSpacedPoints(tubularSegments);
      const circlePts = [];
      for (let j = 0; j < radialSegments; j++) {
        const a = (j / radialSegments) * Math.PI * 2;
        circlePts.push(new T.Vector3(Math.cos(a) * radius * 1.04, Math.sin(a) * radius * 1.04, 0));
      }
      const q = new T.Quaternion();
      const fwd = new T.Vector3(0, 0, 1);
      const ringSegs = [];
      for (let i = 0; i <= tubularSegments; i += ringEvery) {
        q.setFromUnitVectors(fwd, curve.getTangent(i / tubularSegments));
        const center = pts[i];
        for (let j = 0; j < radialSegments; j++) {
          const p0 = circlePts[j].clone().applyQuaternion(q).add(center);
          const p1 = circlePts[(j + 1) % radialSegments].clone().applyQuaternion(q).add(center);
          ringSegs.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
        }
      }
      if (ringSegs.length) {
        const rg = new T.BufferGeometry();
        rg.setAttribute("position", new T.Float32BufferAttribute(ringSegs, 3));
        grp.add(new T.LineSegments(rg, ringMat));
      }
      tubeGeo.dispose();
      return grp;
    }

    // 2) 全地下路線（Metro / Toei / 地下JR）を1ドローコールで6角リング化
    function buildAllSubwayTunnelsFromRail(railData, llToXZ, depthExag, scale) {
      const grp = new T.Group();
      const segs = [];
      const cols = [];
      const cTmp = new T.Color();
      const tracks = Array.isArray(railData && railData.tracks) ? railData.tracks : [];
      const lines = Array.isArray(railData && railData.lines) ? railData.lines : [];
      const lineById = new Map();
      lines.forEach((ln, idx) => {
        if (ln.id !== undefined) lineById.set(String(ln.id), ln);
        if (ln.code !== undefined) lineById.set(String(ln.code), ln);
        if (ln.name !== undefined) lineById.set(String(ln.name), ln);
        lineById.set(String(idx), ln);
      });

      const RAD = 0.56;
      const SIDES = 6;
      const RING_STEP_M = 130;
      const MAX_SEGS = 54000;
      const cosA = [], sinA = [];
      for (let j = 0; j < SIDES; j++) {
        const ang = (j / SIDES) * Math.PI * 2;
        cosA.push(Math.cos(ang) * RAD);
        sinA.push(Math.sin(ang) * RAD);
      }

      const up = new T.Vector3(0, 1, 0);
      const fwd = new T.Vector3();
      const right = new T.Vector3();
      const nUp = new T.Vector3();

      let ugTrackCount = 0;
      let emitted = 0;
      if (tracks.length) {
        console.log("[v38] sample track keys:", Object.keys(tracks[0]), "sample line keys:", lines[0] ? Object.keys(lines[0]) : []);
      }

      for (let i = 0; i < tracks.length && emitted < MAX_SEGS; i++) {
        const tr = tracks[i];
        const lnKey = tr.line_id ?? tr.line_idx ?? tr.li ?? tr.l ?? tr.line ?? tr.name;
        const ln = lineById.get(String(lnKey)) || {};
        const op = String(tr.operator ?? tr.op ?? ln.operator ?? ln.op ?? "").toLowerCase();
        const nm = String(tr.name ?? ln.name ?? "").toLowerCase();
        const isUg = Boolean(
          tr.tunnel || tr.underground || tr.ug || (Number(tr.depth_m) > 0) ||
          op.includes("metro") || op.includes("toei") || op.includes("メトロ") || op.includes("都営") ||
          nm.includes("メトロ") || nm.includes("都営") || nm.includes("大江戸") || nm.includes("銀座") ||
          nm.includes("丸ノ内") || nm.includes("日比谷") || nm.includes("東西") || nm.includes("千代田") ||
          nm.includes("有楽町") || nm.includes("半蔵門") || nm.includes("南北") || nm.includes("副都心") ||
          nm.includes("浅草") || nm.includes("三田") || nm.includes("新宿線")
        );
        if (!isUg) continue;
        ugTrackCount++;

        const raw = tr.pts || tr.p || tr.coords || tr.geometry || [];
        const pts = [];
        const yOff = -(Number(tr.depth_m || ln.depth_m || 18)) * scale * depthExag;
        if (Array.isArray(raw) && raw.length >= 2) {
          if (typeof raw[0] === "number") {
            for (let k = 0; k + 1 < raw.length; k += 2) {
              pts.push(new T.Vector3(raw[k] * scale, yOff, raw[k + 1] * scale));
            }
          } else {
            for (let k = 0; k < raw.length; k++) {
              const p = raw[k];
              if (!Array.isArray(p) || p.length < 2) continue;
              if (p[0] > 20 && p[0] < 60 && p[1] > 120 && p[1] < 160) {
                const xz = llToXZ(p[0], p[1]);
                pts.push(new T.Vector3(xz.x, yOff, xz.z));
              } else {
                pts.push(new T.Vector3(p[0] * scale, yOff, p[1] * scale));
              }
            }
          }
        }
        if (pts.length < 2) continue;

        const hexStr = String(tr.color || ln.color || "#5fb8d9").replace("#", "");
        cTmp.setHex(parseInt(hexStr, 16) || 0x5fb8d9);

        let acc = 0;
        for (let k = 0; k < pts.length - 1 && emitted < MAX_SEGS; k++) {
          const aPt = pts[k], bPt = pts[k + 1];
          const dx = bPt.x - aPt.x, dy = bPt.y - aPt.y, dz = bPt.z - aPt.z;
          const d = Math.hypot(dx, dy, dz);
          if (d < 0.05) continue;
          acc += d;
          if (acc < RING_STEP_M * scale && k > 0 && k < pts.length - 2) continue;
          acc = 0;

          fwd.set(dx / d, dy / d, dz / d);
          right.crossVectors(up, fwd);
          if (right.lengthSq() < 0.0001) right.set(1, 0, 0);
          else right.normalize();
          nUp.crossVectors(fwd, right).normalize();

          for (let j = 0; j < SIDES; j++) {
            const j2 = (j + 1) % SIDES;
            segs.push(
              bPt.x + right.x * cosA[j]  + nUp.x * sinA[j],
              bPt.y + right.y * cosA[j]  + nUp.y * sinA[j],
              bPt.z + right.z * cosA[j]  + nUp.z * sinA[j],
              bPt.x + right.x * cosA[j2] + nUp.x * sinA[j2],
              bPt.y + right.y * cosA[j2] + nUp.y * sinA[j2],
              bPt.z + right.z * cosA[j2] + nUp.z * sinA[j2]
            );
            cols.push(cTmp.r, cTmp.g, cTmp.b, cTmp.r, cTmp.g, cTmp.b);
            emitted++;
          }
        }
      }

      console.log(`[v38] Subway tunnels built: ${emitted} segs from ${ugTrackCount} ug tracks (total ${tracks.length})`);
      if (segs.length) {
        const g = new T.BufferGeometry();
        g.setAttribute("position", new T.Float32BufferAttribute(segs, 3));
        g.setAttribute("color", new T.Float32BufferAttribute(cols, 3));
        grp.add(new T.LineSegments(g, new T.LineBasicMaterial({
          vertexColors: true, transparent: true, opacity: 0.34,
          blending: T.AdditiveBlending, depthWrite: false,
        })));
      }
      return grp;
    }

    // 3) 地下駅エレベーター（実寸 1.0 m/s = 分速60m、滑らか加減速、地表/ホーム各6秒停車）
    function buildStationElevators(stationPins, depthExag = 2.5, scale = 0.1) {
      const grp = new T.Group();
      const shaftsPos = [];
      const shaftsCol = [];
      const cabins = [];

      const cabinGeo = new T.BoxGeometry(0.42, 0.56, 0.42);
      const cabinWire = new T.EdgesGeometry(cabinGeo);
      const cTmp = new T.Color();

      stationPins.forEach((pin, idx) => {
        const dm = Number(pin.depth_m);
        if (!Number.isFinite(dm) || dm <= 0) return;
        const x = pin.x, z = pin.z;
        const topY = 0.35;
        const botY = -dm * scale * depthExag;
        const hw = 0.38;
        cTmp.setHex(pin.colorHex || 0x38bdf8);

        const corners = [
          [x - hw, z - hw], [x + hw, z - hw],
          [x + hw, z + hw], [x - hw, z + hw],
        ];
        for (const [cx, cz] of corners) {
          shaftsPos.push(cx, topY, cz, cx, botY, cz);
          shaftsCol.push(cTmp.r, cTmp.g, cTmp.b, cTmp.r, cTmp.g, cTmp.b);
        }
        const floors = Math.max(2, Math.floor(dm / 10));
        for (let f = 0; f <= floors; f++) {
          const fy = topY + (botY - topY) * (f / floors);
          for (let c = 0; c < 4; c++) {
            const [x0, z0] = corners[c];
            const [x1, z1] = corners[(c + 1) % 4];
            shaftsPos.push(x0, fy, z0, x1, fy, z1);
            shaftsCol.push(cTmp.r * 0.65, cTmp.g * 0.65, cTmp.b * 0.65, cTmp.r * 0.65, cTmp.g * 0.65, cTmp.b * 0.65);
          }
        }

        const cab = new T.Group();
        cab.add(new T.Mesh(
          cabinGeo,
          new T.MeshBasicMaterial({
            color: pin.colorHex || 0x38bdf8,
            transparent: true, opacity: 0.48,
            blending: T.AdditiveBlending, depthWrite: false,
          })
        ));
        cab.add(new T.LineSegments(
          cabinWire,
          new T.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92, depthWrite: false })
        ));
        cab.position.set(x, topY, z);
        grp.add(cab);
        cabins.push({
          mesh: cab, topY, botY,
          depthM: dm,
          speedMps: 1.0,
          dwellSec: 6.0,
          phase: (idx * 0.37) % 1,
        });
      });

      if (shaftsPos.length) {
        const sg = new T.BufferGeometry();
        sg.setAttribute("position", new T.Float32BufferAttribute(shaftsPos, 3));
        sg.setAttribute("color", new T.Float32BufferAttribute(shaftsCol, 3));
        grp.add(new T.LineSegments(
          sg,
          new T.LineBasicMaterial({
            vertexColors: true, transparent: true, opacity: 0.55,
            blending: T.AdditiveBlending, depthWrite: false, depthTest: false,
          })
        ));
      }

      return {
        group: grp,
        update(t) {
          for (let i = 0; i < cabins.length; i++) {
            const c = cabins[i];
            const travelSec = Math.max(8, c.depthM / c.speedMps);
            const cycle = (travelSec + c.dwellSec) * 2;
            const localT = (t + c.phase * cycle) % cycle;
            let u = 0;
            if (localT < c.dwellSec) {
              u = 0;
            } else if (localT < c.dwellSec + travelSec) {
              const p = (localT - c.dwellSec) / travelSec;
              u = p * p * (3 - 2 * p);
            } else if (localT < c.dwellSec * 2 + travelSec) {
              u = 1;
            } else {
              const p = (localT - (c.dwellSec * 2 + travelSec)) / travelSec;
              u = 1 - p * p * (3 - 2 * p);
            }
            c.mesh.position.y = c.topY + (c.botY - c.topY) * u;
          }
        },
      };
    }

    // 4) 歩行者足元の赤い丸（L1 Crowd 同期）
    function buildCrowdFootRings(crowdGeo, count, colorHex = 0xff3b30) {
      const ringGeo = new T.RingGeometry(0.058, 0.078, 20);
      ringGeo.rotateX(-Math.PI / 2);
      ringGeo.setAttribute("aA", crowdGeo.attributes.aA);
      ringGeo.setAttribute("aB", crowdGeo.attributes.aB);
      ringGeo.setAttribute("aMeta", crowdGeo.attributes.aMeta);

      const mat = new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
        side: T.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uAlpha: { value: 0 },
          uActorScale: { value: 1.0 },
          uCamR: { value: 100 },
          uColor: { value: new T.Color(colorHex) },
        },
        vertexShader: `
          attribute vec3 aA;
          attribute vec3 aB;
          attribute vec4 aMeta;
          uniform float uTime;
          uniform float uActorScale;
          uniform float uCamR;
          varying float vFade;
          void main() {
            float visBoost = 1.0 + smoothstep(18.0, 160.0, uCamR) * 1.65;
            vec3 p = position * uActorScale * visBoost * 1.45;
            float raw = fract(aMeta.x + uTime * aMeta.y);
            float t = raw < 0.5 ? raw * 2.0 : (1.0 - raw) * 2.0;
            vFade = smoothstep(0.0, 0.06, t) * smoothstep(1.0, 0.94, t);
            vec3 base = mix(aA, aB, t);
            gl_Position = projectionMatrix * viewMatrix * vec4(base.x + p.x, base.y + 0.02, base.z + p.z, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uAlpha;
          uniform vec3 uColor;
          varying float vFade;
          void main() {
            gl_FragColor = vec4(uColor, uAlpha * vFade * 0.90);
          }
        `,
      });

      const mesh = new T.InstancedMesh(ringGeo, mat, count);
      mesh.frustumCulled = false;
      mesh.renderOrder = 16;
      return { mesh, material: mat };
    }

    // 5) オートパイロット巡航ルート & 自動ダイブ地下透過
    const AUTOPILOT_WAYPOINTS = [
      { name: "IMPERIAL PALACE",  lat: 35.685175, lon: 139.752800, r: 220, theta:  0.45, phi: 1.02, ty:   8, dur: 7.0 },
      { name: "TOKYO / OTEMACHI", lat: 35.682800, lon: 139.766500, r: 135, theta: -0.75, phi: 1.12, ty:   0, dur: 7.0 },
      { name: "TOKYO SKYTREE",    lat: 35.710063, lon: 139.810700, r: 145, theta: -0.55, phi: 1.10, ty:  28, dur: 7.5 },
      { name: "SHINJUKU",         lat: 35.689600, lon: 139.700570, r: 135, theta: -0.40, phi: 1.10, ty:   4, dur: 7.0 },
      { name: "ROPPONGI -42.3M",  lat: 35.662836, lon: 139.731443, r:  95, theta: -0.85, phi: 1.32, ty: -10, dur: 8.0 },
      { name: "SHIBUYA",          lat: 35.658034, lon: 139.701636, r: 145, theta:  0.85, phi: 1.06, ty:   6, dur: 7.0 },
    ];

    function computeAutoDiveBlend(cameraAltM) {
      const t = Math.max(0, Math.min(1, (40 - cameraAltM) / 45));
      return t * t * (3 - 2 * t);
    }


    // 6) 描画済み地下鉄グループ（gLiteMetro*/gLiteToei*）から直接1ドローコールでトンネル生成
    function buildTunnelsFromLineGroups(groups, options = {}) {
      const { radius = 0.78, sides = 8, ringStep = 4.5, maxSegs = 600000, opacity = 0.34, brightEvery = 4 } = options;
      const out = new T.Group();
      const segs = [];
      const cols = [];

      // まず対象となる全ラインオブジェクトを収集して、予算を均等配分（一部路線の打ち切りゼロ！）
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

      let emittedTotal = 0;
      let ringsTotal = 0;

      objs.forEach((obj, oIdx) => {
        const pos = obj.geometry.attributes.position.array;
        const col = obj.geometry.attributes.color ? obj.geometry.attributes.color.array : null;
        const step = obj.isLineSegments ? 2 : 1;
        const limit = Math.floor(pos.length / 3);

        let objEmitted = 0;
        let objRings = 0;
        let prevRing = null;
        let prevX = 1e9, prevY = 1e9, prevZ = 1e9;
        let accDist = 9999;

        for (let i = 0; i + 1 < limit && objEmitted < perObjBudget; i += step) {
          const x0 = pos[i * 3], y0 = pos[i * 3 + 1], z0 = pos[i * 3 + 2];
          const x1 = pos[(i + 1) * 3], y1 = pos[(i + 1) * 3 + 1], z1 = pos[(i + 1) * 3 + 2];
          const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
          const d = Math.hypot(dx, dy, dz);
          if (d < 0.08) continue;

          const jumped = Math.hypot(x0 - prevX, y0 - prevY, z0 - prevZ) > 0.8;
          if (jumped) {
            prevRing = null;
            accDist = ringStep;
          }
          prevX = x1; prevY = y1; prevZ = z1;

          accDist += d;
          if (accDist < ringStep && !jumped) continue;
          accDist = 0;

          fwd.set(dx / d, dy / d, dz / d);
          right.crossVectors(up, fwd);
          if (right.lengthSq() < 0.0001) right.set(1, 0, 0);
          else right.normalize();
          nUp.crossVectors(fwd, right).normalize();

          const cr = col ? col[i * 3] : fallback.r;
          const cg = col ? col[i * 3 + 1] : fallback.g;
          const cb = col ? col[i * 3 + 2] : fallback.b;

          const curRing = new Array(sides);
          for (let j = 0; j < sides; j++) {
            curRing[j] = [
              x1 + right.x * cosA[j] + nUp.x * sinA[j],
              y1 + right.y * cosA[j] + nUp.y * sinA[j],
              z1 + right.z * cosA[j] + nUp.z * sinA[j],
            ];
          }

          // 4リングごとに大江戸線風の明るい断面リングを強調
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

          // 縦リブ8本 ＋ 斜めトラス8本（大江戸線 TubeGeometry と同じ充実度！）
          if (prevRing) {
            for (let j = 0; j < sides; j++) {
              const j2 = (j + 1) % sides;
              segs.push(
                prevRing[j][0], prevRing[j][1], prevRing[j][2],
                curRing[j][0],  curRing[j][1],  curRing[j][2]
              );
              cols.push(cr * 0.62, cg * 0.62, cb * 0.62, cr * 0.62, cg * 0.62, cb * 0.62);
              objEmitted++;

              segs.push(
                prevRing[j][0], prevRing[j][1], prevRing[j][2],
                curRing[j2][0], curRing[j2][1], curRing[j2][2]
              );
              cols.push(cr * 0.42, cg * 0.42, cb * 0.42, cr * 0.42, cg * 0.42, cb * 0.42);
              objEmitted++;
            }
          }
          prevRing = curRing;
        }
        emittedTotal += objEmitted;
        ringsTotal += objRings;
        console.log(`[v38]   lineObj#${oIdx}: ${objEmitted} segs (${objRings} rings)`);
      });

      console.log(`[v38] Unified Oedo-grade tunnels: ${emittedTotal} segs (${ringsTotal} rings) across ${objs.length} line objects`);
      if (segs.length) {
        const g = new T.BufferGeometry();
        g.setAttribute("position", new T.Float32BufferAttribute(segs, 3));
        g.setAttribute("color", new T.Float32BufferAttribute(cols, 3));
        const tunnelMat = new T.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          depthTest: true,
          blending: T.NormalBlending, // 重なっても絶対に真っ白に飛ばない！
          uniforms: {
            uOpacity: { value: opacity * 1.15 },
            uFadeNear: { value: 55.0 },  // 約550m以内はクッキリ
            uFadeFar:  { value: 240.0 }, // 約2.4kmでスッと薄く溶ける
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
              // 遠くほど彩度を少し落として奥行き感を強調（白飛び完全防止）
              vec3 farTint = vec3(0.18, 0.30, 0.42);
              vec3 col = mix(farTint, vCol, mix(0.25, 1.0, df));
              gl_FragColor = vec4(col, alpha);
            }
          `,
        });
        out.add(new T.LineSegments(g, tunnelMat));
      }
      return out;
    }


    // 7) 東京の主要路線 代表編成両数 & 1両長 (m)
    const LINE_FORMATIONS = [
      // JR東日本
      [/東海道|横須賀|総武快速|湘南新宿|上野東京|宇都宮|高崎|常磐快速/i, 15, 20.0],
      [/山手|yamanote/i, 11, 20.0],
      [/中央線快速|中央快速|京浜東北|埼京|総武線各駅|中央・総武|京葉|常磐線各駅|りんかい/i, 10, 20.0],
      [/武蔵野/i, 8, 20.0],
      [/南武|横浜線/i, 6, 20.0],
      // 東京メトロ
      [/東西|千代田|有楽町|半蔵門|副都心|tozai|chiyoda|yurakucho|hanzomon|fukutoshin/i, 10, 20.0],
      [/日比谷|hibiya/i, 7, 20.0],
      [/南北|namboku/i, 6, 20.0],
      [/丸ノ内|丸の内|marunouchi/i, 6, 18.0],
      [/銀座|ginza/i, 6, 16.0],
      // 都営地下鉄
      [/大江戸|oedo/i, 8, 16.5],
      [/都営新宿|shinjuku line/i, 10, 20.0],
      [/浅草|asakusa/i, 8, 18.0],
      [/三田|mita/i, 6, 20.0],
      // 私鉄・新交通（主要直通）
      [/田園都市|東横|東武東上|西武池袋|小田急|京王|東武伊勢崎|スカイツリーライン/i, 10, 20.0],
      [/京急|京成/i, 8, 18.0],
      [/ゆりかもめ|yurikamome/i, 6, 8.5],
      [/日暮里|舎人/i, 5, 9.0],
      [/つくば/i, 6, 20.0],
      [/荒川|都電|世田谷/i, 1, 12.5],
    ];

    function getTrainFormation(lineName) {
      const s = String(lineName || "");
      for (const [re, cars, carLenM] of LINE_FORMATIONS) {
        if (re.test(s)) return { cars, carLenM, totalM: cars * carLenM };
      }
      return { cars: 8, carLenM: 20.0, totalM: 160.0 }; // 首都圏デフォルト
    }

    /**
     * 8) 駅30秒停車の加減速シミュレーション
     * 1駅区間 (runSec 走行 + dwellSec 停車=30秒) を滑らかに繰り返す
     */
    function computeStationDwellPos(globalTimeSec, phaseOffset01, totalLenM, speedMps = 13.5, avgStopDistM = 950, dwellSec = 30.0) {
      const numStops = Math.max(2, Math.round(totalLenM / avgStopDistM));
      const legLenM = totalLenM / numStops;
      const runSec = Math.max(12, legLenM / speedMps);
      const legCycle = runSec + dwellSec;
      const fullCycle = legCycle * numStops;
      const localT = ((globalTimeSec + phaseOffset01 * fullCycle) % fullCycle + fullCycle) % fullCycle;
      const legIdx = Math.floor(localT / legCycle);
      const inLeg = localT - legIdx * legCycle;

      let frac = 0;
      let stopped = false;
      if (inLeg < dwellSec) {
        frac = 0; // 駅ホームで30秒停車中！
        stopped = true;
      } else {
        const p = Math.min(1, (inLeg - dwellSec) / runSec);
        // smoothstep でホーム発車加速 → 巡航 → 次駅減速停車
        frac = p * p * (3 - 2 * p);
      }
      return { u: (legIdx + frac) / numStops, stopped, legIdx, numStops };
    }

    return {
      buildWireframeTunnels,
      buildAllSubwayTunnelsFromRail,
      buildTunnelsFromLineGroups,
      buildStationElevators,
      buildCrowdFootRings,
      AUTOPILOT_WAYPOINTS,
      computeAutoDiveBlend,
      getTrainFormation,
      computeStationDwellPos,
    };
  }
};
