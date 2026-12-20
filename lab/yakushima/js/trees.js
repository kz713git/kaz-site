import {
    state,
    isMobile,
    WATER_LEVEL,
    simStats,
    worldObstacles,
    perchPoints,
    branchAnchors,
    timePresets,
    wetUniform
} from './state.js';
import {
    seededRandom,
    fbm2D,
    getStreamCenterX,
    getTerrainHeight,
    ensureOutwardNormals,
    GLSL_NOISE_LIB
} from './utils.js';
import { attachAerialPerspective } from './environment.js';

const THREE = window.THREE;

// ============================================================
// 5. 屋久杉の原生林（縦裂け巨幹・地面に食い込む立体板根・3階層有機枝・本物のスギ針葉クラスター）
// ============================================================
function createOrganicBranchMesh(startPt, dirVec, length, rStart, rEnd, curveAmt, segs, radialSegs, mat, rand) {
    const pts = [];
    const cur = startPt.clone();
    const d = dirVec.clone().normalize();
    const side = new THREE.Vector3(-d.z, 0, d.x);
    if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
    side.normalize();
    const upOrtho = new THREE.Vector3().crossVectors(side, d).normalize();
    const phase1 = rand() * Math.PI * 2;
    const phase2 = rand() * Math.PI * 2;

    for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const p = cur.clone().addScaledVector(d, length * t);
        p.addScaledVector(side, Math.sin(t * Math.PI * 1.5 + phase1) * curveAmt * t);
        p.addScaledVector(upOrtho, Math.sin(t * Math.PI * 1.2 + phase2) * curveAmt * 0.42 * t);
        // 屋久杉の老木特有の先端がわずかに上を向くうねり
        p.y += Math.pow(t, 2.2) * curveAmt * 0.32;
        pts.push(p);
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const geo = new THREE.TubeGeometry(curve, segs, 1.0, radialSegs, false);
    const pos = geo.attributes.position;
    const ringVerts = radialSegs + 1;
    for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        // 幹から生える付け根を太めにフレアさせ、切れ目なく接続
        const collarFlare = 1.0 + Math.pow(Math.max(0.0, 1.0 - t * 4.2), 2.0) * 0.45;
        const r = (rStart * Math.pow(1.0 - t, 0.85) + rEnd * t) * collarFlare;
        const center = curve.getPointAt(t);
        for (let j = 0; j < ringVerts; j++) {
            const idx = i * ringVerts + j;
            const ang = (j / radialSegs) * Math.PI * 2;
            // 枝の表面にも縦筋の凹凸を刻む
            const ridge = 1.0 + Math.sin(ang * 6.0 + t * 5.0) * 0.08;
            const vx = pos.getX(idx) - center.x;
            const vy = pos.getY(idx) - center.y;
            const vz = pos.getZ(idx) - center.z;
            pos.setXYZ(idx, center.x + vx * r * ridge, center.y + vy * r * ridge, center.z + vz * r * ridge);
        }
    }
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return { mesh, endPt: pts[pts.length - 1], midPt: pts[Math.floor(pts.length * 0.58)], curve };
}

// 地形の起伏をリアルタイム参照し、幹から張り出して地面の奥へ確実に刺さり込む立体板根
function createGroundedButtressRoot(tx, tz, treeBaseY, rAng, baseR, hStart, reach, rWidth, rHeight, mat, rand) {
    const segs = 12;
    const radSegs = 10;
    const curvePhase = rand() * Math.PI * 2;
    const meander = (rand() - 0.5) * 0.42;
    const pts = [];

    for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        // t=0は幹の内部から開始して継ぎ目を完全に無くす
        const dist = baseR * 0.32 + Math.pow(t, 0.92) * reach;
        const ang = rAng + Math.sin(t * Math.PI * 1.35 + curvePhase) * meander * t;
        const lx = Math.cos(ang) * dist;
        const lz = Math.sin(ang) * dist;

        // その地点の実際の地形高さをサンプリング
        const worldGroundY = getTerrainHeight(tx + lx, tz + lz);
        const localGroundY = worldGroundY - treeBaseY;

        // 幹の高い位置から優雅な曲線で降り、地面を這ってから確実に地下へ深く潜り込む
        const trunkDrop = hStart * Math.pow(1.0 - Math.min(1.0, t * 1.45), 2.1);
        const crawlArch = Math.sin(t * Math.PI * 2.1 + curvePhase) * 0.08 * Math.sin(t * Math.PI);
        // t=0.68以降で地表を突き抜けて地下(-0.55m)へしっかり刺さる
        const buryDepth = t > 0.62 ? Math.pow((t - 0.62) / 0.38, 1.55) * 0.68 : 0.0;
        const ly = Math.max(localGroundY + 0.06, localGroundY + trunkDrop + crawlArch) - buryDepth;

        pts.push(new THREE.Vector3(lx, ly, lz));
    }

    const curve = new THREE.CatmullRomCurve3(pts);
    const geo = new THREE.TubeGeometry(curve, segs * 2, 1.0, radSegs, false);
    const pos = geo.attributes.position;
    const ringVerts = radSegs + 1;
    const totalRings = segs * 2;

    for (let i = 0; i <= totalRings; i++) {
        const t = i / totalRings;
        const center = curve.getPointAt(t);
        const taper = Math.pow(1.0 - t * 0.78, 0.85);
        const curW = rWidth * taper;
        const curH = rHeight * taper * (1.0 + (1.0 - t) * 0.55); // 根元ほど縦に高い板状ヒレ形状

        for (let j = 0; j < ringVerts; j++) {
            const idx = i * ringVerts + j;
            const vx = pos.getX(idx) - center.x;
            const vy = pos.getY(idx) - center.y;
            const vz = pos.getZ(idx) - center.z;
            const ang = (j / radSegs) * Math.PI * 2;
            const flute = 1.0 + Math.sin(ang * 5.0 + t * 7.0) * 0.14;
            // 下側をやや広く地面に密着させ、上側を鋭く隆起させる板根断面
            const yStretch = vy > 0 ? curH * 1.25 : curH * 0.82;
            const xzSpread = vy < 0 ? curW * 1.22 : curW * 0.85;
            pos.setXYZ(
                idx,
                center.x + vx * xzSpread * flute,
                center.y + vy * yStretch * flute,
                center.z + vz * xzSpread * flute
            );
        }
    }
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return { mesh, midPt: pts[Math.floor(pts.length * 0.45)], rAng };
}

