import {
    state,
    isMobile,
    WATER_LEVEL,
    worldObstacles,
    perchPoints,
    deerList,
    birdList,
    fishList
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
// 8. 50倍高精細な森の小鳥たち（一体型スカルプト・屋久島野鳥4種の羽衣計算・止まり木での翼収納＆生態AI）
// ============================================================
// 胴体〜胸〜首〜頭部まで継ぎ目なく滑らかに彫刻された高精細スカルプトメッシュ
function createSculptedBirdBodyGeometry() {
    const lenSegs = isMobile ? 32 : 46;
    const radSegs = isMobile ? 22 : 30;
    const verts = [], uvs = [], indices = [];
    for (let i = 0; i <= lenSegs; i++) {
        const u = i / lenSegs; // 0: 尾の付け根, 0.68: 首のくびれ, 0.85: 頭頂, 1.0: 額〜嘴元
        const z = (u - 0.42) * 0.145;
        let rx, ry, yOff;

        if (u < 0.66) {
            // ふっくらした小鳥の胸・背中・腰（スズメ目プロポーション）
            const t = u / 0.66;
            const bodyProf = Math.sin(Math.pow(t, 0.78) * Math.PI);
            const chestSwell = Math.exp(-Math.pow((t - 0.68) / 0.24, 2.0)) * 0.009;
            const rumpTaper = Math.pow(Math.min(1.0, t / 0.22), 0.65);
            rx = (0.031 * Math.pow(Math.max(0.001, bodyProf), 0.66) + chestSwell * 0.5) * rumpTaper + 0.011 * Math.pow(t, 2.2);
            ry = (0.034 * Math.pow(Math.max(0.001, bodyProf), 0.62) + chestSwell) * rumpTaper + 0.012 * Math.pow(t, 2.2);
            // 胸が下へふっくら張り出し、首元へ向かってわずかに上がる
            yOff = Math.sin(t * Math.PI) * 0.005 - chestSwell * 0.35 + Math.pow(t, 2.4) * 0.022;
        } else {
            // 首のくびれから滑らかに繋がる丸い頭部・頬・額
            const t = (u - 0.66) / 0.34;
            const headDome = Math.sin(Math.pow(t, 0.62) * Math.PI);
            const neckBlend = Math.exp(-Math.pow(t / 0.28, 2.0));
            rx = 0.0245 * Math.pow(Math.max(0.001, headDome), 0.58) + 0.011 * neckBlend;
            ry = 0.0255 * Math.pow(Math.max(0.001, headDome), 0.55) + 0.012 * neckBlend;
            yOff = 0.022 + Math.sin(t * Math.PI * 0.75) * 0.018;
        }

        for (let j = 0; j <= radSegs; j++) {
            const v = j / radSegs;
            const ang = v * Math.PI * 2;
            // 背中側のわずかな丸みと腹側の膨らみ
            const dorsalFlat = Math.sin(ang) > 0 ? 0.94 : 1.06;
            verts.push(Math.cos(ang) * rx, Math.sin(ang) * ry * dorsalFlat + yOff, z);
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

// 止まり木で体側へぴたりと収納された「折りたたみ翼」（雨覆・次列風切・初列風切が美しく重なる）
function createBirdFoldedWingGeometry(side) {
    const uSegs = 14, vSegs = 10;
    const verts = [], uvs = [], indices = [];
    for (let i = 0; i <= uSegs; i++) {
        const u = i / uSegs; // 0: 肩(前), 1: 初列風切の先端(尾の付け根上)
        const z = 0.032 - u * 0.102;
        const widthH = Math.sin(Math.pow(u, 0.65) * Math.PI) * 0.024 * (1.0 - u * 0.25) + 0.002;
        const yCenter = 0.016 - u * 0.010 + Math.sin(u * Math.PI) * 0.006;
        // 胴体の曲面にぴったり密着しながら外側へわずかな厚みを持つシェル形状
        const bodyRadiusAtZ = 0.032 * Math.sin(Math.max(0.08, Math.min(0.95, 0.72 - u * 0.62)) * Math.PI) + 0.004;
        for (let j = 0; j <= vSegs; j++) {
            const v = j / vSegs; // 0: 下縁, 1: 上縁（背側）
            const s = v * 2.0 - 1.0;
            const y = yCenter + s * widthH;
            const arch = Math.cos(s * Math.PI * 0.48);
            const thickness = (0.0075 * (1.0 - u * 0.65)) * arch;
            const x = side * (bodyRadiusAtZ * (0.86 + 0.14 * arch) + thickness);
            verts.push(x, y, z);
            uvs.push(u, v);
        }
    }
    for (let i = 0; i < uSegs; i++) {
        for (let j = 0; j < vSegs; j++) {
            const a = i * (vSegs + 1) + j, b = a + vSegs + 1;
            if (side > 0) indices.push(a, a + 1, b, b, a + 1, b + 1);
            else indices.push(a, b, a + 1, b, b + 1, a + 1);
        }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
}

// 飛翔時に大きく広がる3次元キャンバー付き2層展開翼（雨覆＋14枚の個別風切羽）
function createBirdOpenWingGeometry(side) {
    const pos = [], norm = [], uvs = [];
    const addFeather = (x0, y0, z0, x1, y1, z1, width, uFrac) => {
        const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
        const len = Math.hypot(dx, dy, dz) || 1;
        // 羽の幅方向（主にZ前後方向）
        const wz = width * 0.5;
        const midX = (x0 + x1) * 0.55;
        const midY = (y0 + y1) * 0.55 + 0.004;
        const midZ = (z0 + z1) * 0.55;
        // 羽根を2枚の三角形（基部〜中央〜丸い羽先）で表現
        pos.push(
            x0, y0, z0 + wz * 0.6,  x0, y0, z0 - wz * 0.6,  midX, midY, midZ + wz,
            x0, y0, z0 - wz * 0.6,  midX, midY, midZ - wz,  midX, midY, midZ + wz,
            midX, midY, midZ + wz,  midX, midY, midZ - wz,  x1, y1, z1
        );
        for (let k = 0; k < 9; k++) norm.push(0, 1, 0);
        uvs.push(
            uFrac, 0.0, uFrac, 0.1, uFrac, 0.5,
            uFrac, 0.1, uFrac, 0.6, uFrac, 0.5,
            uFrac, 0.5, uFrac, 0.6, uFrac, 1.0
        );
    };

    // 1) 風切羽（次列〜初列 14枚）
    const primaries = 14;
    for (let f = 0; f < primaries; f++) {
        const t = f / (primaries - 1); // 0: 胴体側(次列), 1: 翼端(初列)
        const rootX = side * (0.012 + t * 0.055);
        const rootZ = 0.018 - Math.pow(t, 1.4) * 0.018;
        const rootY = 0.006 * Math.sin(t * Math.PI);

        const span = 0.068 + Math.sin(Math.pow(t, 0.65) * Math.PI * 0.85) * 0.088;
        const sweep = -0.048 * (1.0 - t * 0.45) - (t > 0.7 ? (t - 0.7) * 0.055 : 0.0);
        const tipX = side * (0.014 + t * 0.075 + span * (0.45 + 0.55 * t));
        const tipZ = rootZ + sweep - (1.0 - t * 0.4) * 0.042;
        const tipY = rootY - 0.008 * Math.pow(t, 1.5) + (t > 0.78 ? (t - 0.78) * 0.025 : 0.0); // 翼端のわずかな反り上がり

        addFeather(rootX, rootY, rootZ, tipX, tipY, tipZ, 0.018 - t * 0.005, t);
    }
    // 2) 雨覆（前縁をふっくら覆う上層）
    for (let c = 0; c < 8; c++) {
        const t = c / 7;
        const rx = side * (0.010 + t * 0.058);
        const rz = 0.024 - t * 0.012;
        const tx = side * (0.024 + t * 0.095);
        const tz = rz - 0.032 * (1.0 - t * 0.35);
        addFeather(rx, 0.007, rz, tx, 0.005, tz, 0.020, t * 0.4);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    return geo;
}

// 12枚の重なり合う本物の扇状尾羽ジオメトリ
function createBirdFanTailGeometry() {
    const pos = [], norm = [], uvs = [];
    const feathers = 12;
    for (let f = 0; f < feathers; f++) {
        const s = (f / (feathers - 1)) * 2.0 - 1.0;
        const x0 = s * 0.006;
        const x1 = s * 0.022;
        const len = 0.082 - Math.abs(s) * 0.007;
        const zMid = -len * 0.55;
        const xMid = (x0 + x1) * 0.52;
        const yStep = (1.0 - Math.abs(s)) * 0.0025;
        const w = 0.0065;
        pos.push(
            x0 - w * 0.5, yStep, 0,  x0 + w * 0.5, yStep, 0,  xMid - w, yStep + 0.002, zMid,
            x0 + w * 0.5, yStep, 0,  xMid + w, yStep + 0.002, zMid,  xMid - w, yStep + 0.002, zMid,
            xMid - w, yStep + 0.002, zMid,  xMid + w, yStep + 0.002, zMid,  x1, yStep + 0.003, -len
        );
        for (let k = 0; k < 9; k++) norm.push(0, 1, 0);
        for (let k = 0; k < 9; k++) uvs.push(Math.abs(s), k >= 6 ? 1.0 : 0.3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    return geo;
}

// 屋久島の野鳥4種（メジロ・ルリビタキ・コマドリ・ヤクシマヤマガラ）の緻密な羽衣＆微細羽枝シェーダー
function createBirdFeatherMaterial(spIdx, partType) {
    const mat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.68,
        metalness: 0.03,
        side: partType === 'body' ? THREE.FrontSide : THREE.DoubleSide
    });

    mat.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\nvarying vec3 vBirdLP;\nvarying vec3 vBirdLN;\nvarying vec2 vBirdUV;`)
            .replace('#include <begin_vertex>', `
                #include <begin_vertex>
                vBirdLP = position;
                vBirdLN = normalize(normal);
                vBirdUV = uv;
            `);

        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\nvarying vec3 vBirdLP;\nvarying vec3 vBirdLN;\nvarying vec2 vBirdUV;\n${GLSL_NOISE_LIB}`)
            .replace('#include <color_fragment>', `
                #include <color_fragment>
                // 微細な羽枝（barbules）と羽毛の鱗状重なりパターン
                float barb = noise3D(vBirdLP * vec3(190.0, 190.0, 75.0));
                float barbFine = noise3D(vBirdLP * vec3(420.0, 420.0, 140.0));
                float quillOverlap = 0.90 + 0.10 * sin(vBirdUV.x * 85.0 + sin(vBirdUV.y * 42.0) * 1.4);
                float featherTex = (0.82 + 0.24 * barb + 0.12 * barbFine) * quillOverlap;

                vec3 col = vec3(0.5);
                float u = vBirdUV.x;
                float ny = vBirdLN.y;
                float nx = abs(vBirdLN.x);

                ${partType === 'body' ? `
                    // 目の位置（左右）からの距離でアイリング・眉斑を精密計算
                    vec3 eyeL = vec3(0.019, 0.037, 0.062);
                    float dEye = length(vec3(abs(vBirdLP.x), vBirdLP.y, vBirdLP.z) - eyeL);
                    float isHead = smoothstep(0.64, 0.74, u);
                    float isBelly = smoothstep(0.12, -0.58, ny);
                    float isThroat = smoothstep(0.55, 0.85, u) * smoothstep(0.20, -0.55, ny);
                    float isFlank = smoothstep(0.45, 0.90, nx) * smoothstep(0.18, 0.56, u) * (1.0 - smoothstep(0.35, 0.72, ny));

                    ${spIdx === 0 ? `
                        // 1. メジロ (Japanese White-eye): 鮮やかウグイス緑の背＋くっきり白いアイリング＋レモン黄色の喉＋淡白の腹
                        vec3 oliveGreen = vec3(0.36, 0.54, 0.14);
                        vec3 yellowThroat = vec3(0.88, 0.84, 0.22);
                        vec3 paleBelly = vec3(0.82, 0.81, 0.76);
                        vec3 buffFlank = vec3(0.66, 0.56, 0.44);
                        col = mix(oliveGreen, paleBelly, isBelly * 0.90);
                        col = mix(col, buffFlank, isFlank * 0.48);
                        col = mix(col, yellowThroat, isThroat * 0.92);
                        // 下尾筒（お尻の下）の黄色
                        float vent = smoothstep(0.24, 0.06, u) * isBelly;
                        col = mix(col, yellowThroat, vent * 0.75);
                        // メジロ最大の象徴：目の周りの純白アイリング＋目先の細い黒線
                        float eyeRing = smoothstep(0.0115, 0.0085, dEye) * smoothstep(0.0042, 0.0060, dEye);
                        float loreBlack = smoothstep(0.010, 0.004, length(vec3(abs(vBirdLP.x), vBirdLP.y, vBirdLP.z) - vec3(0.013, 0.036, 0.072)));
                        col = mix(col, vec3(0.06, 0.06, 0.05), loreBlack * 0.85);
                        col = mix(col, vec3(0.97, 0.98, 0.95), eyeRing * 0.96);
                    ` : spIdx === 1 ? `
                        // 2. ルリビタキ雄 (Red-flanked Bluetail): 深い瑠璃色の頭背＋純白の喉腹＋脇の鮮やかなオレンジ斑＋淡青白の眉斑
                        vec3 cobaltBlue = vec3(0.11, 0.28, 0.62);
                        vec3 royalBlue = vec3(0.16, 0.39, 0.76);
                        vec3 pureWhite = vec3(0.92, 0.92, 0.90);
                        vec3 vividOrange = vec3(0.88, 0.42, 0.10);
                        col = mix(cobaltBlue, royalBlue, smoothstep(0.45, 0.88, ny) * 0.65);
                        col = mix(col, pureWhite, isBelly * 0.94);
                        col = mix(col, pureWhite, isThroat * 0.92);
                        col = mix(col, vividOrange, isFlank * 0.92);
                        // 眉斑（目の上の淡い青白い筋）
                        float supercilium = smoothstep(0.007, 0.002, abs(vBirdLP.y - 0.044)) * smoothstep(0.052, 0.074, vBirdLP.z) * smoothstep(0.008, 0.018, abs(vBirdLP.x));
                        col = mix(col, vec3(0.75, 0.86, 0.96), supercilium * 0.85);
                    ` : spIdx === 2 ? `
                        // 3. コマドリ (Japanese Robin): 鮮やかな柿色（赤橙）の顔胸＋胸の下の黒い横帯＋赤褐色の背＋灰白の腹
                        vec3 rufousBack = vec3(0.56, 0.27, 0.12);
                        vec3 persimmon = vec3(0.88, 0.34, 0.09);
                        vec3 greyBelly = vec3(0.74, 0.75, 0.72);
                        vec3 chestBandCol = vec3(0.08, 0.07, 0.07);
                        col = mix(rufousBack, greyBelly, isBelly * 0.88);
                        float faceChest = smoothstep(0.50, 0.68, u) * (1.0 - smoothstep(0.55, 0.88, ny) * 0.55);
                        col = mix(col, persimmon, faceChest * 0.95);
                        // 胸元のくっきりした黒い帯
                        float blackBand = smoothstep(0.07, 0.02, abs(u - 0.50)) * isBelly;
                        col = mix(col, chestBandCol, blackBand * 0.92);
                    ` : `
                        // 4. ヤクシマヤマガラ (Varied Tit): 漆黒の頭頂と喉＋クリーム色の額と頬＋青灰色の背＋濃い栗色の腹
                        vec3 slateBack = vec3(0.28, 0.34, 0.40);
                        vec3 chestnutBelly = vec3(0.66, 0.31, 0.14);
                        vec3 creamCheek = vec3(0.92, 0.84, 0.66);
                        vec3 jetBlack = vec3(0.07, 0.07, 0.08);
                        col = mix(slateBack, chestnutBelly, isBelly * 0.92);
                        col = mix(col, chestnutBelly, isFlank * 0.88);
                        // 頭頂〜うなじの黒頭巾＋後頭部の小さなクリーム斑
                        float crown = isHead * smoothstep(0.18, 0.52, ny);
                        col = mix(col, jetBlack, crown * 0.95);
                        // 頬の明るいクリーム色
                        float cheek = isHead * smoothstep(0.45, 0.85, nx) * smoothstep(0.38, -0.25, ny);
                        col = mix(col, creamCheek, cheek * 0.92);
                        // 喉の黒いよだれかけ模様
                        float bib = smoothstep(0.62, 0.78, u) * smoothstep(-0.25, -0.78, ny);
                        col = mix(col, jetBlack, bib * 0.94);
                    `}
                ` : `
                    // 翼・尾羽のリアルな風切羽グラデーションと翼帯（wing bar）
                    float wingBar = smoothstep(0.06, 0.015, abs(vBirdUV.x - 0.32)) * smoothstep(0.2, 0.8, vBirdUV.y);
                    ${spIdx === 0 ? `
                        col = mix(vec3(0.26, 0.40, 0.12), vec3(0.16, 0.22, 0.10), vBirdUV.x * 0.85);
                        col = mix(col, vec3(0.68, 0.76, 0.36), wingBar * 0.55);
                    ` : spIdx === 1 ? `
                        col = mix(vec3(0.12, 0.26, 0.54), vec3(0.09, 0.14, 0.24), vBirdUV.x * 0.75);
                        col = mix(col, vec3(0.32, 0.54, 0.84), wingBar * 0.45);
                    ` : spIdx === 2 ? `
                        col = mix(vec3(0.48, 0.24, 0.11), vec3(0.26, 0.14, 0.08), vBirdUV.x * 0.75);
                        col = mix(col, vec3(0.76, 0.46, 0.24), wingBar * 0.40);
                    ` : `
                        col = mix(vec3(0.22, 0.27, 0.33), vec3(0.12, 0.14, 0.17), vBirdUV.x * 0.8);
                        col = mix(col, vec3(0.76, 0.72, 0.62), wingBar * 0.50);
                    `}
                    // 風切羽の繊細な羽軸と筋
                    float rachis = 0.88 + 0.12 * sin(vBirdUV.y * 62.0);
                    col *= rachis;
                `}

                diffuseColor.rgb = col * featherTex;
            `);
        attachAerialPerspective(shader, false, false);
    };
    return mat;
}

function createBirdLegGroup(legMat) {
    const g = new THREE.Group();
    // 細い跗蹠（すね）
    const tarsus = new THREE.Mesh(new THREE.CylinderGeometry(0.0018, 0.0015, 0.036, 6), legMat);
    tarsus.position.set(0, -0.018, -0.002);
    tarsus.rotation.x = 0.15;
    g.add(tarsus);
    // 前3本・後1本の細い趾（ゆび）
    const toeGeo = new THREE.CylinderGeometry(0.0011, 0.0007, 0.016, 5);
    toeGeo.rotateX(Math.PI / 2);
    [-0.42, 0.0, 0.42].forEach((a) => {
        const toe = new THREE.Mesh(toeGeo, legMat);
        toe.position.set(Math.sin(a) * 0.006, -0.036, Math.cos(a) * 0.008);
        toe.rotation.y = a;
        g.add(toe);
    });
    const backToe = new THREE.Mesh(toeGeo, legMat);
    backToe.scale.set(1, 1, 0.85);
    backToe.position.set(0, -0.036, -0.008);
    g.add(backToe);
    return g;
}

const MAX_BIRD_COUNT = 24;
let activeBirdCount = 10;

function createForestBirds() {
    const rand = seededRandom(42077);
    const bodyGeo = createSculptedBirdBodyGeometry();
    const upperBeakGeo = new THREE.ConeGeometry(0.0052, 0.025, 10);
    upperBeakGeo.rotateX(Math.PI / 2);
    const lowerBeakGeo = new THREE.ConeGeometry(0.0040, 0.021, 8);
    lowerBeakGeo.rotateX(Math.PI / 2);

    const eyeGeo = new THREE.SphereGeometry(0.0054, 12, 10);
    const eyeSpecGeo = new THREE.SphereGeometry(0.0018, 6, 6);
    const foldedWingLGeo = createBirdFoldedWingGeometry(1);
    const foldedWingRGeo = createBirdFoldedWingGeometry(-1);
    const openWingLGeo = createBirdOpenWingGeometry(1);
    const openWingRGeo = createBirdOpenWingGeometry(-1);
    const tailGeo = createBirdFanTailGeometry();

    const beakMat = new THREE.MeshStandardMaterial({ color: 0x26211d, roughness: 0.42, metalness: 0.08 });
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.05, metalness: 0.25 });
    const eyeSpecMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const legMat = new THREE.MeshStandardMaterial({ color: 0x3b3129, roughness: 0.85 });

    // 屋久島の野鳥4種（メジロ・ルリビタキ雄・コマドリ・ヤクシマヤマガラ）のマテリアルを事前構築
    const speciesMats = [0, 1, 2, 3].map((sp) => ({
        body: createBirdFeatherMaterial(sp, 'body'),
        wing: createBirdFeatherMaterial(sp, 'wing')
    }));

    for (let i = 0; i < MAX_BIRD_COUNT; i++) {
        const spIdx = i % 4;
        const mats = speciesMats[spIdx];

        const root = new THREE.Group();
        const bodyGroup = new THREE.Group();
        root.add(bodyGroup);

        const bodyMesh = new THREE.Mesh(bodyGeo, mats.body);
        bodyMesh.castShadow = true;
        bodyGroup.add(bodyMesh);

        // 上下に分かれた鋭い嘴
        const upperBeak = new THREE.Mesh(upperBeakGeo, beakMat);
        upperBeak.position.set(0, 0.032, 0.095);
        upperBeak.rotation.x = 0.08;
        bodyGroup.add(upperBeak);
        const lowerBeak = new THREE.Mesh(lowerBeakGeo, beakMat);
        lowerBeak.position.set(0, 0.0285, 0.093);
        lowerBeak.rotation.x = -0.05;
        bodyGroup.add(lowerBeak);

        // 虹彩とキャッチライトを備えた左右の瞳
        [-1, 1].forEach((side) => {
            const eye = new THREE.Mesh(eyeGeo, eyeMat);
            eye.position.set(side * 0.019, 0.037, 0.062);
            bodyGroup.add(eye);
            const spec = new THREE.Mesh(eyeSpecGeo, eyeSpecMat);
            spec.position.set(side * 0.0215, 0.0395, 0.0655);
            bodyGroup.add(spec);
        });

        // 止まり木で体側へぴたりと収納される折りたたみ翼
        const foldedWingL = new THREE.Mesh(foldedWingLGeo, mats.wing);
        const foldedWingR = new THREE.Mesh(foldedWingRGeo, mats.wing);
        bodyGroup.add(foldedWingL, foldedWingR);

        // 飛翔時に大きく広がる展開翼（肩ピボット）
        const openWingL = new THREE.Group();
        openWingL.position.set(0.018, 0.020, 0.014);
        openWingL.add(new THREE.Mesh(openWingLGeo, mats.wing));
        bodyGroup.add(openWingL);

        const openWingR = new THREE.Group();
        openWingR.position.set(-0.018, 0.020, 0.014);
        openWingR.add(new THREE.Mesh(openWingRGeo, mats.wing));
        bodyGroup.add(openWingR);

        // 12枚の重なり合う扇状尾羽
        const tailPivot = new THREE.Group();
        tailPivot.position.set(0, 0.008, -0.056);
        tailPivot.add(new THREE.Mesh(tailGeo, mats.wing));
        bodyGroup.add(tailPivot);

        // 枝を掴む細い脚と指（飛翔時は後ろへ折りたたむ）
        const legsGroup = new THREE.Group();
        legsGroup.position.set(0, -0.022, -0.004);
        const legL = createBirdLegGroup(legMat);
        legL.position.x = 0.011;
        const legR = createBirdLegGroup(legMat);
        legR.position.x = -0.011;
        legsGroup.add(legL, legR);
        root.add(legsGroup);

        // 止まり木を重複なく割り当て（本物の森の鳥と同様に10羽中9羽は枝や岩に止まってスタート）
        let perchIdx = -1;
        if (perchPoints.length > 0) {
            perchIdx = (i * 3) % perchPoints.length;
        }
        const isInitialPerch = i < 9;
        const initP = perchIdx >= 0 ? perchPoints[perchIdx] : { x: (rand() - 0.5) * 10, y: 3.5 + rand() * 4, z: (rand() - 0.5) * 10, type: 'branch' };
        root.position.set(initP.x, initP.y + 0.058, initP.z);
        root.scale.setScalar(1.38 + rand() * 0.22);
        state.scene.add(root);

        root.visible = i < activeBirdCount;
        birdList.push({
            root, bodyGroup, foldedWingL, foldedWingR, openWingL, openWingR, tailPivot, legsGroup,
            speciesIdx: spIdx,
            state: isInitialPerch ? 'perch' : 'fly',
            subAction: 'idle', // 'idle' | 'preen'（羽繕い） | 'forage'（つつき採餌） | 'hop'（枝・岩上ホッピング）
            subTimer: 1.5 + rand() * 3.5,
            wingFold: isInitialPerch ? 1.0 : 0.0, // 1.0: 完全に羽をしまう / 0.0: 翼を広げる
            stateTimer: isInitialPerch ? (7.0 + rand() * 14.0) : (2.0 + rand() * 2.5),
            perchIdx: isInitialPerch ? perchIdx : -1,
            targetPerchIdx: -1,
            perchOrigin: new THREE.Vector3(initP.x, initP.y + 0.058, initP.z),
            hopPhase: 0,
            hopDirX: 0,
            hopDirZ: 0,
            vel: new THREE.Vector3((rand() - 0.5) * 2, 0, (rand() - 0.5) * 2),
            targetPos: new THREE.Vector3(initP.x, initP.y + 2.2, initP.z),
            flapPhase: rand() * Math.PI * 2,
            chirpTimer: 1.5 + rand() * 6.0,
            lookYaw: 0,
            lookTimer: 0.8 + rand() * 1.8,
            seed: rand() * 100.0
        });
    }
}

function setBirdCount(count) {
    activeBirdCount = Math.max(0, Math.min(birdList.length, Math.round(count)));
    for (let i = 0; i < birdList.length; i++) {
        birdList[i].root.visible = i < activeBirdCount;
    }
}

function getActiveBirdCount() {
    return activeBirdCount;
}

function updateBirds(dt, elapsed) {
    birdList.forEach((bird, idx) => {
        if (!bird.root.visible) return;
        bird.stateTimer -= dt;
        bird.chirpTimer -= dt;
        const pos = bird.root.position;

        // さえずり発音（止まり木でさえずることが多い）
        if (bird.chirpTimer <= 0) {
            bird.chirpTimer = bird.state === 'perch' ? (4.0 + Math.random() * 8.0) : (7.0 + Math.random() * 10.0);
            if (state.audioEngine) state.audioEngine.playBirdChirp(pos, bird.speciesIdx);
        }

        // カメラや鹿が至近距離に近づいたら驚いて別の枝へ飛び立つ
        let scared = false;
        if (bird.state === 'perch') {
            if (state.camera && pos.distanceTo(state.camera.position) < 2.4) scared = true;
            for (let d = 0; d < deerList.length; d++) {
                if (pos.distanceTo(deerList[d].root.position) < 2.0) { scared = true; break; }
            }
        }

        // 止まり木では羽を完全に体側へしまい(wingFold -> 1.0)、着地直前からも畳み始める
        const distToLanding = (bird.state === 'fly' && bird.targetPerchIdx >= 0) ? pos.distanceTo(bird.targetPos) : 99.0;
        const targetFold = (bird.state === 'perch' || distToLanding < 0.42) ? 1.0 : 0.0;
        bird.wingFold += (targetFold - bird.wingFold) * Math.min(1, dt * 13.0);
        const openAmt = Math.max(0.0, 1.0 - bird.wingFold);

        // 折りたたみ翼と展開翼の切り替え（止まっている時は展開翼を完全に非表示・収納）
        bird.foldedWingL.visible = bird.wingFold > 0.20;
        bird.foldedWingR.visible = bird.wingFold > 0.20;
        const fScale = Math.min(1.0, bird.wingFold * 1.15);
        bird.foldedWingL.scale.set(fScale, fScale, fScale);
        bird.foldedWingR.scale.set(fScale, fScale, fScale);

        bird.openWingL.visible = (bird.state === 'fly') && openAmt > 0.04;
        bird.openWingR.visible = (bird.state === 'fly') && openAmt > 0.04;
        bird.openWingL.scale.set(openAmt, openAmt, openAmt);
        bird.openWingR.scale.set(openAmt, openAmt, openAmt);

        if (bird.state === 'perch') {
            // 止まっている間は羽を完全にしまい、脚で枝や岩を掴んで多様な野鳥行動を行う
            bird.legsGroup.rotation.x += (0.0 - bird.legsGroup.rotation.x) * Math.min(1, dt * 10.0);
            bird.subTimer -= dt;
            if (bird.subTimer <= 0) {
                const r = Math.random();
                if (r < 0.48) {
                    bird.subAction = 'idle';
                    bird.subTimer = 2.2 + Math.random() * 4.2;
                } else if (r < 0.72) {
                    bird.subAction = 'forage'; // 枝・苔をつつく採餌
                    bird.subTimer = 1.6 + Math.random() * 2.4;
                } else if (r < 0.88) {
                    bird.subAction = 'preen'; // 羽繕い（背中の羽を整える）
                    bird.subTimer = 1.8 + Math.random() * 2.5;
                } else {
                    bird.subAction = 'hop'; // その場でピョンッと小さく向きを変えたり移動するホッピング
                    bird.subTimer = 0.65;
                    bird.hopPhase = 0;
                    const hAng = Math.random() * Math.PI * 2;
                    bird.hopDirX = Math.cos(hAng) * 0.14;
                    bird.hopDirZ = Math.sin(hAng) * 0.14;
                }
            }

            const breathY = Math.sin(elapsed * 4.4 + bird.seed) * 0.003;
            bird.tailPivot.rotation.x = Math.sin(elapsed * 4.0 + bird.seed) * 0.15 + 0.08;

            if (bird.subAction === 'forage') {
                // リズミカルに前傾して枝や苔をつつく採餌動作
                const peck = Math.pow(Math.max(0, Math.sin(elapsed * 11.5 + bird.seed)), 4.0);
                bird.bodyGroup.rotation.x += (0.48 * peck - 0.10 - bird.bodyGroup.rotation.x) * Math.min(1, dt * 14.0);
                bird.bodyGroup.rotation.z *= 0.9;
                bird.bodyGroup.position.y = breathY - peck * 0.014;
            } else if (bird.subAction === 'preen') {
                // 首・体を横へひねって畳んだ翼を細かくつつく羽繕い動作
                const preenSide = (bird.seed % 2 > 1) ? 1 : -1;
                const nibble = Math.sin(elapsed * 18.0 + bird.seed) * 0.08;
                bird.bodyGroup.rotation.y += (preenSide * 0.85 + nibble - bird.bodyGroup.rotation.y) * Math.min(1, dt * 8.0);
                bird.bodyGroup.rotation.x += (0.16 - bird.bodyGroup.rotation.x) * Math.min(1, dt * 8.0);
                bird.bodyGroup.rotation.z += (preenSide * 0.22 - bird.bodyGroup.rotation.z) * Math.min(1, dt * 8.0);
                bird.bodyGroup.position.y = breathY;
            } else if (bird.subAction === 'hop') {
                // 小鳥らしい両足そろえた軽やかなホッピング
                bird.hopPhase = Math.min(1.0, bird.hopPhase + dt * 2.6);
                const arc = Math.sin(bird.hopPhase * Math.PI);
                bird.bodyGroup.position.y = arc * 0.065;
                bird.bodyGroup.rotation.x = -0.22 + arc * 0.28;
                bird.root.rotation.y += dt * 3.5 * ((bird.seed % 2 > 1) ? 1 : -1);
                pos.x = bird.perchOrigin.x + Math.sin(bird.hopPhase * Math.PI) * bird.hopDirX * 0.4;
                pos.z = bird.perchOrigin.z + Math.sin(bird.hopPhase * Math.PI) * bird.hopDirZ * 0.4;
            } else {
                // 羽をしまって落ち着きつつ、きびきびと周囲を見渡す
                bird.bodyGroup.position.y = breathY;
                bird.bodyGroup.rotation.x += (-0.18 - bird.bodyGroup.rotation.x) * Math.min(1, dt * 6.0);
                bird.bodyGroup.rotation.z *= 0.9;
                bird.lookTimer -= dt;
                if (bird.lookTimer <= 0) {
                    bird.lookTimer = 0.8 + Math.random() * 2.1;
                    bird.lookYaw = (Math.random() - 0.5) * 1.45;
                }
                bird.bodyGroup.rotation.y += (bird.lookYaw - bird.bodyGroup.rotation.y) * Math.min(1, dt * 9.0);
            }

            // 十分長く止まったら、近くの別の空いている止まり木へ短いフライトで移動
            if (scared || bird.stateTimer <= 0) {
                bird.state = 'fly';
                const prevPerch = bird.perchIdx;
                bird.perchIdx = -1;
                bird.stateTimer = 3.5 + Math.random() * 3.0;
                bird.vel.set((Math.random() - 0.5) * 2.2, 1.45, (Math.random() - 0.5) * 2.2);

                if (perchPoints.length > 1) {
                    const occupied = new Set(birdList.map(b => b.perchIdx).concat(birdList.map(b => b.targetPerchIdx)));
                    const free = [];
                    for (let p = 0; p < perchPoints.length; p++) {
                        if (p !== prevPerch && !occupied.has(p)) {
                            const dP = Math.hypot(perchPoints[p].x - pos.x, perchPoints[p].z - pos.z);
                            if (dP > 2.2 && dP < 18.0) free.push(p);
                        }
                    }
                    if (free.length > 0) {
                        const pick = free[Math.floor(Math.random() * free.length)];
                        bird.targetPerchIdx = pick;
                        bird.targetPos.set(perchPoints[pick].x, perchPoints[pick].y + 0.058, perchPoints[pick].z);
                    } else {
                        // 空きが少ない場合も必ず別の止まり木を探して着地
                        const fallback = (prevPerch + 1 + Math.floor(Math.random() * (perchPoints.length - 1))) % perchPoints.length;
                        bird.targetPerchIdx = fallback;
                        bird.targetPos.set(perchPoints[fallback].x, perchPoints[fallback].y + 0.058, perchPoints[fallback].z);
                    }
                } else {
                    bird.targetPerchIdx = -1;
                    bird.targetPos.set((Math.random() - 0.5) * 18, 3.0 + Math.random() * 5.0, (Math.random() - 0.5) * 18);
                }
            }
        } else {
            // 短い移動フライト：脚を後ろへ折りたたみ、波状飛行で次の止まり木へ
            bird.legsGroup.rotation.x += (-1.15 - bird.legsGroup.rotation.x) * Math.min(1, dt * 10.0);
            bird.bodyGroup.rotation.y *= 0.85;

            const toTgt = bird.targetPos.clone().sub(pos);
            const dist = toTgt.length();
            const desiredSpd = dist < 2.4 ? (1.2 + dist * 1.35) : 4.4;
            if (dist > 0.01) toTgt.multiplyScalar(desiredSpd / dist);

            // 小鳥特有の波状飛行（着地が近づいたら穏やかに）
            const undulate = Math.sin(elapsed * 5.4 + bird.seed) * 0.48 * Math.min(1.0, dist / 2.5);
            toTgt.y += undulate;

            // 他の小鳥との3D当たり判定（絶対に重ならない分離力）
            for (let j = 0; j < birdList.length; j++) {
                if (j === idx) continue;
                const diff = pos.clone().sub(birdList[j].root.position);
                const d = diff.length();
                if (d > 0.001 && d < 0.78) {
                    toTgt.addScaledVector(diff.normalize(), (0.78 - d) * 6.5);
                }
            }

            bird.vel.lerp(toTgt, Math.min(1, dt * 3.8));
            pos.addScaledVector(bird.vel, dt);
            const groundY = getTerrainHeight(pos.x, pos.z);
            if (bird.targetPerchIdx < 0 && pos.y < groundY + 0.8) {
                pos.y = groundY + 0.8;
                bird.vel.y = Math.abs(bird.vel.y);
            }

            // 進行方向へ滑らかに向きを合わせる
            if (bird.vel.lengthSq() > 0.04) {
                const tgtYaw = Math.atan2(bird.vel.x, bird.vel.z);
                let dy = tgtYaw - bird.root.rotation.y;
                while (dy > Math.PI) dy -= Math.PI * 2;
                while (dy < -Math.PI) dy += Math.PI * 2;
                bird.root.rotation.y += dy * Math.min(1, dt * 7.5);
                bird.bodyGroup.rotation.z = Math.max(-0.52, Math.min(0.52, -dy * 0.65));
                bird.bodyGroup.rotation.x = Math.max(-0.42, Math.min(0.42, -bird.vel.y * 0.14));
            }

            // 力強い羽ばたき＆着地直前のブレーキ羽ばたき
            bird.flapPhase += dt * (dist < 1.6 ? 30.0 : 22.0);
            const flap = Math.sin(bird.flapPhase) * 0.82;
            bird.openWingL.rotation.z = flap;
            bird.openWingR.rotation.z = -flap;
            bird.openWingL.rotation.y = Math.cos(bird.flapPhase) * 0.18;
            bird.openWingR.rotation.y = -Math.cos(bird.flapPhase) * 0.18;

            if (bird.targetPerchIdx >= 0 && dist < 0.28) {
                pos.copy(bird.targetPos);
                bird.perchOrigin.copy(bird.targetPos);
                bird.perchIdx = bird.targetPerchIdx;
                bird.targetPerchIdx = -1;
                bird.state = 'perch';
                bird.subAction = 'idle';
                bird.subTimer = 1.5 + Math.random() * 2.5;
                // 本物の森の野鳥らしく8〜22秒ほどゆったり枝・岩・苔の上で過ごす
                bird.stateTimer = 8.0 + Math.random() * 14.0;
                bird.bodyGroup.rotation.set(-0.18, 0, 0);
            } else if (bird.targetPerchIdx < 0 && (dist < 1.2 || bird.stateTimer <= 0)) {
                // 空中目標が終わったら必ず空いている止まり木を探して降りる
                if (perchPoints.length > 0) {
                    const occupied = new Set(birdList.map(b => b.perchIdx).concat(birdList.map(b => b.targetPerchIdx)));
                    let pick = Math.floor(Math.random() * perchPoints.length);
                    for (let p = 0; p < perchPoints.length; p++) {
                        if (!occupied.has(p)) { pick = p; break; }
                    }
                    bird.targetPerchIdx = pick;
                    bird.targetPos.set(perchPoints[pick].x, perchPoints[pick].y + 0.058, perchPoints[pick].z);
                } else {
                    bird.targetPos.set((Math.random() - 0.5) * 18, 3.0 + Math.random() * 5.0, (Math.random() - 0.5) * 18);
                }
                bird.stateTimer = 4.5;
            }
        }
    });
}

// ============================================================
// 8.5 渓流を泳ぐ20匹のイワナ（岩魚：白点＆白縁の曲線ヒレ＋GPU S字遊泳＆慣性AI）
// ============================================================
function createCharFishBodyGeometry() {
    const lenSegs = 28;
    const radSegs = 16;
    const verts = [];
    const uvs = [];
    const indices = [];

    for (let i = 0; i <= lenSegs; i++) {
        const u = i / lenSegs; // 0: 尾柄, 1: 吻先
        const z = (u - 0.45) * 0.34;
        // 尾柄をすっきり細く絞り、体高のある流線型サケ科プロファイル
        const profile = Math.sin(Math.pow(u, 0.76) * Math.PI);
        const tailPeduncle = u < 0.14 ? (0.28 + 0.72 * (u / 0.14)) : 1.0;
        const rx = 0.024 * Math.pow(Math.max(0.001, profile), 0.65) * tailPeduncle;
        const ry = 0.043 * Math.pow(Math.max(0.001, profile), 0.60) * tailPeduncle;
        for (let j = 0; j <= radSegs; j++) {
            const v = j / radSegs;
            const ang = v * Math.PI * 2;
            verts.push(Math.cos(ang) * rx, Math.sin(ang) * ry, z);
            uvs.push(u, v);
        }
    }
    for (let i = 0; i < lenSegs; i++) {
        for (let j = 0; j < radSegs; j++) {
            const a = i * (radSegs + 1) + j;
            const b = a + radSegs + 1;
            indices.push(a, b, a + 1, b, b + 1, a + 1);
        }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return ensureOutwardNormals(geo);
}

// サケ科・イワナ特有の優雅なフォーク型（緩やかな湾入のある二股）尾びれジオメトリ
function createForkedTailFinGeometry() {
    const uSegs = 8; // 根元(0) -> 後縁(1)
    const vSegs = 12; // 下縁(0) -> 上縁(1)
    const verts = [];
    const uvs = [];
    const indices = [];

    for (let i = 0; i <= uSegs; i++) {
        const u = i / uSegs;
        for (let j = 0; j <= vSegs; j++) {
            const v = j / vSegs;
            const s = v * 2.0 - 1.0; // -1(下) .. +1(上)
            // 付け根は細く、後方に向かって滑らかに扇状に広がる
            const spreadY = (0.010 + Math.pow(u, 0.82) * 0.038) * s;
            // 後縁の中央が緩やかにくびれるフォーク曲線（イワナは浅めの美しい湾入）
            const forkDepth = 0.016 * (1.0 - s * s);
            const tipRound = 0.006 * Math.pow(Math.abs(s), 3.0);
            const maxZ = 0.078 - forkDepth - tipRound;
            const z = -u * maxZ;
            verts.push(0, spreadY, z);
            uvs.push(u, v);
        }
    }
    for (let i = 0; i < uSegs; i++) {
        for (let j = 0; j < vSegs; j++) {
            const a = i * (vSegs + 1) + j;
            const b = a + vSegs + 1;
            indices.push(a, b, a + 1, b, b + 1, a + 1);
        }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
}

// 流線型カーブを持つヒレ生成（背びれ・脂びれ・胸びれ・腹びれ・臀びれ）
// XY平面ではなくYZ平面（垂直）またはXZ平面（水平）で滑らかな曲線輪郭を生成
function createCurvedFinGeometry(baseLenZ, finHeight, sweepBack, isHorizontal = false) {
    const uSegs = 6; // 根元(0) -> 先端(1)
    const vSegs = 8; // 前縁(0) -> 後縁(1)
    const verts = [];
    const uvs = [];
    const indices = [];

    for (let i = 0; i <= uSegs; i++) {
        const u = i / uSegs;
        for (let j = 0; j <= vSegs; j++) {
            const v = j / vSegs;
            // 前縁から後縁にかけて優雅に丸まる曲線輪郭
            const heightProfile = Math.sin(Math.pow(v, 0.65) * Math.PI * 0.92 + 0.08);
            const r = u * finHeight * (0.28 + 0.72 * heightProfile);
            const z = (0.5 - v) * baseLenZ * (1.0 - u * 0.25) - u * sweepBack;
            if (isHorizontal) {
                // 胸びれ・腹びれ（外側へ広がる）
                verts.push(r, -u * 0.004 * Math.sin(v * Math.PI), z);
            } else {
                // 背びれ・脂びれ・臀びれ（上下に広がる）
                verts.push(0, r, z);
            }
            uvs.push(u, v);
        }
    }
    for (let i = 0; i < uSegs; i++) {
        for (let j = 0; j < vSegs; j++) {
            const a = i * (vSegs + 1) + j;
            const b = a + vSegs + 1;
            indices.push(a, b, a + 1, b, b + 1, a + 1);
        }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
}

const MAX_FISH_COUNT = 40;
let activeFishCount = 20;

// 魚のジャンプ設定（平均15秒・分散30秒² → 標準偏差 √30 ≈ 5.48秒）
let fishJumpMeanSec = 15.0;
const FISH_JUMP_VARIANCE = 30.0;
let fishJumpTimer = 6.0;
let splashGroup = null;
const splashDroplets = [];
const splashRipples = [];
let dropletGeo = null;
let dropletMat = null;
let rippleGeo = null;

function sampleJumpInterval() {
    if (fishJumpMeanSec <= 0) return Infinity;
    const std = Math.sqrt(FISH_JUMP_VARIANCE);
    // Box-Muller 法で正規分布サンプリング
    const u1 = Math.max(1e-6, Math.random());
    const u2 = Math.random();
    const z = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
    return Math.max(2.0, fishJumpMeanSec + z * std);
}

function ensureSplashFX() {
    if (splashGroup || !state.scene) return;
    splashGroup = new THREE.Group();
    splashGroup.name = 'fish-splash-fx';
    dropletGeo = new THREE.SphereGeometry(0.016, 5, 4);
    dropletMat = new THREE.MeshBasicMaterial({
        color: 0xeaf8ff,
        transparent: true,
        opacity: 0.85,
        depthWrite: false
    });
    rippleGeo = new THREE.RingGeometry(0.06, 0.095, 24);
    rippleGeo.rotateX(-Math.PI / 2);
    state.scene.add(splashGroup);
}

function spawnWaterSplash(x, z, count = 14, power = 1.0) {
    ensureSplashFX();
    if (!splashGroup) return;

    // 飛沫パーティクル
    for (let i = 0; i < count; i++) {
        const ang = Math.random() * Math.PI * 2;
        const hSpd = (0.35 + Math.random() * 0.95) * power;
        const vSpd = (1.15 + Math.random() * 1.45) * power;
        const mesh = new THREE.Mesh(dropletGeo, dropletMat);
        mesh.position.set(x + Math.cos(ang) * 0.04, WATER_LEVEL + 0.02, z + Math.sin(ang) * 0.04);
        const sc = 0.65 + Math.random() * 0.85;
        mesh.scale.setScalar(sc);
        splashGroup.add(mesh);
        splashDroplets.push({
            mesh,
            vx: Math.cos(ang) * hSpd,
            vy: vSpd,
            vz: Math.sin(ang) * hSpd,
            life: 0,
            maxLife: 0.42 + Math.random() * 0.25
        });
    }

    // 広がる水面波紋リング
    const ringMat = new THREE.MeshBasicMaterial({
        color: 0xdff6ff,
        transparent: true,
        opacity: 0.62 * Math.min(1.0, power),
        side: THREE.DoubleSide,
        depthWrite: false
    });
    const ring = new THREE.Mesh(rippleGeo, ringMat);
    ring.position.set(x, WATER_LEVEL + 0.012, z);
    splashGroup.add(ring);
    splashRipples.push({
        mesh: ring,
        mat: ringMat,
        life: 0,
        maxLife: 1.35 + Math.random() * 0.4,
        growSpeed: 1.45 + power * 0.65
    });
}

function updateSplashFX(dt) {
    for (let i = splashDroplets.length - 1; i >= 0; i--) {
        const d = splashDroplets[i];
        d.life += dt;
        if (d.life >= d.maxLife || d.mesh.position.y < WATER_LEVEL - 0.02) {
            splashGroup.remove(d.mesh);
            splashDroplets.splice(i, 1);
            continue;
        }
        d.vy -= 9.2 * dt;
        d.mesh.position.x += d.vx * dt;
        d.mesh.position.y += d.vy * dt;
        d.mesh.position.z += d.vz * dt;
        const fade = 1.0 - d.life / d.maxLife;
        d.mesh.scale.setScalar(Math.max(0.2, fade));
    }

    for (let i = splashRipples.length - 1; i >= 0; i--) {
        const r = splashRipples[i];
        r.life += dt;
        if (r.life >= r.maxLife) {
            splashGroup.remove(r.mesh);
            r.mat.dispose();
            splashRipples.splice(i, 1);
            continue;
        }
        const t = r.life / r.maxLife;
        const sc = 1.0 + t * 5.2 * r.growSpeed;
        r.mesh.scale.set(sc, 1, sc);
        r.mat.opacity = 0.58 * (1.0 - t) * (1.0 - t);
    }
}

function setFishJumpInterval(meanSec) {
    fishJumpMeanSec = Math.max(0, meanSec);
    fishJumpTimer = fishJumpMeanSec <= 0 ? Infinity : Math.min(fishJumpTimer, sampleJumpInterval());
}

function createStreamCharFish() {
    const rand = seededRandom(61616);
    const bodyGeo = createCharFishBodyGeometry();
    const tailGeo = createForkedTailFinGeometry();
    const dorsalGeo = createCurvedFinGeometry(0.056, 0.044, 0.022, false);
    const adiposeGeo = createCurvedFinGeometry(0.022, 0.015, 0.012, false);
    const analGeo = createCurvedFinGeometry(0.036, 0.030, 0.016, false);
    const pecGeo = createCurvedFinGeometry(0.026, 0.058, 0.024, true);
    const pelvicGeo = createCurvedFinGeometry(0.020, 0.036, 0.016, true);
    const eyeGeo = new THREE.SphereGeometry(0.0055, 10, 8);
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.1, metalness: 0.2 });

    for (let i = 0; i < MAX_FISH_COUNT; i++) {
        const uSwimPhase = { value: rand() * Math.PI * 2 };
        const uSwimAmp = { value: 0.65 };

        const applySwimShader = (mat, mode) => {
            // mode: 'body' | 'finPlain' | 'finWhiteEdge'
            mat.onBeforeCompile = (shader) => {
                shader.uniforms.uSwimPhase = uSwimPhase;
                shader.uniforms.uSwimAmp = uSwimAmp;
                shader.vertexShader = shader.vertexShader
                    .replace('#include <common>', `#include <common>\nuniform float uSwimPhase;\nuniform float uSwimAmp;\nvarying vec3 vFishLP;\nvarying vec3 vFishLN;\nvarying vec2 vFishUV;`)
                    .replace('#include <begin_vertex>', `
                        #include <begin_vertex>
                        vFishLP = position;
                        vFishLN = normalize(normal);
                        vFishUV = uv;
                        // 亜体節回游型（Subcarangiform）の滑らかな進行波（体後半がしなやかにS字にくねる）
                        float s = clamp((0.16 - position.z) / 0.36, 0.0, 1.0);
                        float env = 0.002 + 0.007 * s + 0.038 * s * s;
                        transformed.x += sin(uSwimPhase - s * 5.2) * env * uSwimAmp;
                    `);
                if (mode === 'body') {
                    shader.fragmentShader = shader.fragmentShader
                        .replace('#include <common>', `#include <common>\nvarying vec3 vFishLP;\nvarying vec3 vFishLN;\nvarying vec2 vFishUV;\n${GLSL_NOISE_LIB}`)
                        .replace('#include <color_fragment>', `
                            #include <color_fragment>
                            // イワナ特有のオリーブ褐色の背・銀白〜淡橙の腹・クリーム色の白点
                            vec3 backCol = vec3(0.15, 0.19, 0.13);
                            vec3 sideCol = vec3(0.36, 0.38, 0.31);
                            vec3 bellyCol = vec3(0.76, 0.75, 0.68);
                            float bMask = smoothstep(-0.22, 0.55, vFishLN.y);
                            vec3 fCol = mix(bellyCol, sideCol, smoothstep(-0.35, 0.18, vFishLN.y));
                            fCol = mix(fCol, backCol, smoothstep(0.15, 0.68, vFishLN.y));
                            // うっすらしたパーマークと微細な鱗の輝き
                            float parr = smoothstep(0.35, 0.85, sin(vFishLP.z * 58.0)) * smoothstep(0.25, 0.85, abs(vFishLN.x)) * 0.18;
                            fCol *= (1.0 - parr);
                            float spotN = noise3D(vFishLP * 82.0 + vec3(2.4));
                            float spot = smoothstep(0.74, 0.83, spotN) * bMask;
                            fCol = mix(fCol, vec3(0.90, 0.86, 0.70), spot * 0.88);
                            diffuseColor.rgb = fCol;
                        `);
                } else {
                    const hasWhiteEdge = mode === 'finWhiteEdge' ? '1.0' : '0.0';
                    shader.fragmentShader = shader.fragmentShader
                        .replace('#include <common>', `#include <common>\nvarying vec3 vFishLP;\nvarying vec3 vFishLN;\nvarying vec2 vFishUV;`)
                        .replace('#include <color_fragment>', `
                            #include <color_fragment>
                            // 放射状の鰭条（fin rays）の繊細な筋模様
                            float rays = 0.86 + 0.14 * sin(vFishUV.y * 54.0);
                            vec3 rootCol = vec3(0.26, 0.25, 0.20);
                            vec3 tipCol  = vec3(0.46, 0.43, 0.34);
                            vec3 finCol = mix(rootCol, tipCol, vFishUV.x) * rays;

                            // イワナ特有の胸びれ・腹びれ・臀びれ前縁のくっきりした白い縁取り
                            float whiteEdge = ${hasWhiteEdge} * (1.0 - smoothstep(0.04, 0.16, vFishUV.y)) * smoothstep(0.05, 0.25, vFishUV.x);
                            finCol = mix(finCol, vec3(0.94, 0.94, 0.90), whiteEdge * 0.92);

                            diffuseColor.rgb = finCol;
                            // 根元はしっかり、先端に向かって繊細に透ける半透明膜
                            diffuseColor.a *= mix(0.88, 0.34, pow(vFishUV.x, 1.35)) + whiteEdge * 0.35;
                        `);
                }
            };
        };

        const bodyMat = new THREE.MeshStandardMaterial({ color: 0x3b4235, roughness: 0.30, metalness: 0.20 });
        applySwimShader(bodyMat, 'body');

        const plainFinMat = new THREE.MeshStandardMaterial({
            color: 0x5c5749,
            roughness: 0.45,
            transparent: true,
            opacity: 0.88,
            depthWrite: false,
            side: THREE.DoubleSide
        });
        applySwimShader(plainFinMat, 'finPlain');

        const whiteEdgeFinMat = new THREE.MeshStandardMaterial({
            color: 0x625a48,
            roughness: 0.42,
            transparent: true,
            opacity: 0.90,
            depthWrite: false,
            side: THREE.DoubleSide
        });
        applySwimShader(whiteEdgeFinMat, 'finWhiteEdge');

        const root = new THREE.Group();
        root.add(new THREE.Mesh(bodyGeo, bodyMat));

        // 瞳（左右）
        [-1, 1].forEach((side) => {
            const eye = new THREE.Mesh(eyeGeo, eyeMat);
            eye.position.set(side * 0.015, 0.010, 0.132);
            root.add(eye);
        });

        // 尾びれ（尾柄に自然に接合されたフォーク型尾びれ）
        const tailMesh = new THREE.Mesh(tailGeo, plainFinMat);
        tailMesh.position.set(0, 0, -0.145);
        root.add(tailMesh);

        // 背びれ＋サケ科特有の小さな脂びれ
        const dorsalMesh = new THREE.Mesh(dorsalGeo, plainFinMat);
        dorsalMesh.position.set(0, 0.036, -0.005);
        root.add(dorsalMesh);

        const adiposeMesh = new THREE.Mesh(adiposeGeo, plainFinMat);
        adiposeMesh.position.set(0, 0.022, -0.095);
        root.add(adiposeMesh);

        // 臀びれ（下向き・白縁付き）
        const analMesh = new THREE.Mesh(analGeo, whiteEdgeFinMat);
        analMesh.scale.y = -1;
        analMesh.position.set(0, -0.025, -0.088);
        root.add(analMesh);

        // 左右の胸びれ・腹びれ（白縁付き・胸びれはホバリング時の姿勢制御用に保存）
        const pecMeshes = [];
        [-1, 1].forEach((side) => {
            const pecMesh = new THREE.Mesh(pecGeo, whiteEdgeFinMat);
            pecMesh.scale.x = side;
            pecMesh.position.set(side * 0.020, -0.022, 0.058);
            pecMesh.rotation.set(0.08, 0, side * -0.32);
            root.add(pecMesh);
            pecMeshes.push({ mesh: pecMesh, side });

            const pelvMesh = new THREE.Mesh(pelvicGeo, whiteEdgeFinMat);
            pelvMesh.scale.x = side;
            pelvMesh.position.set(side * 0.014, -0.032, -0.022);
            pelvMesh.rotation.set(0.05, 0, side * -0.42);
            root.add(pelvMesh);
        });

        // 渓流の深みに初期配置（岩の内部を避ける）
        let fx = 0, fy = WATER_LEVEL - 0.28, fz = 0;
        for (let tries = 0; tries < 35; tries++) {
            fz = -20.0 + rand() * 40.0;
            fx = getStreamCenterX(fz) + (rand() - 0.5) * 4.0;
            const by = getTerrainHeight(fx, fz);
            if (WATER_LEVEL - by <= 0.30) continue;
            let insideRock = false;
            for (let o = 0; o < worldObstacles.length; o++) {
                const ob = worldObstacles[o];
                if (Math.hypot(fx - ob.x, fz - ob.z) < ob.radius + 0.42) {
                    insideRock = true;
                    break;
                }
            }
            if (!insideRock) {
                fy = Math.min(WATER_LEVEL - 0.15, by + 0.16 + rand() * Math.max(0.06, WATER_LEVEL - by - 0.32));
                break;
            }
        }

        const sc = 0.85 + rand() * 0.55;
        root.scale.setScalar(sc);
        root.position.set(fx, fy, fz);
        const streamSlopeX = getStreamCenterX(fz - 1.0) - getStreamCenterX(fz);
        const initHeading = Math.atan2(streamSlopeX, -1.0);
        root.rotation.y = initHeading;
        root.visible = i < activeFishCount;
        state.scene.add(root);

        fishList.push({
            root,
            pecMeshes,
            uSwimPhase,
            uSwimAmp,
            swimPhase: rand() * Math.PI * 2,
            heading: initHeading,
            targetHeading: initHeading,
            vel: new THREE.Vector3(0, 0, -0.08),
            roll: 0,
            homeX: fx,
            homeZ: fz,
            targetX: fx,
            targetY: fy,
            targetZ: fz,
            state: 'hold', // 'hold'（流れに定位） / 'dart'（素早く移動） / 'rise'（水面付近へ浮上）
            stateTimer: 1.5 + rand() * 5.0,
            speed: 0.25,
            driftSeed: rand() * 100.0
        });
    }
}

function setFishCount(count) {
    activeFishCount = Math.max(0, Math.min(fishList.length, Math.round(count)));
    for (let i = 0; i < fishList.length; i++) {
        fishList[i].root.visible = i < activeFishCount;
    }
}

function getActiveFishCount() {
    return activeFishCount;
}

function updateFish(dt, elapsed) {
    updateSplashFX(dt);

    // 平均 fishJumpMeanSec・分散30秒² で1匹だけ自然にジャンプさせる
    if (fishJumpMeanSec > 0 && activeFishCount > 0) {
        fishJumpTimer -= dt;
        if (fishJumpTimer <= 0) {
            const candidates = fishList.filter((f) =>
                f.root.visible &&
                f.state !== 'jump' &&
                (WATER_LEVEL - getTerrainHeight(f.root.position.x, f.root.position.z)) > 0.34
            );
            if (candidates.length > 0) {
                const chosen = candidates[Math.floor(Math.random() * candidates.length)];
                chosen.state = 'jump';
                chosen.jumpExited = false;
                chosen.jumpHeading = chosen.heading;
                const fwdSpd = 0.72 + Math.random() * 0.38;
                chosen.vel.set(
                    Math.sin(chosen.jumpHeading) * fwdSpd,
                    2.05 + Math.random() * 0.45, // 到達高さ 0.21〜0.32m（体長相応）
                    Math.cos(chosen.jumpHeading) * fwdSpd
                );
                chosen.root.position.y = Math.max(chosen.root.position.y, WATER_LEVEL - 0.14);
            }
            fishJumpTimer = sampleJumpInterval();
        }
    }

    fishList.forEach((fish, idx) => {
        if (!fish.root.visible) return;

        // ジャンプ中の物理放物線アニメーション
        if (fish.state === 'jump') {
            const pos = fish.root.position;
            const prevY = pos.y;
            fish.vel.y -= 9.8 * dt;
            pos.x += fish.vel.x * dt;
            pos.y += fish.vel.y * dt;
            pos.z += fish.vel.z * dt;

            // 水面を割って飛び出した瞬間
            if (!fish.jumpExited && prevY < WATER_LEVEL && pos.y >= WATER_LEVEL) {
                fish.jumpExited = true;
                spawnWaterSplash(pos.x, pos.z, 10, 0.78);
                if (state.audioEngine && state.audioEngine.playFishSplash) {
                    state.audioEngine.playFishSplash(pos, 'exit', 0.85);
                }
            }

            // 着水した瞬間
            if (fish.jumpExited && prevY >= WATER_LEVEL && pos.y < WATER_LEVEL) {
                spawnWaterSplash(pos.x, pos.z, 18, 1.05);
                if (state.audioEngine && state.audioEngine.playFishSplash) {
                    state.audioEngine.playFishSplash(pos, 'entry', 1.05);
                }
                fish.state = 'dart';
                fish.stateTimer = 1.6 + Math.random() * 1.4;
                fish.vel.y = -0.32;
                fish.vel.x *= 0.45;
                fish.vel.z *= 0.45;
                fish.homeX = pos.x;
                fish.homeZ = pos.z;
                return;
            }

            // 進行方向に合わせた自然なピッチ（上昇: 頭上 / 頂点: 水平 / 下降: 頭下）
            const hSpd = Math.hypot(fish.vel.x, fish.vel.z) || 0.001;
            fish.root.rotation.y = fish.jumpHeading;
            fish.root.rotation.x = Math.max(-0.95, Math.min(0.95, -Math.atan2(fish.vel.y, hSpd)));
            fish.root.rotation.z = Math.sin(elapsed * 22.0 + idx) * 0.14;

            // 空中での身震い（尾のうねりを強く・速く）
            fish.swimPhase += dt * 19.5;
            fish.uSwimPhase.value = fish.swimPhase;
            fish.uSwimAmp.value += (1.28 - fish.uSwimAmp.value) * Math.min(1, dt * 10.0);
            return;
        }

        fish.stateTimer -= dt;
        const pos = fish.root.position;

        // 鹿やカメラがすぐ近くに寄ったら驚いて深みへ逃げる
        let startled = false;
        if (state.camera && pos.distanceTo(state.camera.position) < 2.6) {
            startled = true;
        } else {
            for (let d = 0; d < deerList.length; d++) {
                if (pos.distanceTo(deerList[d].root.position) < 2.2) {
                    startled = true;
                    break;
                }
            }
        }

        if (startled || fish.stateTimer <= 0) {
            const r = Math.random();
            if (startled || (fish.state === 'hold' && r < 0.62)) {
                fish.state = 'dart';
                fish.stateTimer = startled ? (1.8 + Math.random() * 1.4) : (2.6 + Math.random() * 2.4);
                fish.speed = startled ? 1.55 : (0.72 + Math.random() * 0.35);
                for (let tries = 0; tries < 16; tries++) {
                    const nz = Math.max(-22, Math.min(22, pos.z + (Math.random() - 0.52) * 8.0));
                    const nx = getStreamCenterX(nz) + (Math.random() - 0.5) * 4.0;
                    const by = getTerrainHeight(nx, nz);
                    if (WATER_LEVEL - by <= 0.34) continue;
                    let hitsRock = false;
                    for (let o = 0; o < worldObstacles.length; o++) {
                        const ob = worldObstacles[o];
                        if (Math.hypot(nx - ob.x, nz - ob.z) < ob.radius + 0.48) {
                            hitsRock = true;
                            break;
                        }
                    }
                    if (!hitsRock) {
                        fish.targetX = nx;
                        fish.targetZ = nz;
                        fish.targetY = Math.min(WATER_LEVEL - 0.16, by + 0.16 + Math.random() * Math.max(0.08, (WATER_LEVEL - by) - 0.34));
                        break;
                    }
                }
            } else if (fish.state === 'hold' && r < 0.86) {
                fish.state = 'rise';
                fish.stateTimer = 1.8 + Math.random() * 1.4;
                fish.speed = 0.62;
                fish.targetX = pos.x + (Math.random() - 0.5) * 0.9;
                fish.targetZ = pos.z - 0.7;
                fish.targetY = WATER_LEVEL - 0.11;
            } else {
                fish.state = 'hold';
                fish.stateTimer = 2.8 + Math.random() * 5.2;
                fish.speed = 0.22;
                const by = getTerrainHeight(pos.x, pos.z);
                fish.homeX = pos.x;
                fish.homeZ = pos.z;
                fish.targetX = pos.x;
                fish.targetZ = pos.z;
                fish.targetY = Math.min(WATER_LEVEL - 0.18, by + 0.22);
            }
        }

        // 慣性ベースの滑らかな速度制御（ピタッと停止する現象を完全解消）
        let desiredVx = 0, desiredVy = 0, desiredVz = 0;
        const s = fish.driftSeed;

        if (fish.state === 'hold') {
            // 流れに逆らいながら、常に生きた魚のように微小に前後・左右・上下へ漂う（ステーションキーピング）
            const driftX = fish.homeX + Math.sin(elapsed * 0.72 + s) * 0.24 + Math.cos(elapsed * 1.35 + s * 1.7) * 0.08;
            const driftZ = fish.homeZ + Math.cos(elapsed * 0.58 + s * 1.3) * 0.28 + Math.sin(elapsed * 1.15 + s) * 0.09;
            const driftY = fish.targetY + Math.sin(elapsed * 0.95 + s * 2.1) * 0.045;

            desiredVx = (driftX - pos.x) * 0.85;
            desiredVz = (driftZ - pos.z) * 0.85;
            desiredVy = (driftY - pos.y) * 1.25;

            const streamSlopeX = getStreamCenterX(pos.z - 1.0) - getStreamCenterX(pos.z);
            fish.targetHeading = Math.atan2(streamSlopeX, -1.0)
                + Math.sin(elapsed * 0.85 + s) * 0.16
                + Math.max(-0.35, Math.min(0.35, desiredVx * 0.9));
        } else {
            const dx = fish.targetX - pos.x;
            const dy = fish.targetY - pos.y;
            const dz = fish.targetZ - pos.z;
            const dist = Math.hypot(dx, dz);

            // 目的地に近づくにつれて滑らかに減速（急停止しない）
            const arriveFactor = Math.min(1.0, dist / 1.15);
            const curSpd = fish.speed * (0.22 + 0.78 * arriveFactor);
            if (dist > 0.06) {
                desiredVx = (dx / dist) * curSpd;
                desiredVz = (dz / dist) * curSpd;
                fish.targetHeading = Math.atan2(dx, dz);
            }
            desiredVy = dy * 1.85;

            if (dist < 0.28) {
                fish.state = 'hold';
                fish.homeX = pos.x;
                fish.homeZ = pos.z;
                fish.stateTimer = 2.2 + Math.random() * 4.0;
            }
        }

        // 速度ベクトルの滑らかな慣性補間
        const accel = fish.state === 'hold' ? 2.1 : 3.2;
        fish.vel.x += (desiredVx - fish.vel.x) * Math.min(1, dt * accel);
        fish.vel.y += (desiredVy - fish.vel.y) * Math.min(1, dt * accel);
        fish.vel.z += (desiredVz - fish.vel.z) * Math.min(1, dt * accel);

        // 群れ（Boids）ステアリング: 分離（重なり防止）・整列（向きを合わせる）・集合（緩やかに集まる）
        let sepX = 0, sepY = 0, sepZ = 0;
        let aliX = 0, aliZ = 0, aliCount = 0;
        let cohX = 0, cohZ = 0, cohCount = 0;
        const myR = 0.22 * fish.root.scale.x;

        for (let j = 0; j < fishList.length; j++) {
            if (j === idx) continue;
            const other = fishList[j];
            if (!other.root.visible || other.state === 'jump') continue;
            const op = other.root.position;
            const dxF = pos.x - op.x;
            const dyF = pos.y - op.y;
            const dzF = pos.z - op.z;
            const dF = Math.hypot(dxF, dyF, dzF);
            if (dF < 0.0001 || dF > 3.6) continue;

            // 分離（近いほど穏やかに距離をとる）
            if (dF < 0.78) {
                const w = (0.78 - dF) / 0.78;
                sepX += (dxF / dF) * w * 1.35;
                sepY += (dyF / dF) * w * 0.45;
                sepZ += (dzF / dF) * w * 1.35;
            }
            // 整列（仲間の進行方向に合わせる）
            if (dF < 2.8) {
                aliX += other.vel.x;
                aliZ += other.vel.z;
                aliCount++;
            }
            // 集合（群れの中心へ緩やかに寄る）
            if (dF < 3.6) {
                cohX += op.x;
                cohZ += op.z;
                cohCount++;
            }
        }

        if (aliCount > 0) {
            fish.vel.x += ((aliX / aliCount) - fish.vel.x) * Math.min(1, dt * 0.75);
            fish.vel.z += ((aliZ / aliCount) - fish.vel.z) * Math.min(1, dt * 0.75);
        }
        if (cohCount > 0) {
            const cx = cohX / cohCount;
            const cz = cohZ / cohCount;
            fish.vel.x += (cx - pos.x) * Math.min(1, dt * 0.24);
            fish.vel.z += (cz - pos.z) * Math.min(1, dt * 0.24);
        }
        fish.vel.x += sepX * dt * 2.2;
        fish.vel.y += sepY * dt * 1.8;
        fish.vel.z += sepZ * dt * 2.2;

        // 過大な速度による振動防止（ソフトクランプ）
        const curHSpd = Math.hypot(fish.vel.x, fish.vel.z);
        const maxHSpd = fish.state === 'dart' ? 0.95 : 0.48;
        if (curHSpd > maxHSpd) {
            const k = maxHSpd / curHSpd;
            fish.vel.x *= k;
            fish.vel.z *= k;
        }
        fish.vel.y = Math.max(-0.45, Math.min(0.45, fish.vel.y));

        // 川の中の岩に対する滑らかな回避ステアリング力（手前で回り込む）
        for (let o = 0; o < worldObstacles.length; o++) {
            const ob = worldObstacles[o];
            const rx = pos.x - ob.x;
            const rz = pos.z - ob.z;
            const rDist = Math.hypot(rx, rz);
            const avoidR = ob.radius + 0.68;
            if (rDist > 0.0001 && rDist < avoidR) {
                const nxR = rx / rDist;
                const nzR = rz / rDist;
                const push = (avoidR - rDist) / avoidR;
                const tangSign = (idx % 2 === 0) ? 1 : -1;
                fish.vel.x += (nxR * 1.6 + (-nzR) * tangSign * 0.7) * push * dt * 2.4;
                fish.vel.z += (nzR * 1.6 + (nxR) * tangSign * 0.7) * push * dt * 2.4;
            }
        }

        let candX = pos.x + fish.vel.x * dt;
        let candZ = pos.z + fish.vel.z * dt;

        // 魚同士のハード当たり判定（絶対に重ならない）
        for (let j = 0; j < fishList.length; j++) {
            if (j === idx) continue;
            const other = fishList[j];
            if (!other.root.visible || other.state === 'jump') continue;
            const op = other.root.position;
            const minSep = myR + 0.22 * other.root.scale.x;
            const dxF = candX - op.x;
            const dzF = candZ - op.z;
            const dF = Math.hypot(dxF, dzF);
            if (dF < minSep && Math.abs(pos.y - op.y) < 0.16) {
                const inv = dF > 0.0001 ? 1.0 / dF : 1.0;
                const nxF = dF > 0.0001 ? dxF * inv : (idx > j ? 1 : -1);
                const nzF = dF > 0.0001 ? dzF * inv : 0;
                const pushOut = (minSep - dF) * 0.55;
                candX += nxF * pushOut;
                candZ += nzF * pushOut;
            }
        }

        // ハード当たり判定：絶対に岩の内部へ進入させない
        for (let o = 0; o < worldObstacles.length; o++) {
            const ob = worldObstacles[o];
            const dxO = candX - ob.x;
            const dzO = candZ - ob.z;
            const dO = Math.hypot(dxO, dzO);
            const hardR = ob.radius + 0.30;
            if (dO < hardR) {
                const invD = dO > 0.0001 ? 1.0 / dO : 1.0;
                const nxO = dO > 0.0001 ? dxO * invD : 1.0;
                const nzO = dO > 0.0001 ? dzO * invD : 0.0;
                candX = ob.x + nxO * hardR;
                candZ = ob.z + nzO * hardR;
                // 岩に向かう速度成分を打ち消して表面沿いに滑らせる
                const vn = fish.vel.x * nxO + fish.vel.z * nzO;
                if (vn < 0) {
                    fish.vel.x -= nxO * vn * 1.2;
                    fish.vel.z -= nzO * vn * 1.2;
                }
                if (fish.state === 'hold') {
                    fish.homeX = candX + nxO * 0.25;
                    fish.homeZ = candZ + nzO * 0.25;
                }
            }
        }

        const by = getTerrainHeight(candX, candZ);
        if (WATER_LEVEL - by > 0.22) {
            pos.x = candX;
            pos.z = candZ;
        } else {
            // 岸に近づいたら滑らかに川の中央方向へ押し戻す
            const cx = getStreamCenterX(pos.z);
            fish.vel.x += Math.sign(cx - pos.x) * 0.6 * dt;
            fish.homeX = pos.x + Math.sign(cx - pos.x) * 0.5;
        }
        pos.y += fish.vel.y * dt;

        // 水面・川底クランプ
        const curBed = getTerrainHeight(pos.x, pos.z);
        pos.y = Math.max(curBed + 0.10, Math.min(WATER_LEVEL - 0.10, pos.y));

        // 滑らかな旋回とバンク角（旋回時のロール傾き）＆ピッチ
        // 滑らかな旋回（角速度上限で急回転・10Hz振動を完全に防止）
        let diff = fish.targetHeading - fish.heading;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const maxTurn = 2.4 * dt;
        const turnRate = Math.max(-maxTurn, Math.min(maxTurn, diff * Math.min(1, dt * 3.0)));
        fish.heading += turnRate;
        fish.root.rotation.y = fish.heading;

        const targetRoll = Math.max(-0.24, Math.min(0.24, -diff * 0.3));
        fish.roll += (targetRoll - fish.roll) * Math.min(1, dt * 4.0);
        fish.root.rotation.z = fish.roll;
        fish.root.rotation.x += (Math.max(-0.24, Math.min(0.24, -fish.vel.y * 0.4)) - fish.root.rotation.x) * Math.min(1, dt * 5.0);

        // イワナ（亜体節回游型）のゆったり滑らかなS字遊泳＋胸びれの姿勢制御（パドリング）
        const horizSpd = Math.hypot(fish.vel.x, fish.vel.z);
        const absDiff = Math.min(0.55, Math.abs(diff));
        const swimFreq = 3.1 + Math.min(3.6, horizSpd * 3.0) + Math.sin(elapsed * 0.9 + s) * 0.35;
        const swimAmp = 0.58 + Math.min(0.58, horizSpd * 0.42) + absDiff * 0.16;
        fish.swimPhase += dt * swimFreq;
        fish.uSwimPhase.value = fish.swimPhase;
        fish.uSwimAmp.value += (swimAmp - fish.uSwimAmp.value) * Math.min(1, dt * 4.2);

        if (fish.pecMeshes) {
            const isDart = fish.state === 'dart';
            const scullFreq = isDart ? 4.2 : 2.8;
            const scullAmp = isDart ? 0.12 : 0.28;
            for (let pi = 0; pi < fish.pecMeshes.length; pi++) {
                const pm = fish.pecMeshes[pi];
                const wave = Math.sin(elapsed * scullFreq + s + pi * 0.9);
                pm.mesh.rotation.y = pm.side * (isDart ? -0.35 : (-0.08 + wave * scullAmp));
                pm.mesh.rotation.z = pm.side * (-0.30 + wave * scullAmp * 0.45);
            }
        }
    });
}

export {
    createForestBirds,
    updateBirds,
    setBirdCount,
    getActiveBirdCount,
    createStreamCharFish,
    updateFish,
    setFishCount,
    getActiveFishCount,
    setFishJumpInterval
};
