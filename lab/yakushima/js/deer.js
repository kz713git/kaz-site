import {
    state,
    isMobile,
    WATER_LEVEL,
    worldObstacles,
    deerList
} from './state.js';
import {
    seededRandom,
    getStreamCenterX,
    getTerrainHeight,
    ensureOutwardNormals,
    smoothstepJS,
    GLSL_NOISE_LIB
} from './utils.js';
import { attachAerialPerspective } from './environment.js';

const THREE = window.THREE;

// ============================================================
// 7. 解剖学的スカルプト・ヤクシカ（高密度シャープファー・シームレス関節・岩回避＆ジャンプAI）
// ============================================================
function createSculptedDeerBodyGeometry() {
    const lenSegs = isMobile ? 36 : 56;
    const radSegs = isMobile ? 24 : 34;
    const verts = [], uvs = [], indices = [];

    for (let i = 0; i <= lenSegs; i++) {
        const u = i / lenSegs; // 0: 尻, 1: 胸前
        const z = (u - 0.5) * 1.12;
        const env = Math.sin(Math.pow(u, 0.82) * Math.PI);
        const chest = Math.exp(-Math.pow((u - 0.76) / 0.22, 2.0));
        const hip = Math.exp(-Math.pow((u - 0.20) / 0.19, 2.0));
        const waist = Math.exp(-Math.pow((u - 0.42) / 0.18, 2.0));
        const withers = Math.exp(-Math.pow((u - 0.72) / 0.14, 2.0));

        const rx = Math.max(0.015, (0.165 * Math.pow(Math.max(0.001, env), 0.56) + chest * 0.032 + hip * 0.036 - waist * 0.028));
        const ry = Math.max(0.015, (0.195 * Math.pow(Math.max(0.001, env), 0.54) + chest * 0.055 + hip * 0.025 - waist * 0.024));
        const yCenter = withers * 0.042 + hip * 0.022 - chest * 0.018;

        for (let j = 0; j <= radSegs; j++) {
            const v = j / radSegs;
            const ang = v * Math.PI * 2;
            const ca = Math.cos(ang), sa = Math.sin(ang);
            // 背骨のわずかな隆起と腹部の引き締まり
            const backArch = sa > 0 ? (1.0 + withers * 0.12 * sa) : (1.0 - waist * 0.14 * (-sa));
            verts.push(ca * rx, sa * ry * backArch + yCenter, z);
            uvs.push(u, v);
        }
    }
    for (let i = 0; i < lenSegs; i++) {
        for (let j = 0; j < radSegs; j++) {
            const a = i * (radSegs + 1) + j, b = a + radSegs + 1;
            indices.push(a, b, a + 1, b, b + 1, a + 1);
        }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return ensureOutwardNormals(geo);
}

function createSculptedDeerNeckGeometry() {
    const lenSegs = isMobile ? 22 : 34;
    const radSegs = isMobile ? 18 : 26;
    const verts = [], uvs = [], indices = [];

    const curvePts = [];
    for (let i = 0; i <= lenSegs; i++) {
        const t = i / lenSegs;
        const y = t * 0.44;
        const z = t * 0.24 - Math.sin(t * Math.PI) * 0.045;
        curvePts.push(new THREE.Vector3(0, y, z));
    }

    for (let i = 0; i <= lenSegs; i++) {
        const t = i / lenSegs;
        const p = curvePts[i];
        const prev = curvePts[Math.max(0, i - 1)];
        const next = curvePts[Math.min(lenSegs, i + 1)];
        const tang = next.clone().sub(prev).normalize();
        const right = new THREE.Vector3(1, 0, 0);
        const upPerp = new THREE.Vector3().crossVectors(tang, right).normalize();

        // 根元を胸にしっかり埋め込み、頭部へ向かって優雅に細くなる断面
        const rx = 0.118 * (1.0 - t * 0.48) + Math.exp(-Math.pow(t / 0.22, 2.0)) * 0.032;
        const ry = 0.135 * (1.0 - t * 0.44) + Math.exp(-Math.pow(t / 0.22, 2.0)) * 0.038;

        for (let j = 0; j <= radSegs; j++) {
            const v = j / radSegs;
            const ang = v * Math.PI * 2;
            const ca = Math.cos(ang), sa = Math.sin(ang);
            const vx = p.x + right.x * (ca * rx) + upPerp.x * (sa * ry);
            const vy = p.y + right.y * (ca * rx) + upPerp.y * (sa * ry);
            const vz = p.z + right.z * (ca * rx) + upPerp.z * (sa * ry);
            verts.push(vx, vy, vz);
            uvs.push(t, v);
        }
    }
    for (let i = 0; i < lenSegs; i++) {
        for (let j = 0; j < radSegs; j++) {
            const a = i * (radSegs + 1) + j, b = a + radSegs + 1;
            indices.push(a, b, a + 1, b, b + 1, a + 1);
        }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return ensureOutwardNormals(geo);
}

function createSculptedDeerHeadGeometry() {
    const lenSegs = isMobile ? 24 : 34;
    const radSegs = isMobile ? 20 : 28;
    const verts = [], uvs = [], indices = [];

    for (let i = 0; i <= lenSegs; i++) {
        const u = i / lenSegs; // 0: 後頭部, 0.35: 額・眼窩, 1.0: 吻端
        const z = (u - 0.28) * 0.34;
        const cranium = Math.exp(-Math.pow((u - 0.24) / 0.24, 2.0));
        const muzzle = smoothstepJS(0.32, 0.92, u);
        const tipCap = Math.sin(Math.min(1.0, (1.0 - u) * 5.2) * Math.PI * 0.5);
        const backCap = Math.sin(Math.min(1.0, u * 4.5) * Math.PI * 0.5);

        const rx = (0.042 + cranium * 0.048 - muzzle * 0.015) * tipCap * backCap;
        const ry = (0.046 + cranium * 0.052 - muzzle * 0.018) * tipCap * backCap;
        const yOff = cranium * 0.022 - muzzle * 0.032;

        for (let j = 0; j <= radSegs; j++) {
            const v = j / radSegs;
            const ang = v * Math.PI * 2;
            const ca = Math.cos(ang), sa = Math.sin(ang);
            // 頬の立体感と真っ直ぐな鼻筋
            const cheek = sa < 0 ? 0.92 : 1.04;
            verts.push(ca * rx, sa * ry * cheek + yOff, z);
            uvs.push(u, v);
        }
    }
    for (let i = 0; i < lenSegs; i++) {
        for (let j = 0; j < radSegs; j++) {
            const a = i * (radSegs + 1) + j, b = a + radSegs + 1;
            indices.push(a, b, a + 1, b, b + 1, a + 1);
        }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return ensureOutwardNormals(geo);
}


function createSculptedEarGeometry() {
    const uSegs = 12, vSegs = 10;
    const verts = [], uvs = [], indices = [];
    for (let i = 0; i <= uSegs; i++) {
        const u = i / uSegs;
        const y = u * 0.165;
        const w = Math.sin(Math.pow(u, 0.72) * Math.PI) * 0.044;
        for (let j = 0; j <= vSegs; j++) {
            const v = j / vSegs;
            const s = v * 2.0 - 1.0;
            const x = s * w;
            // 木の葉型のカップ状くぼみ
            const z = -Math.cos(s * Math.PI * 0.5) * 0.022 * Math.sin(u * Math.PI) - u * 0.018;
            verts.push(x, y, z);
            uvs.push(u, v);
        }
    }
    for (let i = 0; i < uSegs; i++) {
        for (let j = 0; j < vSegs; j++) {
            const a = i * (vSegs + 1) + j, b = a + vSegs + 1;
            indices.push(a, a + 1, b, b, a + 1, b + 1);
        }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
}

// 解剖学的な四肢（肩・大腿の半球ソケット内蔵で歩行時も胴体から絶対に離れない）
function createAnatomicalLimbGeometry(isHind) {
    const lenSegs = isMobile ? 22 : 30;
    const radSegs = isMobile ? 14 : 20;
    const verts = [], uvs = [], indices = [];

    for (let i = 0; i <= lenSegs; i++) {
        const t = i / lenSegs; // 0: 関節ソケット上端, 1: 蹄
        const y = 0.08 - t * 0.86;
        let rX, rZ, zOff;
        if (isHind) {
            const thigh = Math.exp(-Math.pow((t - 0.14) / 0.16, 2.0));
            const hock = Math.exp(-Math.pow((t - 0.56) / 0.07, 2.0));
            const cannon = smoothstepJS(0.54, 0.90, t);
            rX = 0.024 + thigh * 0.064 + hock * 0.012 - cannon * 0.005;
            rZ = 0.026 + thigh * 0.082 + hock * 0.018 - cannon * 0.005;
            // 後ろ脚特有の飛節（くの字）カーブ
            zOff = Math.sin(t * Math.PI * 1.15) * 0.045 - Math.exp(-Math.pow((t - 0.56) / 0.14, 2.0)) * 0.095;
        } else {
            const shoulder = Math.exp(-Math.pow((t - 0.12) / 0.15, 2.0));
            const knee = Math.exp(-Math.pow((t - 0.52) / 0.06, 2.0));
            const cannon = smoothstepJS(0.50, 0.90, t);
            rX = 0.022 + shoulder * 0.052 + knee * 0.010 - cannon * 0.004;
            rZ = 0.024 + shoulder * 0.062 + knee * 0.012 - cannon * 0.004;
            zOff = Math.sin(t * Math.PI) * 0.018;
        }
        // 上端を丸く閉じて胴体内部にシームレス接合
        const topCap = t < 0.08 ? Math.sin((t / 0.08) * Math.PI * 0.5) : 1.0;
        // 下端はわずかに広がる偶蹄（ひづめ）
        const hoofFlare = t > 0.92 ? (1.0 + (t - 0.92) * 3.5) : 1.0;

        for (let j = 0; j <= radSegs; j++) {
            const v = j / radSegs;
            const ang = v * Math.PI * 2;
            verts.push(Math.cos(ang) * rX * topCap * hoofFlare, y, Math.sin(ang) * rZ * topCap * hoofFlare + zOff);
            uvs.push(t, v);
        }
    }
    for (let i = 0; i < lenSegs; i++) {
        for (let j = 0; j < radSegs; j++) {
            const a = i * (radSegs + 1) + j, b = a + radSegs + 1;
            indices.push(a, b, a + 1, b, b + 1, a + 1);
        }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return ensureOutwardNormals(geo);
}

function createAntlerGroup(side, mat) {
    const g = new THREE.Group();
    const addTine = (pts, r0, r1) => {
        const curve = new THREE.CatmullRomCurve3(pts);
        const geo = new THREE.TubeGeometry(curve, 12, r0, 7, false);
        const pos = geo.attributes.position;
        const ring = 8;
        for (let i = 0; i <= 12; i++) {
            const t = i / 12;
            const c = curve.getPointAt(t);
            const sc = (r0 * (1 - t) + r1 * t) / r0;
            for (let j = 0; j < ring; j++) {
                const idx = i * ring + j;
                pos.setXYZ(idx, c.x + (pos.getX(idx) - c.x) * sc, c.y + (pos.getY(idx) - c.y) * sc, c.z + (pos.getZ(idx) - c.z) * sc);
            }
        }
        geo.computeVertexNormals();
        const m = new THREE.Mesh(geo, mat);
        m.castShadow = true;
        g.add(m);
    };
    // 主幹（優雅に後方〜上方〜内側へ湾曲）
    addTine([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(side * 0.06, 0.14, -0.05),
        new THREE.Vector3(side * 0.15, 0.30, -0.09),
        new THREE.Vector3(side * 0.19, 0.46, -0.02),
        new THREE.Vector3(side * 0.13, 0.56, 0.06)
    ], 0.015, 0.004);
    // 第一枝（眉枝）
    addTine([
        new THREE.Vector3(side * 0.04, 0.09, -0.03),
        new THREE.Vector3(side * 0.07, 0.16, 0.08),
        new THREE.Vector3(side * 0.06, 0.22, 0.15)
    ], 0.010, 0.003);
    // 第二枝
    addTine([
        new THREE.Vector3(side * 0.14, 0.28, -0.08),
        new THREE.Vector3(side * 0.21, 0.38, 0.02),
        new THREE.Vector3(side * 0.20, 0.45, 0.10)
    ], 0.010, 0.003);
    return g;
}

// 高密度シャープファー＆部位別マーキングシェーダー（3Dセルラー小粒鹿の子模様＋ハート型白尻斑）
function createDeerFurMaterial(partType, coatTone, hasSpots, shellLayer = 0) {
    const isShell = shellLayer > 0;
    const mat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: isShell ? 0.92 : 0.86,
        metalness: 0.02,
        transparent: isShell,
        depthWrite: !isShell
    });

    mat.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\nvarying vec3 vDeerLP;\nvarying vec3 vDeerLN;\nvarying vec2 vDeerUV;`)
            .replace('#include <begin_vertex>', `
                #include <begin_vertex>
                vDeerLP = position;
                vDeerLN = normalize(normal);
                vDeerUV = uv;
                ${isShell ? `transformed += normal * ${(shellLayer * 0.0028).toFixed(4)};` : ''}
            `);

        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\nvarying vec3 vDeerLP;\nvarying vec3 vDeerLN;\nvarying vec2 vDeerUV;\n${GLSL_NOISE_LIB}
                // 小粒の鹿の子模様を生成する3Dセルラー距離場
                float deerSpotPattern(vec3 p) {
                    vec3 q = p * vec3(11.5, 13.0, 10.5);
                    vec3 ip = floor(q);
                    vec3 fp = fract(q);
                    float minD = 1.0;
                    for (int dz = -1; dz <= 1; dz++) {
                        for (int dy = -1; dy <= 1; dy++) {
                            for (int dx = -1; dx <= 1; dx++) {
                                vec3 nb = vec3(float(dx), float(dy), float(dz));
                                vec3 cell = ip + nb;
                                vec3 rnd = vec3(
                                    hash31(cell + vec3(1.1, 2.3, 3.7)),
                                    hash31(cell + vec3(7.4, 5.2, 1.9)),
                                    hash31(cell + vec3(3.3, 9.1, 6.5))
                                );
                                float d = length(nb + rnd * 0.72 + 0.14 - fp);
                                minD = min(minD, d);
                            }
                        }
                    }
                    return 1.0 - smoothstep(0.14, 0.28, minD);
                }
            `)
            .replace('#include <color_fragment>', `
                #include <color_fragment>
                // 高密度シャープな毛流れ（体軸方向へ流れる極細ストランド）
                vec3 furCoord = vDeerLP * vec3(135.0, 135.0, 36.0);
                float strand1 = noise3D(furCoord);
                float strand2 = noise3D(furCoord * 2.4 + vec3(11.3));
                float furVal = strand1 * 0.65 + strand2 * 0.35;

                vec3 baseCoat = vec3(${coatTone[0].toFixed(3)}, ${coatTone[1].toFixed(3)}, ${coatTone[2].toFixed(3)});
                vec3 darkSpine = baseCoat * 0.36;
                vec3 paleBelly = vec3(0.84, 0.80, 0.72);
                vec3 col = baseCoat;

                ${partType === 'body' ? `
                    // 背中の正中線・白い腹（首の継ぎ目付近はベース毛色になじませて白帯を防ぐ）
                    float dorsal = smoothstep(0.72, 0.96, vDeerLN.y);
                    float frontFade = 1.0 - smoothstep(0.76, 0.94, vDeerUV.x);
                    float belly = smoothstep(-0.26, -0.82, vDeerLN.y) * frontFade;
                    col = mix(col, darkSpine, dorsal * 0.72);
                    col = mix(col, paleBelly, belly * 0.85);
                    ${hasSpots ? `
                        // 胴体側面のみに並ぶ小粒の夏毛・鹿の子模様
                        float sideMask = smoothstep(0.28, 0.72, abs(vDeerLN.x)) * smoothstep(0.16, 0.36, vDeerUV.x) * (1.0 - smoothstep(0.74, 0.90, vDeerUV.x)) * (1.0 - belly);
                        float spots = deerSpotPattern(vDeerLP) * sideMask;
                        col = mix(col, vec3(0.92, 0.88, 0.78), spots * 0.86);
                    ` : ''}
                    // ニホンジカ特有の白い尻斑＋黒い縁取り
                    float rump = smoothstep(0.14, 0.04, vDeerUV.x) * smoothstep(-0.35, 0.55, vDeerLN.y);
                    float rumpRim = smoothstep(0.19, 0.13, vDeerUV.x) * (1.0 - rump) * smoothstep(-0.25, 0.65, vDeerLN.y);
                    col = mix(col, vec3(0.10, 0.08, 0.07), rumpRim * 0.72);
                    col = mix(col, vec3(0.94, 0.93, 0.89), rump * 0.94);
                ` : partType === 'neck' ? `
                    // うなじの暗線＋喉元の白毛（根元の関節キャップ付近はマスクして白い首輪を完全解消）
                    float neckMid = smoothstep(0.18, 0.42, vDeerUV.x) * (1.0 - smoothstep(0.84, 0.98, vDeerUV.x));
                    float nape = smoothstep(0.45, 0.88, -vDeerLN.z) * neckMid;
                    float throat = smoothstep(0.32, 0.88, vDeerLN.z) * neckMid;
                    col = mix(col, darkSpine, nape * 0.52);
                    col = mix(col, paleBelly, throat * 0.58);
                ` : partType === 'head' ? `
                    // 鼻筋の陰影と顎・喉の白毛（不自然な白い帯は出さない）
                    float bridge = smoothstep(0.45, 0.92, vDeerLN.y) * smoothstep(0.42, 0.92, vDeerUV.x);
                    float chin = smoothstep(-0.25, -0.82, vDeerLN.y);
                    col = mix(col, baseCoat * 0.62, bridge * 0.55);
                    col = mix(col, paleBelly, chin * 0.62);
                ` : `
                    // 四肢：関節上部のキャップは胴体と同色になじませ、下に向かって淡いバフ色・蹄は漆黒
                    float lowerLeg = smoothstep(0.58, 0.90, vDeerUV.x);
                    float hoof = smoothstep(0.91, 0.95, vDeerUV.x);
                    col = mix(col, mix(baseCoat, paleBelly, 0.36), lowerLeg * 0.68);
                    col = mix(col, vec3(0.08, 0.07, 0.065), hoof);
                `}

                // 繊細な毛並みの明暗コントラスト
                col *= (0.76 + 0.42 * furVal);
                diffuseColor.rgb = col;
                ${isShell ? `
                    float cut = ${(0.34 + shellLayer * 0.13).toFixed(2)};
                    float alpha = smoothstep(cut, cut + 0.18, furVal) * ${(0.62 - shellLayer * 0.11).toFixed(2)};
                    if (alpha < 0.05) discard;
                    diffuseColor.a = alpha;
                ` : ''}
            `);
        attachAerialPerspective(shader, false, false);
    };
    return mat;
}

function findSafeDeerSpawn(rand, existing) {
    for (let tries = 0; tries < 60; tries++) {
        const rad = 2.0 + rand() * 11.5;
        const ang = rand() * Math.PI * 2;
        const x = Math.cos(ang) * rad;
        const z = Math.sin(ang) * rad;
        const gy = getTerrainHeight(x, z);
        if (gy < WATER_LEVEL + 0.25) continue;
        let blocked = false;
        for (let o = 0; o < worldObstacles.length; o++) {
            const ob = worldObstacles[o];
            if (Math.hypot(x - ob.x, z - ob.z) < ob.radius + 1.1) { blocked = true; break; }
        }
        if (blocked) continue;
        for (let e = 0; e < existing.length; e++) {
            if (Math.hypot(x - existing[e].x, z - existing[e].z) < 2.4) { blocked = true; break; }
        }
        if (!blocked) return { x, y: gy, z };
    }
    const fx = 6.5, fz = 3.0;
    return { x: fx, y: Math.max(WATER_LEVEL + 0.3, getTerrainHeight(fx, fz)), z: fz };
}

function createYakushimaDeer() {
    const rand = seededRandom(99812);
    const bodyGeo = createSculptedDeerBodyGeometry();
    const neckGeo = createSculptedDeerNeckGeometry();
    const headGeo = createSculptedDeerHeadGeometry();
    const earGeo = createSculptedEarGeometry();
    const frontLimbGeo = createAnatomicalLimbGeometry(false);
    const hindLimbGeo = createAnatomicalLimbGeometry(true);
    const tailGeo = new THREE.ConeGeometry(0.042, 0.16, 10);
    tailGeo.rotateX(-Math.PI * 0.72);
    const eyeGeo = new THREE.SphereGeometry(0.017, 12, 10);
    const noseGeo = new THREE.SphereGeometry(0.023, 12, 10);

    const eyeMat = new THREE.MeshStandardMaterial({ color: 0x0b0908, roughness: 0.08, metalness: 0.25 });
    const noseMat = new THREE.MeshStandardMaterial({ color: 0x161210, roughness: 0.25, metalness: 0.10 });
    const antlerMat = new THREE.MeshStandardMaterial({ color: 0xc2b59b, roughness: 0.72, metalness: 0.04 });
    const innerEarMat = new THREE.MeshStandardMaterial({ color: 0xc9b49c, roughness: 0.9, side: THREE.DoubleSide });

    const deerConfigs = [
        { role: 'stag', scale: 1.04, hasAntlers: true, coat: [0.46, 0.31, 0.18], spots: true },
        { role: 'doe',  scale: 0.92, hasAntlers: false, coat: [0.50, 0.34, 0.20], spots: true },
        { role: 'fawn', scale: 0.68, hasAntlers: false, coat: [0.55, 0.36, 0.20], spots: true }
    ];

    const spawnedPos = [];
    const shellCount = isMobile ? 2 : 4;

    deerConfigs.forEach((cfg, idx) => {
        const bodyMat = createDeerFurMaterial('body', cfg.coat, cfg.spots, 0);
        const neckMat = createDeerFurMaterial('neck', cfg.coat, false, 0);
        const headMat = createDeerFurMaterial('head', cfg.coat, false, 0);
        const limbMat = createDeerFurMaterial('limb', cfg.coat, false, 0);

        const root = new THREE.Group();
        const bodyGroup = new THREE.Group();
        bodyGroup.position.set(0, 0.84, 0);
        root.add(bodyGroup);

        const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
        bodyMesh.castShadow = true;
        bodyMesh.receiveShadow = true;
        bodyGroup.add(bodyMesh);

        // 立体ファーシェル（胴体）
        for (let s = 1; s <= shellCount; s++) {
            const sh = new THREE.Mesh(bodyGeo, createDeerFurMaterial('body', cfg.coat, cfg.spots, s));
            bodyGroup.add(sh);
        }

        // 首グループ
        const neckPivot = new THREE.Group();
        neckPivot.position.set(0, 0.07, 0.34);
        bodyGroup.add(neckPivot);
        const neckMesh = new THREE.Mesh(neckGeo, neckMat);
        neckMesh.castShadow = true;
        neckPivot.add(neckMesh);
        for (let s = 1; s <= Math.min(2, shellCount); s++) {
            neckPivot.add(new THREE.Mesh(neckGeo, createDeerFurMaterial('neck', cfg.coat, false, s)));
        }

        // 頭部グループ
        const headPivot = new THREE.Group();
        headPivot.position.set(0, 0.43, 0.23);
        neckPivot.add(headPivot);
        const headMesh = new THREE.Mesh(headGeo, headMat);
        headMesh.castShadow = true;
        headPivot.add(headMesh);

        // 鼻鏡（吻端に密着）
        const nose = new THREE.Mesh(noseGeo, noseMat);
        nose.scale.set(1.05, 0.85, 0.9);
        nose.position.set(0, -0.028, 0.232);
        headPivot.add(nose);

        // 左右の瞳＆大きくピンと立った木の葉型の耳
        const ears = [];
        [-1, 1].forEach((side) => {
            const eye = new THREE.Mesh(eyeGeo, eyeMat);
            eye.position.set(side * 0.068, 0.032, 0.035);
            headPivot.add(eye);

            const earPivot = new THREE.Group();
            earPivot.position.set(side * 0.056, 0.072, -0.042);
            earPivot.rotation.set(-0.22, side * 0.42, side * -0.52);
            const earOuter = new THREE.Mesh(earGeo, headMat);
            earPivot.add(earOuter);
            const earInner = new THREE.Mesh(earGeo, innerEarMat);
            earInner.scale.set(0.75, 0.82, 0.75);
            earInner.position.set(0, 0.01, 0.008);
            earPivot.add(earInner);
            headPivot.add(earPivot);
            ears.push(earPivot);
        });

        // 雄ジカの立派な枝角
        if (cfg.hasAntlers) {
            [-1, 1].forEach((side) => {
                const ant = createAntlerGroup(side, antlerMat);
                ant.position.set(side * 0.038, 0.095, -0.022);
                headPivot.add(ant);
            });
        }

        // 尾
        const tailPivot = new THREE.Group();
        tailPivot.position.set(0, 0.05, -0.54);
        const tailMesh = new THREE.Mesh(tailGeo, bodyMat);
        tailPivot.add(tailMesh);
        bodyGroup.add(tailPivot);

        // 四肢（bodyGroup配下へ統合し肩・大腿ソケットでシームレス接続）
        const makeLeg = (isHind, x, y, z) => {
            const piv = new THREE.Group();
            piv.position.set(x, y, z);
            const mesh = new THREE.Mesh(isHind ? hindLimbGeo : frontLimbGeo, limbMat);
            mesh.castShadow = true;
            piv.add(mesh);
            bodyGroup.add(piv);
            return piv;
        };
        const legFL = makeLeg(false,  0.115, -0.05,  0.34);
        const legFR = makeLeg(false, -0.115, -0.05,  0.34);
        const legBL = makeLeg(true,   0.125, -0.02, -0.36);
        const legBR = makeLeg(true,  -0.125, -0.02, -0.36);

        const sp = findSafeDeerSpawn(rand, spawnedPos);
        spawnedPos.push(sp);
        root.position.set(sp.x, sp.y, sp.z);
        root.scale.setScalar(cfg.scale);
        const initYaw = rand() * Math.PI * 2;
        root.rotation.y = initYaw;
        state.scene.add(root);

        deerList.push({
            root, bodyGroup, neckPivot, headPivot, tailPivot, ears,
            legs: { fl: legFL, fr: legFR, bl: legBL, br: legBR },
            scale: cfg.scale,
            heading: initYaw,
            targetHeading: initYaw,
            state: idx === 0 ? 'look' : (idx === 1 ? 'rest' : 'graze'),
            stateTimer: idx === 1 ? (10.0 + rand() * 8.0) : (3.5 + rand() * 4.5),
            walkPhase: rand() * Math.PI * 2,
            restBlend: idx === 1 ? 1.0 : 0.0, // 0: 立位, 1: 完全な伏臥（伏せて休む姿勢）
            lookTargetYaw: 0,
            lookChangeTimer: 1.5 + rand() * 2.5,
            grazeLiftPhase: rand() * Math.PI * 2,
            lastStepIdx: 0,
            stepCounter: 0,
            onRock: null,
            jumpData: null,
            seed: rand() * 100.0
        });
    });
}

function updateDeer(dt, elapsed) {
    deerList.forEach((deer) => {
        const pos = deer.root.position;

        // 1) 岩へのジャンプ／岩からの着地アニメーション中
        if (deer.jumpData) {
            const jd = deer.jumpData;
            jd.t += dt / jd.dur;
            const t = Math.min(1.0, jd.t);
            pos.x = jd.sx + (jd.ex - jd.sx) * t;
            pos.z = jd.sz + (jd.ez - jd.sz) * t;
            const linY = jd.sy + (jd.ey - jd.sy) * t;
            pos.y = linY + Math.sin(t * Math.PI) * jd.arc;

            const fold = Math.sin(t * Math.PI);
            deer.legs.fl.rotation.x = -0.85 * fold;
            deer.legs.fr.rotation.x = -0.75 * fold;
            deer.legs.bl.rotation.x = 0.72 * fold;
            deer.legs.br.rotation.x = 0.65 * fold;
            deer.bodyGroup.rotation.x = Math.cos(t * Math.PI) * -0.22;

            if (t >= 1.0) {
                pos.set(jd.ex, jd.ey, jd.ez);
                deer.onRock = jd.destRock;
                deer.jumpData = null;
                deer.bodyGroup.rotation.x = 0;
                deer.state = jd.destRock ? 'look' : 'look';
                deer.stateTimer = jd.destRock ? (4.5 + Math.random() * 5.5) : (2.5 + Math.random() * 3.5);
                if (state.audioEngine) state.audioEngine.playDeerFootstep(pos, 'grass', 1.25);
            }
            return;
        }

        deer.stateTimer -= dt;
        const curGround = getTerrainHeight(pos.x, pos.z);
        const curWaterDepth = WATER_LEVEL - curGround;
        const camDist = state.camera ? pos.distanceTo(state.camera.position) : 99.0;

        // 岩の上にいる場合：周囲を見渡してから安全な陸地へ飛び降りる
        if (deer.onRock) {
            deer.neckPivot.rotation.x += (0.08 - deer.neckPivot.rotation.x) * Math.min(1, dt * 4);
            deer.headPivot.rotation.y = Math.sin(elapsed * 0.9 + deer.seed) * 0.58;
            deer.ears[0].rotation.z = -0.52 + Math.sin(elapsed * 2.4 + deer.seed) * 0.14;
            deer.ears[1].rotation.z =  0.52 + Math.cos(elapsed * 2.9 + deer.seed) * 0.14;
            if (deer.stateTimer <= 0) {
                const rk = deer.onRock;
                let bestLand = null;
                for (let a = 0; a < 8; a++) {
                    const ang = (a / 8) * Math.PI * 2 + deer.heading;
                    const lx = rk.x + Math.cos(ang) * (rk.radius + 1.15);
                    const lz = rk.z + Math.sin(ang) * (rk.radius + 1.15);
                    const ly = getTerrainHeight(lx, lz);
                    if (ly < WATER_LEVEL + 0.12) continue;
                    let hit = false;
                    for (let o = 0; o < worldObstacles.length; o++) {
                        if (Math.hypot(lx - worldObstacles[o].x, lz - worldObstacles[o].z) < worldObstacles[o].radius + 0.75) { hit = true; break; }
                    }
                    if (!hit) { bestLand = { x: lx, y: ly, z: lz, ang }; break; }
                }
                if (bestLand) {
                    deer.heading = Math.atan2(bestLand.x - pos.x, bestLand.z - pos.z);
                    deer.targetHeading = deer.heading;
                    deer.root.rotation.y = deer.heading;
                    deer.jumpData = { sx: pos.x, sy: pos.y, sz: pos.z, ex: bestLand.x, ey: bestLand.y, ez: bestLand.z, arc: 0.65, t: 0, dur: 0.72, destRock: null };
                } else {
                    deer.stateTimer = 2.0;
                }
            }
            return;
        }

        // 2) 伏せる動作（lying_down）・伏せて休む/反芻（rest）・立ち上がる動作（standing_up）
        if (deer.state === 'lying_down' || deer.state === 'rest' || deer.state === 'standing_up') {
            // 伏せている最中にカメラがすぐそばへ近づきすぎたら警戒して立ち上がる
            if (deer.state === 'rest' && camDist < 2.2) {
                deer.state = 'standing_up';
            }

            if (deer.state === 'lying_down') {
                deer.restBlend = Math.min(1.0, deer.restBlend + dt * 0.62);
                if (deer.restBlend >= 1.0) {
                    deer.state = 'rest';
                    deer.stateTimer = 11.0 + Math.random() * 13.0; // 本物のシカのようにゆったり長く休む
                }
            } else if (deer.state === 'rest') {
                deer.restBlend = 1.0;
                if (deer.stateTimer <= 0) {
                    deer.state = 'standing_up';
                }
            } else if (deer.state === 'standing_up') {
                deer.restBlend = Math.max(0.0, deer.restBlend - dt * 0.72);
                if (deer.restBlend <= 0.0) {
                    deer.state = 'look';
                    deer.stateTimer = 2.5 + Math.random() * 3.5;
                }
            }

            const rb = deer.restBlend;
            // 前脚から先に折り畳み、立ち上がるときは後ろ脚から先に伸びる本物のシカの姿勢カーブ
            const isRising = deer.state === 'standing_up';
            const frontFold = isRising
                ? smoothstepJS(0.15, 1.0, rb)
                : smoothstepJS(0.0, 0.85, rb);
            const hindFold = isRising
                ? smoothstepJS(0.0, 0.82, rb)
                : smoothstepJS(0.18, 1.0, rb);

            const breath = Math.sin(elapsed * 1.45 + deer.seed) * 0.011 * rb;
            deer.bodyGroup.position.y = 0.84 - rb * 0.56 + breath;
            // 伏せ始めは前傾、立ち上がり始めは腰が先に上がって前傾する自然なピッチ
            deer.bodyGroup.rotation.x = (frontFold - hindFold) * 0.26;
            // 伏臥時はわずかに体を横へ傾けてリラックス
            deer.bodyGroup.rotation.z = rb * 0.08 * (deer.seed > 50 ? 1 : -1);

            // 脚を腹の下へ滑らかに折りたたむ（前脚は前方〜下へ折り込み、後ろ脚は腹側へ畳む）
            deer.legs.fl.rotation.x = -1.32 * frontFold;
            deer.legs.fr.rotation.x = -1.24 * frontFold;
            deer.legs.bl.rotation.x =  1.28 * hindFold;
            deer.legs.br.rotation.x =  1.22 * hindFold;
            deer.legs.fl.rotation.z =  0.14 * frontFold;
            deer.legs.fr.rotation.z = -0.14 * frontFold;
            deer.legs.bl.rotation.z =  0.18 * hindFold;
            deer.legs.br.rotation.z = -0.18 * hindFold;

            // 伏せている間のゆっくりした周囲の見回し＆反芻（顎・頭の繊細な咀嚼リズム）
            deer.lookChangeTimer -= dt;
            if (deer.lookChangeTimer <= 0) {
                deer.lookChangeTimer = 2.6 + Math.random() * 4.2;
                deer.lookTargetYaw = (Math.random() - 0.5) * 1.15;
            }
            const ruminate = Math.sin(elapsed * 5.2 + deer.seed) * 0.035 * rb;
            deer.neckPivot.rotation.x += (0.06 - deer.neckPivot.rotation.x) * Math.min(1, dt * 3.0);
            deer.headPivot.rotation.x += (0.04 + ruminate - deer.headPivot.rotation.x) * Math.min(1, dt * 5.0);
            deer.headPivot.rotation.y += (deer.lookTargetYaw - deer.headPivot.rotation.y) * Math.min(1, dt * 1.8);

            // 伏せている間も耳だけは常に周囲の音を拾うように独立回転
            deer.ears[0].rotation.z = -0.52 + Math.sin(elapsed * 1.9 + deer.seed) * 0.16;
            deer.ears[1].rotation.z =  0.52 + Math.cos(elapsed * 2.3 + deer.seed) * 0.16;
            deer.ears[0].rotation.y =  0.42 + Math.sin(elapsed * 1.2 + deer.seed) * 0.25;
            deer.ears[1].rotation.y = -0.42 + Math.cos(elapsed * 1.5 + deer.seed) * 0.25;
            deer.tailPivot.rotation.z = Math.sin(elapsed * 1.6 + deer.seed) * 0.08;
            return;
        }

        // 立位時は脚のロール・胴体ロールを滑らかに0へ戻す
        deer.bodyGroup.rotation.x *= 0.9;
        deer.bodyGroup.rotation.z *= 0.9;
        ['fl', 'fr', 'bl', 'br'].forEach(k => { deer.legs[k].rotation.z *= 0.88; });

        // 3) 野生のヤクシカの自然な状態遷移（歩行は全体の約25〜30%、残りは採食・水飲み・警戒見回し・伏臥休息）
        if (deer.stateTimer <= 0) {
            const r = Math.random();
            const isDrySafeSpot = curWaterDepth < -0.22; // 乾いた陸地でのみ伏せて休む
            const streamCenterX = getStreamCenterX(pos.z);
            const distToStream = Math.abs(pos.x - streamCenterX);
            const isNearWater = distToStream < 3.6 && curWaterDepth > -0.38;

            if (deer.state === 'walk') {
                if (isNearWater && r < 0.36) {
                    deer.state = 'drink';
                    deer.stateTimer = 5.5 + Math.random() * 3.5;
                    deer.targetHeading = Math.atan2(streamCenterX - pos.x, (Math.random() - 0.5) * 0.5);
                } else if (isDrySafeSpot && r < 0.26) {
                    deer.state = 'lying_down';
                } else if (r < 0.65) {
                    deer.state = 'graze';
                    deer.stateTimer = 5.0 + Math.random() * 7.5;
                } else {
                    deer.state = 'look';
                    deer.stateTimer = 3.5 + Math.random() * 5.0;
                    deer.lookTargetYaw = (Math.random() - 0.5) * 1.2;
                }
            } else if (deer.state === 'drink') {
                deer.state = r < 0.55 ? 'look' : 'walk';
                deer.stateTimer = r < 0.55 ? (3.0 + Math.random() * 3.5) : (4.5 + Math.random() * 5.0);
                deer.lookTargetYaw = (Math.random() - 0.5) * 1.1;
                if (deer.state === 'walk') {
                    const awayDir = pos.x >= streamCenterX ? 1 : -1;
                    deer.targetHeading = Math.atan2(awayDir, (Math.random() - 0.5) * 0.7);
                }
            } else if (deer.state === 'graze') {
                if (isNearWater && r < 0.22) {
                    deer.state = 'drink';
                    deer.stateTimer = 5.5 + Math.random() * 3.5;
                    deer.targetHeading = Math.atan2(streamCenterX - pos.x, (Math.random() - 0.5) * 0.4);
                } else if (r < 0.48) {
                    // 採食の合間に立ち止まって周囲を警戒・見回す
                    deer.state = 'look';
                    deer.stateTimer = 3.0 + Math.random() * 4.5;
                    deer.lookTargetYaw = (Math.random() - 0.5) * 1.3;
                } else if (isDrySafeSpot && r < 0.68) {
                    deer.state = 'lying_down';
                } else {
                    deer.state = 'walk';
                    deer.stateTimer = 3.2 + Math.random() * 4.8;
                    deer.targetHeading = deer.heading + (Math.random() - 0.5) * 2.0;
                }
            } else { // 'look'
                if (r < 0.45) {
                    deer.state = 'graze';
                    deer.stateTimer = 5.0 + Math.random() * 7.0;
                } else if (isDrySafeSpot && r < 0.64) {
                    deer.state = 'lying_down';
                } else {
                    deer.state = 'walk';
                    deer.stateTimer = 3.2 + Math.random() * 5.0;
                    deer.targetHeading = deer.heading + (Math.random() - 0.5) * 2.2;
                }
            }
        }

        // 川に入りすぎていたら陸地側へ誘導（水没・川スタック防止）
        if (curWaterDepth > 0.10) {
            deer.state = 'walk';
            const sx = getStreamCenterX(pos.z);
            const awayDir = pos.x >= sx ? 1 : -1;
            deer.targetHeading = Math.atan2(awayDir, (Math.random() - 0.5) * 0.4);
        }

        // 4) 行動別の歩行・採食・警戒見回しアニメーション
        if (deer.state === 'walk') {
            // 領域境界の折り返し
            if (Math.hypot(pos.x, pos.z) > 21.0) {
                deer.targetHeading = Math.atan2(-pos.x, -pos.z);
            }
            let dYaw = deer.targetHeading - deer.heading;
            while (dYaw > Math.PI) dYaw -= Math.PI * 2;
            while (dYaw < -Math.PI) dYaw += Math.PI * 2;
            deer.heading += dYaw * Math.min(1, dt * 2.4);
            deer.root.rotation.y = deer.heading;

            const spd = 0.92 * deer.scale;
            let nx = pos.x + Math.sin(deer.heading) * spd * dt;
            let nz = pos.z + Math.cos(deer.heading) * spd * dt;

            // 岩・木との当たり判定（離れる方向は常に許可＋接触時の滑らかな押し出し＋手頃な岩へジャンプ）
            let blocked = false;
            for (let o = 0; o < worldObstacles.length; o++) {
                const ob = worldObstacles[o];
                const curD = Math.hypot(pos.x - ob.x, pos.z - ob.z);
                const nextD = Math.hypot(nx - ob.x, nz - ob.z);
                const safeR = ob.radius + 0.62 * deer.scale;

                if (nextD < safeR) {
                    if (ob.jumpable && curD > safeR * 0.8 && Math.random() < 0.015) {
                        deer.jumpData = {
                            sx: pos.x, sy: pos.y, sz: pos.z,
                            ex: ob.x, ey: ob.topY, ez: ob.z,
                            arc: 0.72, t: 0, dur: 0.76, destRock: ob
                        };
                        return;
                    }
                    if (nextD < curD) {
                        const inv = nextD > 0.001 ? 1.0 / nextD : 1.0;
                        const ox = (nx - ob.x) * inv;
                        const oz = (nz - ob.z) * inv;
                        nx = ob.x + ox * safeR;
                        nz = ob.z + oz * safeR;
                        deer.targetHeading = Math.atan2(ox, oz) + (Math.random() > 0.5 ? 0.6 : -0.6);
                        blocked = true;
                    }
                }
            }

            // 水深制限：膝上(23cm)より深い場所へは進まず、浅くなる方向は許可
            const nextGround = getTerrainHeight(nx, nz);
            const nextWaterDepth = WATER_LEVEL - nextGround;
            if (nextWaterDepth <= 0.23 || nextWaterDepth < curWaterDepth) {
                pos.x = nx;
                pos.z = nz;
                pos.y = nextGround;
            } else if (!blocked) {
                const sx = getStreamCenterX(pos.z);
                deer.targetHeading = Math.atan2(pos.x >= sx ? 1 : -1, (Math.random() - 0.5) * 0.6);
            }

            // 4足歩行サイクル＆発音頻度を25%へ適正化したソフトな草踏み足音
            deer.walkPhase += dt * 4.1;
            const p = deer.walkPhase;
            deer.legs.fl.rotation.x = Math.sin(p) * 0.40;
            deer.legs.br.rotation.x = Math.sin(p + 0.35) * 0.36;
            deer.legs.fr.rotation.x = Math.sin(p + Math.PI) * 0.40;
            deer.legs.bl.rotation.x = Math.sin(p + Math.PI + 0.35) * 0.36;
            deer.bodyGroup.position.y = 0.84 + Math.abs(Math.sin(p)) * 0.022;
            deer.neckPivot.rotation.x += (0.20 - deer.neckPivot.rotation.x) * Math.min(1, dt * 4.0);
            deer.headPivot.rotation.x += (0.05 - deer.headPivot.rotation.x) * Math.min(1, dt * 4.0);
            deer.headPivot.rotation.y *= 0.92;

            const stepIdx = Math.floor(p / Math.PI);
            if (stepIdx !== deer.lastStepIdx) {
                deer.lastStepIdx = stepIdx;
                deer.stepCounter++;
                if (deer.stepCounter % 4 === 0 && state.audioEngine) {
                    const surf = curWaterDepth > 0.02 ? 'water' : 'grass';
                    state.audioEngine.playDeerFootstep(pos, surf, 0.95);
                }
            }
        } else if (deer.state === 'drink') {
            // 川の方へゆっくり向き、首を水面へ下げてリズムよく水を飲む
            ['fl', 'fr', 'bl', 'br'].forEach(k => { deer.legs[k].rotation.x *= 0.88; });
            let dYaw = deer.targetHeading - deer.heading;
            while (dYaw > Math.PI) dYaw -= Math.PI * 2;
            while (dYaw < -Math.PI) dYaw += Math.PI * 2;
            deer.heading += dYaw * Math.min(1, dt * 2.2);
            deer.root.rotation.y = deer.heading;

            const sipCycle = Math.sin(elapsed * 0.72 + deer.seed);
            const swallowLift = sipCycle > 0.78 ? 1.0 : 0.0;
            const lap = Math.sin(elapsed * 5.4 + deer.seed) * 0.038;
            const targetNeckX = swallowLift ? 0.52 : (1.28 + lap);
            const targetHeadX = swallowLift ? 0.08 : (0.28 + lap * 0.6);
            deer.neckPivot.rotation.x += (targetNeckX - deer.neckPivot.rotation.x) * Math.min(1, dt * 3.0);
            deer.headPivot.rotation.x += (targetHeadX - deer.headPivot.rotation.x) * Math.min(1, dt * 3.2);
            deer.headPivot.rotation.y *= 0.9;
            deer.bodyGroup.position.y = 0.82 + Math.sin(elapsed * 1.5 + deer.seed) * 0.006;
        } else if (deer.state === 'graze') {
            // 草を食みながら、時折少し頭を上げて咀嚼・警戒する自然な採食動作
            ['fl', 'fr', 'bl', 'br'].forEach(k => { deer.legs[k].rotation.x *= 0.88; });
            deer.grazeLiftPhase += dt * 0.55;
            const pauseLift = Math.sin(deer.grazeLiftPhase) > 0.68 ? 1.0 : 0.0;
            const chew = Math.sin(elapsed * 4.6 + deer.seed) * 0.055;
            const targetNeckX = pauseLift ? 0.32 : (1.14 + chew);
            const targetHeadX = pauseLift ? (0.08 + chew * 0.5) : 0.34;
            deer.neckPivot.rotation.x += (targetNeckX - deer.neckPivot.rotation.x) * Math.min(1, dt * 2.8);
            deer.headPivot.rotation.x += (targetHeadX - deer.headPivot.rotation.x) * Math.min(1, dt * 3.0);
            deer.headPivot.rotation.y += ((pauseLift ? Math.sin(elapsed * 1.4 + deer.seed) * 0.45 : Math.sin(elapsed * 0.7 + deer.seed) * 0.14) - deer.headPivot.rotation.y) * Math.min(1, dt * 2.2);
            deer.bodyGroup.position.y = 0.84 + Math.sin(elapsed * 1.7 + deer.seed) * 0.008;
        } else {
            // 立ち止まって首をピンと上げ、ゆっくり左右を見回して耳を傾ける（警戒・見回し）
            ['fl', 'fr', 'bl', 'br'].forEach(k => { deer.legs[k].rotation.x *= 0.88; });
            deer.lookChangeTimer -= dt;
            if (deer.lookChangeTimer <= 0) {
                deer.lookChangeTimer = 1.6 + Math.random() * 2.6;
                deer.lookTargetYaw = (Math.random() - 0.5) * 1.35;
            }
            deer.neckPivot.rotation.x += (-0.06 - deer.neckPivot.rotation.x) * Math.min(1, dt * 3.2);
            deer.headPivot.rotation.x += (-0.04 - deer.headPivot.rotation.x) * Math.min(1, dt * 3.2);
            deer.headPivot.rotation.y += (deer.lookTargetYaw - deer.headPivot.rotation.y) * Math.min(1, dt * 2.6);
            deer.bodyGroup.position.y = 0.84 + Math.sin(elapsed * 1.8 + deer.seed) * 0.008;
        }

        // 耳の独立したレーダー回転＆しっぽの微動
        deer.ears[0].rotation.z = -0.52 + Math.sin(elapsed * 2.4 + deer.seed) * 0.12;
        deer.ears[1].rotation.z =  0.52 + Math.cos(elapsed * 2.8 + deer.seed) * 0.12;
        deer.ears[0].rotation.y =  0.42 + Math.sin(elapsed * 1.5 + deer.seed) * 0.22;
        deer.ears[1].rotation.y = -0.42 + Math.cos(elapsed * 1.7 + deer.seed) * 0.22;
        deer.tailPivot.rotation.z = Math.sin(elapsed * 2.2 + deer.seed) * 0.12;
    });
}

export {
    createYakushimaDeer,
    updateDeer
};