// 本物のスギ（Cryptomeria japonica）の鎌状針葉が小枝にびっしり連なる高精細クラスタージオメトリ
function createCryptomeriaFoliageGeometry(rand) {
    const nPos = [];
    const nNorm = [];
    const nCol = [];
    const nSeed = [];

    const addTri = (a, b, c, na, nb, nc, ca, cb, cc, seedVal) => {
        nPos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
        nNorm.push(na[0], na[1], na[2], nb[0], nb[1], nb[2], nc[0], nc[1], nc[2]);
        nCol.push(ca[0], ca[1], ca[2], cb[0], cb[1], cb[2], cc[0], cc[1], cc[2]);
        nSeed.push(seedVal, seedVal, seedVal);
    };

    // 1つの房の中に5本の分岐小枝（シュート）を構築
    const shootCount = isMobile ? 5 : 6;
    for (let sh = 0; sh < shootCount; sh++) {
        const sAng = (sh / shootCount) * Math.PI * 2 + (rand() - 0.5) * 0.45;
        const sPitch = (rand() - 0.25) * 0.52;
        const sLen = 0.62 + rand() * 0.42;
        const ca = Math.cos(sAng), sa = Math.sin(sAng);
        const cp = Math.cos(sPitch), sp = Math.sin(sPitch);

        // 小枝の進行方向・横方向・上方向
        const dir = [ca * cp, sp, sa * cp];
        const side = [-sa, 0, ca];
        const up = [-ca * sp, cp, -sa * sp];

        // 1) 茶褐色の細い小枝の軸
        const twW = 0.016;
        const b0 = [side[0] * twW, side[1] * twW, side[2] * twW];
        const b1 = [-side[0] * twW, -side[1] * twW, -side[2] * twW];
        const tip = [dir[0] * sLen, dir[1] * sLen - 0.04, dir[2] * sLen];
        const woodDark = [0.16, 0.11, 0.07];
        const woodTip = [0.14, 0.17, 0.07];
        addTri(b0, b1, tip, up, up, up, woodDark, woodDark, woodTip, sh * 0.17);

        // 2) 小枝に沿ってらせん状に密生するスギの鎌状針葉（小枝あたり12本＝計60〜72本）
        const needlePairs = isMobile ? 10 : 13;
        for (let k = 0; k < needlePairs; k++) {
            const t = (k + 0.35) / (needlePairs + 0.2);
            const droopy = -t * t * 0.07;
            const ox = dir[0] * sLen * t;
            const oy = dir[1] * sLen * t + droopy;
            const oz = dir[2] * sLen * t;

            // らせん葉序（黄金角に近い螺旋で立体的に密生）
            const roll = k * 2.39996 + sh * 1.1;
            const cr = Math.cos(roll), sr = Math.sin(roll);
            const radial = [
                side[0] * cr + up[0] * sr,
                side[1] * cr + up[1] * sr,
                side[2] * cr + up[2] * sr
            ];
            const perp = [
                -side[0] * sr + up[0] * cr,
                -side[1] * sr + up[1] * cr,
                -side[2] * sr + up[2] * cr
            ];

            // スギの葉特有の「前方に傾きながらわずかに内側へ反る鎌状針葉」
            const nLen = (0.14 + Math.sin(t * Math.PI * 0.85) * 0.11) * (0.85 + rand() * 0.3);
            const nWid = 0.024 + (1.0 - t) * 0.012;

            const mDir = [
                dir[0] * 0.58 + radial[0] * 0.82,
                dir[1] * 0.58 + radial[1] * 0.82 + 0.14,
                dir[2] * 0.58 + radial[2] * 0.82
            ];
            // 中間点（わずかに膨らみ、先端が前方へ鎌状にカーブ）
            const pBaseL = [ox + perp[0] * nWid, oy + perp[1] * nWid, oz + perp[2] * nWid];
            const pBaseR = [ox - perp[0] * nWid, oy - perp[1] * nWid, oz - perp[2] * nWid];
            const pMidL  = [
                ox + mDir[0] * nLen * 0.52 + perp[0] * nWid * 0.62,
                oy + mDir[1] * nLen * 0.52 + perp[1] * nWid * 0.62,
                oz + mDir[2] * nLen * 0.52 + perp[2] * nWid * 0.62
            ];
            const pMidR  = [
                ox + mDir[0] * nLen * 0.52 - perp[0] * nWid * 0.62,
                oy + mDir[1] * nLen * 0.52 - perp[1] * nWid * 0.62,
                oz + mDir[2] * nLen * 0.52 - perp[2] * nWid * 0.62
            ];
            const pTip = [
                ox + (mDir[0] * 0.72 + dir[0] * 0.42) * nLen,
                oy + (mDir[1] * 0.72 + dir[1] * 0.42 + 0.05) * nLen,
                oz + (mDir[2] * 0.72 + dir[2] * 0.42) * nLen
            ];

            // 立体的な法線（上向き成分を混ぜて光が自然に当たるように）
            const norm = [
                (radial[0] * 0.55 + up[0] * 0.45),
                Math.max(0.25, radial[1] * 0.55 + up[1] * 0.45 + 0.35),
                (radial[2] * 0.55 + up[2] * 0.45)
            ];
            const nMag = Math.hypot(norm[0], norm[1], norm[2]) || 1.0;
            norm[0] /= nMag; norm[1] /= nMag; norm[2] /= nMag;

            // 屋久杉の深い常緑：枝元は暗く落ち着いた深緑、先端はわずかに黄緑の新芽色
            const ao = 0.55 + t * 0.45;
            const vVar = 0.86 + rand() * 0.28;
            const colBase = [0.035 * ao * vVar, 0.095 * ao * vVar, 0.032 * ao * vVar];
            const colMid  = [0.058 * ao * vVar, 0.148 * ao * vVar, 0.045 * ao * vVar];
            const colTip  = [0.095 * ao * vVar, 0.205 * ao * vVar, 0.056 * ao * vVar];
            const seedV = rand();

            addTri(pBaseL, pBaseR, pMidL, norm, norm, norm, colBase, colBase, colMid, seedV);
            addTri(pBaseR, pMidR, pMidL, norm, norm, norm, colBase, colMid, colMid, seedV);
            addTri(pMidL, pMidR, pTip, norm, norm, norm, colMid, colMid, colTip, seedV);
        }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(nPos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nNorm, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(nCol, 3));
    geo.setAttribute('aLeafSeed', new THREE.Float32BufferAttribute(nSeed, 1));
    return geo;
}

function createYakusugiForest() {
    const rand = seededRandom(314159);

    // 超高精細・屋久杉樹皮マテリアル（ピクセル単位の深い縦裂けバンプ法線＋繊維剥離＋ビロード苔＆地衣類）
    const barkMat = new THREE.MeshStandardMaterial({
        color: 0x523b28,
        roughness: 0.94,
        metalness: 0.01
    });
    barkMat.extensions = { derivatives: true };

    barkMat.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\nvarying vec3 vWPosB;\nvarying vec3 vWNormB;`)
            .replace('#include <worldpos_vertex>', `
                #include <worldpos_vertex>
                vWPosB = (modelMatrix * vec4(transformed, 1.0)).xyz;
                vWNormB = normalize(mat3(modelMatrix) * objectNormal);
            `);

        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\nvarying vec3 vWPosB;\nvarying vec3 vWNormB;\n${GLSL_NOISE_LIB}
                // 屋久杉特有の深く縦に裂けて剥がれる繊維状樹皮のハイト関数
                float yakusugiBarkHeight(vec3 p) {
                    // 縦方向に強く引き伸ばしたドメインワーピングでうねる樹皮の畝を表現
                    float warp = fbm3D(vec3(p.x * 1.4, p.y * 0.35, p.z * 1.4)) * 0.65;
                    vec3 q = vec3(p.x * 6.8 + warp, p.y * 0.85, p.z * 6.8 - warp);
                    float deepFurrow = fbm3D(q);
                    // 鋭い裂け目（ridged noise）で深い縦溝を彫る
                    float ridge1 = 1.0 - abs(deepFurrow * 2.0 - 1.0);
                    ridge1 = pow(clamp(ridge1, 0.0, 1.0), 1.65);
                    // 細かくささくれた縦繊維
                    float fineFiber = noise3D(vec3(p.x * 26.0 + warp * 2.0, p.y * 3.8, p.z * 26.0));
                    // 横方向の樹皮の剥がれ・ひび割れ
                    float flake = noise3D(vec3(p.x * 12.0, p.y * 8.5, p.z * 12.0));
                    return ridge1 * 0.68 + fineFiber * 0.22 + flake * 0.10;
                }
            `)
            .replace('#include <color_fragment>', `
                #include <color_fragment>
                float bH = yakusugiBarkHeight(vWPosB);
                float crevice = smoothstep(0.18, 0.62, bH);
                float ridgeTop = smoothstep(0.62, 0.92, bH);
                float microGrain = noise3D(vWPosB * 42.0);

                // 深い裂け目の暗褐色〜赤みのあるスギ心皮〜風化した灰褐色の表皮
                vec3 deepCreviceCol = vec3(0.065, 0.042, 0.028);
                vec3 redCedarCol    = vec3(0.32, 0.185, 0.105);
                vec3 weatheredGrey  = vec3(0.38, 0.34, 0.29);

                vec3 barkCol = mix(deepCreviceCol, redCedarCol, crevice);
                barkCol = mix(barkCol, weatheredGrey, ridgeTop * (0.42 + 0.35 * fbm3D(vWPosB * 1.6)));
                barkCol *= (0.86 + 0.28 * microGrain);

                // 根元・湿った北側・枝の上面を厚く覆う屋久島のビロード苔
                float lowerMask = 1.0 - smoothstep(0.15, 6.4, vWPosB.y);
                float upMask = smoothstep(0.18, 0.72, vWNormB.y);
                float mossN = fbm3D(vWPosB * 2.6 + vec3(8.3, 1.2, 4.7));
                float mossDetail = noise3D(vWPosB * 18.0);
                float mossMask = clamp((lowerMask * 0.78 + upMask * 1.05) * smoothstep(0.28, 0.66, mossN) * (0.7 + 0.5 * bH), 0.0, 0.92);
                vec3 mossDeep = vec3(0.085, 0.21, 0.055);
                vec3 mossLush = vec3(0.23, 0.41, 0.11);
                vec3 mossCol = mix(mossDeep, mossLush, mossDetail) * (0.78 + 0.42 * mossN);

                // 屋久杉の老木に見られる淡い灰緑の地衣類（ウメノキゴケ）
                float lichenN = fbm3D(vWPosB * 4.5 + vec3(21.4, 3.3, 11.8));
                float lichenMask = smoothstep(0.68, 0.80, lichenN) * smoothstep(1.2, 4.0, vWPosB.y) * (1.0 - mossMask) * 0.48;
                vec3 lichenCol = vec3(0.46, 0.54, 0.45);

                barkCol = mix(barkCol, mossCol, mossMask);
                barkCol = mix(barkCol, lichenCol, lichenMask);
                diffuseColor.rgb = barkCol;
            `)
            .replace('#include <roughnessmap_fragment>', `
                #include <roughnessmap_fragment>
                float rBarkH = yakusugiBarkHeight(vWPosB);
                roughnessFactor = clamp(0.84 + (1.0 - rBarkH) * 0.14, 0.78, 0.99);
            `)
            .replace('#include <normal_fragment_maps>', `
                #include <normal_fragment_maps>
                // ピクセル単位のスクリーン空間サーフェス勾配法による深い樹皮凹凸法線摂動
                float hBump = yakusugiBarkHeight(vWPosB);
                vec3 vPdx = dFdx(-vViewPosition);
                vec3 vPdy = dFdy(-vViewPosition);
                float dhdx = dFdx(hBump);
                float dhdy = dFdy(hBump);
                vec3 r1 = cross(vPdy, normal);
                vec3 r2 = cross(normal, vPdx);
                float det = dot(vPdx, r1);
                if (abs(det) > 1e-6) {
                    vec3 surfGrad = sign(det) * (dhdx * r1 + dhdy * r2);
                    normal = normalize(abs(det) * normal - surfGrad * 0.58);
                }
            `);
        attachAerialPerspective(shader, false, false);
    };

    const leafAnchors = [];
    const treeCount = isMobile ? 16 : 24;
    const placedTrees = [];

    for (let t = 0; t < treeCount; t++) {
        let tx = 0, tz = 0, valid = false;
        for (let tries = 0; tries < 25; tries++) {
            const rad = 5.0 + Math.sqrt(rand()) * 27.0;
            const ang = rand() * Math.PI * 2;
            tx = Math.cos(ang) * rad;
            tz = Math.sin(ang) * rad;
            const distStream = Math.abs(tx - getStreamCenterX(tz));
            if (distStream < 4.5) continue;
            const gy = getTerrainHeight(tx, tz);
            if (gy < WATER_LEVEL + 0.45) continue;

            let tooClose = false;
            for (let p = 0; p < placedTrees.length; p++) {
                if (Math.hypot(tx - placedTrees[p].x, tz - placedTrees[p].z) < 5.0) {
                    tooClose = true;
                    break;
                }
            }
            if (!tooClose) { valid = true; break; }
        }
        if (!valid) continue;
        placedTrees.push({ x: tx, z: tz });

        const gy = getTerrainHeight(tx, tz);
        const treeBaseY = gy - 0.55; // 幹の底部を確実に地下へ埋めて斜面でも絶対に浮かせない
        const height = 14.5 + rand() * 11.5;
        const baseR = 0.68 + rand() * 0.72;
        const topR = baseR * (0.20 + rand() * 0.14);

        // 高解像度・深い縦溝とコブ・うねりを持つ屋久杉巨幹
        const segR = isMobile ? 28 : 42;
        const segH = isMobile ? 32 : 52;
        const trunkGeo = new THREE.CylinderGeometry(topR, baseR, height, segR, segH, false);
        trunkGeo.translate(0, height * 0.5, 0);
        const tPos = trunkGeo.attributes.position;
        const twist = (rand() - 0.5) * 0.55;
        const burlH1 = 0.18 + rand() * 0.35;
        const burlA1 = rand() * Math.PI * 2;
        const burlH2 = 0.45 + rand() * 0.30;
        const burlA2 = rand() * Math.PI * 2;
        const rootFreq = 6 + Math.floor(rand() * 3);
        const rootPhase = rand() * Math.PI * 2;

        for (let i = 0; i < tPos.count; i++) {
            const vx = tPos.getX(i);
            const vy = tPos.getY(i);
            const vz = tPos.getZ(i);
            const hNorm = vy / height;
            const ang = Math.atan2(vz, vx);
            const r = Math.hypot(vx, vz);

            // 根元の力強い板根フレア（幹下部から自然に盛り上がる）
            const flareBase = Math.pow(1.0 - Math.min(1.0, hNorm * 3.2), 2.35);
            const flareLobes = 0.42 + 0.34 * Math.pow(0.5 + 0.5 * Math.sin(ang * rootFreq + rootPhase), 1.6);
            const flare = flareBase * flareLobes;

            // 屋久杉特有の螺旋状に走る深い縦溝（fluting）＋細かい樹皮の凹凸
            const spiralAng = ang + hNorm * 2.2 * (twist >= 0 ? 1 : -1);
            const deepFlute = Math.sin(spiralAng * 11.0) * 0.068 + Math.cos(spiralAng * 19.0 + hNorm * 6.0) * 0.032;
            const barkNoise = (fbm2D(Math.cos(ang) * 2.8 + t * 5.1, hNorm * 8.5 + Math.sin(ang) * 2.8, 3) - 0.5) * 0.14;

            // 老木のコブ（burls）
            const dAng1 = Math.atan2(Math.sin(ang - burlA1), Math.cos(ang - burlA1));
            const burl1 = Math.exp(-(Math.pow((hNorm - burlH1) / 0.055, 2) + Math.pow(dAng1 / 0.45, 2))) * 0.24;
            const dAng2 = Math.atan2(Math.sin(ang - burlA2), Math.cos(ang - burlA2));
            const burl2 = Math.exp(-(Math.pow((hNorm - burlH2) / 0.065, 2) + Math.pow(dAng2 / 0.52, 2))) * 0.20;

            const nr = r * (1.0 + flare + deepFlute * (1.0 - hNorm * 0.3) + barkNoise + burl1 + burl2);
            const swayX = Math.sin(hNorm * Math.PI * 1.15) * twist * 1.9 + Math.sin(hNorm * Math.PI * 2.4 + t) * 0.22;
            const swayZ = Math.cos(hNorm * Math.PI * 0.95) * twist * 1.3;
            tPos.setXYZ(i, Math.cos(ang) * nr + swayX, vy, Math.sin(ang) * nr + swayZ);
        }
        trunkGeo.computeVertexNormals();

        const treeGroup = new THREE.Group();
        treeGroup.position.set(tx, treeBaseY, tz);
        const trunkMesh = new THREE.Mesh(trunkGeo, barkMat);
        trunkMesh.castShadow = true;
        trunkMesh.receiveShadow = true;
        treeGroup.add(trunkMesh);

        // 地面の起伏に沿って確実に刺さり込む立体板根（主根6〜8本＋分岐する支根）
        const rootCount = isMobile ? 6 : 8;
        for (let rIdx = 0; rIdx < rootCount; rIdx++) {
            const rAng = (rIdx / rootCount) * Math.PI * 2 + (rand() - 0.5) * 0.38;
            const hStart = 1.65 + rand() * 1.35;
            const reach = baseR * (2.6 + rand() * 1.8);
            const rootObj = createGroundedButtressRoot(
                tx, tz, treeBaseY, rAng, baseR, hStart, reach,
                baseR * (0.28 + rand() * 0.10),
                baseR * (0.42 + rand() * 0.16),
                barkMat, rand
            );
            treeGroup.add(rootObj.mesh);

            // 主根の途中から左右に分岐して地面へ食い込む支根（サブ根）
            if (rand() < 0.72) {
                const subAng = rAng + (rand() > 0.5 ? 1 : -1) * (0.38 + rand() * 0.32);
                const subRoot = createGroundedButtressRoot(
                    tx, tz, treeBaseY, subAng, baseR * 1.15,
                    0.75 + rand() * 0.55,
                    reach * (0.55 + rand() * 0.3),
                    baseR * 0.14,
                    baseR * 0.20,
                    barkMat, rand
                );
                treeGroup.add(subRoot.mesh);
            }
        }

        // 3階層の有機枝分岐＋小鳥の止まり木＆重厚なスギ針葉アンカー登録
        const mainBranchCount = isMobile ? 6 : 8;
        for (let b = 0; b < mainBranchCount; b++) {
            const bRatio = b / mainBranchCount;
            const bH = height * (0.38 + bRatio * 0.54);
            const bAng = b * 2.39996 + rand() * 0.45;
            const bLen = (3.6 + rand() * 3.0) * (1.18 - bRatio * 0.48);
            const bStart = new THREE.Vector3(Math.cos(bAng) * baseR * 0.04, bH, Math.sin(bAng) * baseR * 0.04);
            const bDir = new THREE.Vector3(Math.cos(bAng), 0.12 + rand() * 0.24 - bRatio * 0.06, Math.sin(bAng)).normalize();
            const mainBr = createOrganicBranchMesh(bStart, bDir, bLen, baseR * 0.28, baseR * 0.055, 0.52, 8, 8, barkMat, rand);
            treeGroup.add(mainBr.mesh);

            // 小鳥用の止まり木登録
            const wpMid = mainBr.midPt.clone().add(treeGroup.position);
            if (Math.hypot(wpMid.x, wpMid.z) < 24.0 && wpMid.y < 14.5) {
                perchPoints.push({ x: wpMid.x, y: wpMid.y + 0.09, z: wpMid.z, type: 'branch' });
            }
            // 蔦・サルオガセ用の実枝アンカー登録（空中浮き防止）
            for (const bt of [0.28, 0.52, 0.74]) {
                const bp = mainBr.curve.getPointAt(bt).clone().add(treeGroup.position);
                if (Math.abs(bp.z) < 18.0 && Math.abs(bp.x) < 20.0) {
                    const brR = baseR * (0.24 * (1 - bt) + 0.055 * bt);
                    branchAnchors.push({ x: bp.x, y: bp.y, z: bp.z, r: brR, ang: bAng });
                }
            }

            // 中枝（2〜3本）＆小枝
            const subCount = isMobile ? 2 : 3;
            for (let sb = 0; sb < subCount; sb++) {
                const sAng = bAng + (sb - (subCount - 1) * 0.5) * 0.65 + (rand() - 0.5) * 0.25;
                const sDir = new THREE.Vector3(Math.cos(sAng), 0.15 + rand() * 0.25, Math.sin(sAng)).normalize();
                const sOrigin = mainBr.curve.getPointAt(0.45 + (sb / subCount) * 0.48);
                const subBr = createOrganicBranchMesh(sOrigin, sDir, bLen * 0.54, baseR * 0.095, baseR * 0.022, 0.28, 5, 5, barkMat, rand);
                treeGroup.add(subBr.mesh);

                leafAnchors.push({ pos: subBr.endPt.clone().add(treeGroup.position), scale: 1.05 + rand() * 0.65 });
                leafAnchors.push({ pos: subBr.midPt.clone().add(treeGroup.position), scale: 0.90 + rand() * 0.55 });
            }
            leafAnchors.push({ pos: mainBr.endPt.clone().add(treeGroup.position), scale: 1.25 + rand() * 0.65 });
        }

        // 樹頂の重厚なクラウン
        leafAnchors.push({ pos: new THREE.Vector3(tx, treeBaseY + height - 0.4, tz), scale: 1.6 });
        leafAnchors.push({ pos: new THREE.Vector3(tx + (rand() - 0.5) * 1.4, treeBaseY + height - 1.5, tz + (rand() - 0.5) * 1.4), scale: 1.45 });

        state.scene.add(treeGroup);
        worldObstacles.push({
            type: 'tree',
            x: tx,
            z: tz,
            radius: baseR * 1.55,
            topY: treeBaseY + height,
            jumpable: false
        });
    }
    simStats.trees = placedTrees.length;

    // 本物のスギ（Cryptomeria japonica）の鎌状針葉クラスタージオメトリ＆透過散乱シェーダー
    const needleGeo = createCryptomeriaFoliageGeometry(rand);
    const preset = timePresets.morning;
    state.foliageUniforms = {
        uTime: { value: 0 },
        uWind: { value: 1.0 },
        uSunDir: { value: new THREE.Vector3(...preset.sunPos).normalize() }
    };

    const foliageMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.72,
        metalness: 0.02,
        side: THREE.DoubleSide
    });

    foliageMat.onBeforeCompile = (shader) => {
        shader.uniforms.uTime = state.foliageUniforms.uTime;
        shader.uniforms.uWind = state.foliageUniforms.uWind;
        shader.uniforms.uSunDir = state.foliageUniforms.uSunDir;

        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\nattribute float aLeafSeed;\nuniform float uTime;\nuniform float uWind;\nvarying vec3 vLeafWPos;\nvarying float vLeafSeed;`)
            .replace('#include <project_vertex>', `
                vec4 wp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
                float phase = uTime * 1.75 + wp.x * 0.32 + wp.z * 0.28 + aLeafSeed * 4.0;
                float sway = (sin(phase) * 0.14 + sin(phase * 2.3) * 0.04) * uWind;
                wp.x += sway;
                wp.z += sway * 0.55;
                wp.y += cos(phase * 0.85) * 0.05 * uWind;
                vLeafWPos = wp.xyz;
                vAerialWPos = wp.xyz;
                vLeafSeed = aLeafSeed;
                vec4 mvPosition = viewMatrix * wp;
                gl_Position = projectionMatrix * mvPosition;
            `);

        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\nuniform vec3 uSunDir;\nvarying vec3 vLeafWPos;\nvarying float vLeafSeed;\n${GLSL_NOISE_LIB}`)
            .replace('#include <color_fragment>', `
                #include <color_fragment>
                // 樹冠内の自然な色むら（日当たりの良い外側の黄緑〜内側の深い常緑）
                float canopyVar = fbm3D(vLeafWPos * 0.55);
                float microScale = noise3D(vLeafWPos * 14.0);
                vec3 sunTipTint = vec3(0.11, 0.19, 0.05);
                diffuseColor.rgb = mix(diffuseColor.rgb, sunTipTint, smoothstep(0.55, 0.88, canopyVar) * 0.35);
                diffuseColor.rgb *= (0.84 + 0.32 * microScale);
            `)
            .replace('#include <dithering_fragment>', `
                vec3 Vl = normalize(cameraPosition - vLeafWPos);
                vec3 Ls = normalize(uSunDir);
                float sss = pow(clamp(dot(Vl, -Ls), 0.0, 1.0), 2.8);
                float topGlow = clamp(dot(normalize(vNormal), Ls) * 0.5 + 0.5, 0.0, 1.0);
                gl_FragColor.rgb += vec3(0.16, 0.30, 0.07) * (sss * 0.45 + topGlow * 0.08);
                #include <dithering_fragment>
            `);
        attachAerialPerspective(shader, true, true);
    };

    const subPerAnchor = isMobile ? 6 : 10;
    const totalLeaves = leafAnchors.length * subPerAnchor;
    const leafInst = new THREE.InstancedMesh(needleGeo, foliageMat, totalLeaves);
    const dummy = new THREE.Object3D();
    let idx = 0;

    for (let i = 0; i < leafAnchors.length; i++) {
        const a = leafAnchors[i];
        for (let j = 0; j < subPerAnchor; j++) {
            // 枝先に雲のように層を成して重なる配置
            const rAng = rand() * Math.PI * 2;
            const rRad = Math.pow(rand(), 0.7) * 1.85 * a.scale;
            dummy.position.set(
                a.pos.x + Math.cos(rAng) * rRad,
                a.pos.y + (rand() - 0.38) * 1.15 * a.scale,
                a.pos.z + Math.sin(rAng) * rRad
            );
            dummy.rotation.set((rand() - 0.5) * 0.55, rand() * Math.PI * 2, (rand() - 0.5) * 0.55);
            const sc = a.scale * (0.95 + rand() * 0.75);
            dummy.scale.set(sc, sc * 0.82, sc);
            dummy.updateMatrix();
            leafInst.setMatrixAt(idx++, dummy.matrix);
        }
    }
    leafInst.count = idx;
    simStats.needleClusters = idx;
    simStats.needlesTotal = idx * (isMobile ? 50 : 78);
    leafInst.instanceMatrix.needsUpdate = true;
    leafInst.castShadow = !isMobile;
    state.scene.add(leafInst);
}

// ============================================================
// 6. 風になびく草の絨毯（自然植物の光学・葉脈・クチクラ光沢）＆羽状複葉シダ植物
// ============================================================
function createGrassAndFerns() {
    const rand = seededRandom(88421);

    // 1株に9本のしなる草ブレード（3段＋穂先）を束ねたマルチブレードジオメトリ
    const gPos = [], gNorm = [], gUv = [], gSpecies = [];
    const bladesPerCluster = 9;
    for (let b = 0; b < bladesPerCluster; b++) {
        const bx = (rand() - 0.5) * 0.32;
        const bz = (rand() - 0.5) * 0.32;
        const ang = rand() * Math.PI * 2;
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const h = 0.24 + rand() * 0.36;
        const w = 0.016 + rand() * 0.012;
        const lean = 0.04 + rand() * 0.09;
        const sp = rand(); // 種別・個体差シード

        const segs = 3;
        for (let s = 0; s < segs; s++) {
            const t0 = s / segs, t1 = (s + 1) / segs;
            const y0 = h * t0, y1 = h * t1;
            const w0 = w * (1.0 - t0 * 0.85), w1 = w * (1.0 - t1 * 0.95);
            const c0 = lean * t0 * t0, c1 = lean * t1 * t1;

            const x0L = bx - sa * w0 + ca * c0, z0L = bz + ca * w0 + sa * c0;
            const x0R = bx + sa * w0 + ca * c0, z0R = bz - ca * w0 + sa * c0;
            const x1L = bx - sa * w1 + ca * c1, z1L = bz + ca * w1 + sa * c1;
            const x1R = bx + sa * w1 + ca * c1, z1R = bz - ca * w1 + sa * c1;

            if (s < segs - 1) {
                gPos.push(x0L, y0, z0L, x0R, y0, z0R, x1L, y1, z1L, x0R, y0, z0R, x1R, y1, z1R, x1L, y1, z1L);
                for (let n = 0; n < 6; n++) gNorm.push(ca * 0.35, 0.94, sa * 0.35);
                gUv.push(0, t0, 1, t0, 0, t1, 1, t0, 1, t1, 0, t1);
                for (let n = 0; n < 6; n++) gSpecies.push(sp);
            } else {
                const xTip = bx + ca * c1, zTip = bz + sa * c1;
                gPos.push(x0L, y0, z0L, x0R, y0, z0R, xTip, y1, zTip);
                for (let n = 0; n < 3; n++) gNorm.push(ca * 0.35, 0.94, sa * 0.35);
                gUv.push(0, t0, 1, t0, 0.5, 1.0);
                for (let n = 0; n < 3; n++) gSpecies.push(sp);
            }
        }
    }

    const grassGeo = new THREE.BufferGeometry();
    grassGeo.setAttribute('position', new THREE.Float32BufferAttribute(gPos, 3));
    grassGeo.setAttribute('normal', new THREE.Float32BufferAttribute(gNorm, 3));
    grassGeo.setAttribute('uv', new THREE.Float32BufferAttribute(gUv, 2));
    grassGeo.setAttribute('aSpecies', new THREE.Float32BufferAttribute(gSpecies, 1));

    const preset = timePresets.morning;
    state.grassUniforms = {
        uTime: { value: 0 },
        uWind: { value: 1.0 },
        uSunDir: { value: new THREE.Vector3(...preset.sunPos).normalize() },
        uSunIntensity: { value: state.sunIntensityScale }
    };

    const grassMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.78,
        metalness: 0.02,
        side: THREE.DoubleSide
    });

    grassMat.onBeforeCompile = (shader) => {
        shader.uniforms.uTime = state.grassUniforms.uTime;
        shader.uniforms.uWind = state.grassUniforms.uWind;
        shader.uniforms.uSunDir = state.grassUniforms.uSunDir;
        shader.uniforms.uSunIntensity = state.grassUniforms.uSunIntensity;

        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\nattribute float aSpecies;\nuniform float uTime;\nuniform float uWind;\nvarying vec2 vGUv;\nvarying float vGSpecies;\nvarying vec3 vGWPos;`)
            .replace('#include <project_vertex>', `
                vGUv = uv;
                vGSpecies = aSpecies;
                vec4 wp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
                // 根元(uv.y=0)を地面に完全固定し、ワールド空間の統一された風向きへ円弧状にしなる
                float hFrac = clamp(uv.y, 0.0, 1.0);
                float bend = hFrac * hFrac;
                float gustWave = sin(wp.x * 0.28 + wp.z * 0.19 - uTime * 2.1) * 0.5 + 0.5;
                float flutter = sin(wp.x * 1.4 - wp.z * 1.1 - uTime * 4.4 + aSpecies * 6.28) * 0.16;
                float disp = (0.06 + gustWave * 0.24 + flutter * 0.08) * uWind * bend;
                // 統一風向(0.84, 0.54)へなびき、草の弧長を保つためわずかに沈む
                wp.x += disp * 0.84;
                wp.z += disp * 0.54;
                wp.y -= disp * disp * 0.35;
                vGWPos = wp.xyz;
                vAerialWPos = wp.xyz;
                vec4 mvPosition = viewMatrix * wp;
                gl_Position = projectionMatrix * mvPosition;
            `);

        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\nuniform vec3 uSunDir;\nuniform float uSunIntensity;\nvarying vec2 vGUv;\nvarying float vGSpecies;\nvarying vec3 vGWPos;\n${GLSL_NOISE_LIB}`)
            .replace('#include <color_fragment>', `
                #include <color_fragment>
                // 自然界の植物光学に基づく多層草色（ササ系・スゲ系・湿潤苔草・枯れ草）
                float patchN = fbm2D(vGWPos.xz * 0.18 + vec2(3.1, 7.4));
                float dryN = fbm2D(vGWPos.xz * 0.42 + vec2(11.2, 1.9));
                vec3 sasaCol   = vec3(0.065, 0.145, 0.052); // 深緑ササ系
                vec3 sedgeCol  = vec3(0.115, 0.165, 0.055); // オリーブスゲ系
                vec3 dampCol   = vec3(0.055, 0.135, 0.075); // 湿潤な青緑下草
                vec3 dryCol    = vec3(0.24, 0.19, 0.095);   // 枯れ草

                vec3 baseCol = mix(sasaCol, sedgeCol, smoothstep(0.25, 0.75, patchN));
                baseCol = mix(baseCol, dampCol, smoothstep(0.4, 0.85, vGSpecies) * 0.45);
                float isDry = step(0.86, vGSpecies) * smoothstep(0.35, 0.72, dryN);
                baseCol = mix(baseCol, dryCol, isDry * 0.78);

                // 根元の腐植土AO〜穂先のわずかな新芽／チップバーン
                vec3 rootTint = vec3(0.045, 0.055, 0.025);
                vec3 tipTint  = mix(baseCol * 1.42 + vec3(0.03, 0.04, 0.0), vec3(0.28, 0.22, 0.10), smoothstep(0.82, 1.0, vGUv.y) * 0.32);
                vec3 col = mix(rootTint, baseCol, smoothstep(0.0, 0.42, vGUv.y));
                col = mix(col, tipTint, smoothstep(0.55, 1.0, vGUv.y));

                // 中央脈（ミドリブ）と微細な平行葉脈
                float midrib = exp(-pow((vGUv.x - 0.5) * 14.0, 2.0));
                float veins = 0.94 + 0.06 * sin(vGUv.x * 38.0);
                col *= veins;
                col += vec3(0.025, 0.035, 0.01) * midrib * vGUv.y;
                diffuseColor.rgb = col;
            `)
            .replace('#include <dithering_fragment>', `
                vec3 Vg = normalize(cameraPosition - vGWPos);
                vec3 Lg = normalize(uSunDir);
                // 太陽光透過散乱（SSS）＋クチクラ層の空フレネル光沢
                float sss = pow(clamp(dot(Vg, -Lg), 0.0, 1.0), 3.2) * vGUv.y * (0.3 + 0.7 * uSunIntensity);
                float fres = pow(1.0 - abs(dot(normalize(vNormal), Vg)), 3.0) * vGUv.y;
                gl_FragColor.rgb += vec3(0.16, 0.24, 0.06) * sss * 0.55 + vec3(0.08, 0.12, 0.13) * fres * 0.18;
                #include <dithering_fragment>
            `);
        attachAerialPerspective(shader, true, true);
    };

    const clusterCount = isMobile ? 16000 : 34000;
    const grassInst = new THREE.InstancedMesh(grassGeo, grassMat, clusterCount);
    const dummy = new THREE.Object3D();
    let gIdx = 0;

    for (let i = 0; i < clusterCount; i++) {
        const rad = Math.sqrt(rand()) * 32.0;
        const ang = rand() * Math.PI * 2;
        const x = Math.cos(ang) * rad;
        const z = Math.sin(ang) * rad;
        const y = getTerrainHeight(x, z);
        if (y < WATER_LEVEL + 0.12) continue;
        dummy.position.set(x, y - 0.02, z);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        const sc = 0.72 + rand() * 0.85;
        dummy.scale.set(sc, sc * (0.8 + rand() * 0.5), sc);
        dummy.updateMatrix();
        grassInst.setMatrixAt(gIdx++, dummy.matrix);
    }
    grassInst.count = gIdx;
    simStats.grassBlades = gIdx * bladesPerCluster;
    grassInst.instanceMatrix.needsUpdate = true;
    grassInst.receiveShadow = true;
    state.scene.add(grassInst);

    // 羽状複葉シダ植物（ウラジロ・ヤマソテツ）
    const fPos = [], fNorm = [], fUv = [];
    const fronds = 7;
    for (let f = 0; f < fronds; f++) {
        const fAng = (f / fronds) * Math.PI * 2 + (rand() - 0.5) * 0.35;
        const ca = Math.cos(fAng), sa = Math.sin(fAng);
        const len = 0.52 + rand() * 0.28;
        const arch = 0.26 + rand() * 0.12;
        const pinnae = 8;
        for (let p = 1; p <= pinnae; p++) {
            const t = p / (pinnae + 1);
            const px = ca * len * t;
            const pz = sa * len * t;
            const py = Math.sin(t * Math.PI * 0.78) * arch;
            const pLen = (0.14 + Math.sin(t * Math.PI) * 0.12) * (1.0 - t * 0.35);
            const pWid = 0.032;
            [-1, 1].forEach((side) => {
                const sx = -sa * side, sz = ca * side;
                const b0 = [px - ca * pWid, py, pz - sa * pWid];
                const b1 = [px + ca * pWid, py, pz + sa * pWid];
                const tip = [px + sx * pLen + ca * 0.04, py + 0.02, pz + sz * pLen + sa * 0.04];
                fPos.push(...b0, ...b1, ...tip);
                fNorm.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
                fUv.push(0, t, 0, t, 1, t);
            });
        }
    }
    const fernGeo = new THREE.BufferGeometry();
    fernGeo.setAttribute('position', new THREE.Float32BufferAttribute(fPos, 3));
    fernGeo.setAttribute('normal', new THREE.Float32BufferAttribute(fNorm, 3));
    fernGeo.setAttribute('uv', new THREE.Float32BufferAttribute(fUv, 2));

    state.fernUniforms = { uTime: { value: 0 }, uWind: { value: 1.0 } };
    const fernMat = new THREE.MeshStandardMaterial({
        color: 0x264821,
        roughness: 0.74,
        metalness: 0.02,
        side: THREE.DoubleSide
    });
    fernMat.onBeforeCompile = (shader) => {
        shader.uniforms.uTime = state.fernUniforms.uTime;
        shader.uniforms.uWind = state.fernUniforms.uWind;
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\nuniform float uTime;\nuniform float uWind;`)
            .replace('#include <project_vertex>', `
                vec4 wp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
                float sway = sin(uTime * 2.0 + wp.x * 0.35 + wp.z * 0.25) * 0.08 * uWind * uv.y;
                wp.x += sway * 0.84;
                wp.z += sway * 0.54;
                vAerialWPos = wp.xyz;
                vec4 mvPosition = viewMatrix * wp;
                gl_Position = projectionMatrix * mvPosition;
            `);
        attachAerialPerspective(shader, true, true);
    };

    const fernCount = isMobile ? 950 : 2100;
    const fernInst = new THREE.InstancedMesh(fernGeo, fernMat, fernCount);
    let fIdx = 0;
    for (let i = 0; i < fernCount; i++) {
        const rad = Math.sqrt(rand()) * 30.0;
        const ang = rand() * Math.PI * 2;
        const x = Math.cos(ang) * rad;
        const z = Math.sin(ang) * rad;
        const y = getTerrainHeight(x, z);
        if (y < WATER_LEVEL + 0.22) continue;
        dummy.position.set(x, y - 0.02, z);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        const sc = 0.75 + rand() * 0.85;
        dummy.scale.set(sc, sc, sc);
        dummy.updateMatrix();
        fernInst.setMatrixAt(fIdx++, dummy.matrix);
    }
    fernInst.count = fIdx;
    simStats.ferns = fIdx;
    fernInst.instanceMatrix.needsUpdate = true;
    state.scene.add(fernInst);
}

export {
    createOrganicBranchMesh,
    createGroundedButtressRoot,
    createCryptomeriaFoliageGeometry,
    createYakusugiForest,
    createGrassAndFerns
};
