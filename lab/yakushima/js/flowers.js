import {
    state,
    WATER_LEVEL,
    worldObstacles
} from './state.js';
import {
    seededRandom,
    getStreamCenterX,
    getTerrainHeight
} from './utils.js';

const THREE = window.THREE;

let flowerRootGroup = null;
const animatedClusters = [];

export const flowerCounts = {
    rhodo: 6,
    violet: 22,
    jewelweed: 14,
    lily: 8
};

// ------------------------------------------------------------
// プロシージャル植物テクスチャ（葉脈・色ムラ・先端グラデーション）
// white-rain-lily-822795.json の veins:0.72 / variation:0.58 等を参考
// ------------------------------------------------------------
function createBotanicalLeafTexture(baseHex, tipHex, veinStrength = 0.72, variation = 0.58) {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');

    const grad = ctx.createLinearGradient(0, 256, 0, 0);
    grad.addColorStop(0.0, '#1f381c');
    grad.addColorStop(0.35, baseHex);
    grad.addColorStop(0.85, baseHex);
    grad.addColorStop(1.0, tipHex);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 256);

    // 微細な色ムラ
    const rand = seededRandom(822795);
    const patchCount = Math.floor(24 * variation);
    for (let i = 0; i < patchCount; i++) {
        const px = rand() * 128;
        const py = rand() * 256;
        const r = 10 + rand() * 28;
        const g = ctx.createRadialGradient(px, py, 0, px, py, r);
        const light = rand() > 0.45 ? 'rgba(255,252,235,0.08)' : 'rgba(18,35,16,0.12)';
        g.addColorStop(0, light);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(px - r, py - r, r * 2, r * 2);
    }

    // 中央脈＋側脈
    ctx.strokeStyle = `rgba(180,210,155,${0.18 + veinStrength * 0.25})`;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(64, 256);
    ctx.lineTo(64, 6);
    ctx.stroke();

    ctx.lineWidth = 1.0;
    ctx.strokeStyle = `rgba(165,200,145,${0.08 + veinStrength * 0.18})`;
    for (let y = 230; y > 24; y -= 18) {
        ctx.beginPath();
        ctx.moveTo(64, y);
        ctx.quadraticCurveTo(38, y - 10, 8, y - 22);
        ctx.moveTo(64, y);
        ctx.quadraticCurveTo(90, y - 10, 120, y - 22);
        ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.encoding = THREE.sRGBEncoding;
    tex.anisotropy = 4;
    return tex;
}

function createStemCurve(height, leanX, leanZ, bend = 0.35) {
    return new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(leanX * bend, height * 0.38, leanZ * bend),
        new THREE.Vector3(leanX * 0.85, height * 0.72, leanZ * 0.85),
        new THREE.Vector3(leanX, height, leanZ)
    ]);
}

function createLanceLeafGeometry(width, length, droop = 0.12, twist = 0.18) {
    const geo = new THREE.PlaneGeometry(width, length, 3, 8);
    geo.translate(0, length * 0.5, 0);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const t = y / length;
        const wProf = Math.sin(Math.pow(t, 0.78) * Math.PI);
        let nx = x * (0.14 + 0.96 * wProf);
        const archZ = -t * t * length * droop * 2.1 + Math.abs(x) * 0.28;
        const ang = t * twist;
        const rx = nx * Math.cos(ang) - archZ * Math.sin(ang);
        const rz = nx * Math.sin(ang) + archZ * Math.cos(ang);
        pos.setXYZ(i, rx, y * 0.96, rz);
    }
    geo.computeVertexNormals();
    return geo;
}

function createPetalGeometry(width, length, cup = 0.02, curl = 0.03) {
    const geo = new THREE.PlaneGeometry(width, length, 4, 6);
    geo.translate(0, length * 0.5, 0);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const t = y / length;
        const wProf = Math.sin(Math.pow(t, 0.65) * Math.PI);
        const nx = x * (0.22 + 0.9 * wProf);
        const z = -Math.pow(t, 2.0) * curl + Math.pow(Math.abs(x / (width * 0.5 || 1)), 2.0) * cup;
        pos.setXYZ(i, nx, y, z);
    }
    geo.computeVertexNormals();
    return geo;
}

// ------------------------------------------------------------
// 1. ヤクシマシャクナゲ（対岸の根元）
// ------------------------------------------------------------
function createRhododendronCluster(rand, leafGeo, petalGeo, mats) {
    const group = new THREE.Group();
    const branchCount = 3 + Math.floor(rand() * 2);

    for (let b = 0; b < branchCount; b++) {
        const bAngle = (b / branchCount) * Math.PI * 2 + (rand() - 0.5) * 0.65;
        const bDist = 0.08 + rand() * 0.14;
        const bHeight = 0.34 + rand() * 0.28;
        const branchGroup = new THREE.Group();
        branchGroup.position.set(Math.cos(bAngle) * bDist, 0, Math.sin(bAngle) * bDist);

        const curve = createStemCurve(bHeight, Math.cos(bAngle) * 0.18, Math.sin(bAngle) * 0.18, 0.42);
        const stem = new THREE.Mesh(new THREE.TubeGeometry(curve, 6, 0.02, 6, false), mats.bark);
        stem.castShadow = true;
        branchGroup.add(stem);

        const tip = curve.getPoint(1);
        const leafGroup = new THREE.Group();
        leafGroup.position.copy(tip);

        const leafCount = 10 + Math.floor(rand() * 4);
        for (let l = 0; l < leafCount; l++) {
            const la = (l / leafCount) * Math.PI * 2 + rand() * 0.3;
            const ring = l < 5 ? 0.58 : 0.98;
            const leaf = new THREE.Mesh(leafGeo, mats.rhodoLeaf);
            leaf.rotation.order = 'YXZ';
            leaf.rotation.y = la;
            leaf.rotation.x = ring + (rand() - 0.5) * 0.16;
            leaf.scale.setScalar(0.85 + rand() * 0.32);
            leaf.castShadow = true;
            leaf.receiveShadow = true;
            leafGroup.add(leaf);
        }

        // 5〜7輪の花房（それぞれ5弁の花冠＋雄しべ）
        const blossomCount = 5 + Math.floor(rand() * 3);
        for (let f = 0; f < blossomCount; f++) {
            const fa = (f / blossomCount) * Math.PI * 2 + rand() * 0.35;
            const fr = 0.03 + rand() * 0.06;
            const fy = 0.06 + rand() * 0.06;
            const flower = new THREE.Group();
            flower.position.set(Math.cos(fa) * fr, fy, Math.sin(fa) * fr);
            flower.rotation.set(Math.PI * 0.18 + (rand() - 0.5) * 0.35, fa, 0);

            const pMat = f % 2 === 0 ? mats.rhodoPetalLight : mats.rhodoPetalPink;
            for (let p = 0; p < 5; p++) {
                const petal = new THREE.Mesh(petalGeo, pMat);
                petal.rotation.order = 'YXZ';
                petal.rotation.y = (p / 5) * Math.PI * 2;
                petal.rotation.x = 0.68;
                flower.add(petal);
            }
            const stamen = new THREE.Mesh(new THREE.SphereGeometry(0.013, 6, 5), mats.stamen);
            stamen.position.y = 0.018;
            flower.add(stamen);

            leafGroup.add(flower);
        }

        branchGroup.add(leafGroup);
        group.add(branchGroup);
    }

    return group;
}

// ------------------------------------------------------------
// 2. スミレ（手前の水辺・苔の隙間）
// ------------------------------------------------------------
function createVioletCluster(rand, leafGeo, petalGeo, mats) {
    const group = new THREE.Group();
    const leafCount = 4 + Math.floor(rand() * 3);
    for (let i = 0; i < leafCount; i++) {
        const ang = (i / leafCount) * Math.PI * 2 + rand() * 0.45;
        const leaf = new THREE.Mesh(leafGeo, mats.smallLeaf);
        leaf.rotation.order = 'YXZ';
        leaf.rotation.y = ang;
        leaf.rotation.x = 1.05 + (rand() - 0.5) * 0.25;
        leaf.position.set(Math.cos(ang) * 0.025, 0.015, Math.sin(ang) * 0.025);
        leaf.scale.setScalar(0.55 + rand() * 0.25);
        group.add(leaf);
    }

    const flowerCount = 2 + Math.floor(rand() * 2);
    for (let f = 0; f < flowerCount; f++) {
        const h = 0.11 + rand() * 0.06;
        const curve = createStemCurve(h, (rand() - 0.5) * 0.07, (rand() - 0.5) * 0.07, 0.45);
        group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 5, 0.004, 5, false), mats.stem));

        const head = new THREE.Group();
        head.position.copy(curve.getPoint(1));
        head.rotation.set(Math.PI * 0.34 + rand() * 0.2, rand() * Math.PI * 2, 0);

        for (let p = 0; p < 5; p++) {
            const petal = new THREE.Mesh(petalGeo, mats.violetPetal);
            petal.rotation.order = 'YXZ';
            petal.rotation.y = (p / 5) * Math.PI * 2;
            petal.rotation.x = 1.25;
            petal.scale.set(0.75, p === 2 ? 1.25 : 0.95, 1.0);
            head.add(petal);
        }
        head.add(new THREE.Mesh(new THREE.SphereGeometry(0.008, 6, 5), mats.violetCenter));
        group.add(head);
    }

    return group;
}

// ------------------------------------------------------------
// 3. ツリフネソウ（手前の湿った水辺）
// ------------------------------------------------------------
function createJewelweedCluster(rand, leafGeo, mats) {
    const group = new THREE.Group();
    const stemCount = 1 + Math.floor(rand() * 2);
    const bellGeo = new THREE.ConeGeometry(0.026, 0.06, 7, 1, false);
    bellGeo.rotateX(Math.PI * 0.65);

    for (let s = 0; s < stemCount; s++) {
        const h = 0.28 + rand() * 0.18;
        const curve = createStemCurve(h, (rand() - 0.5) * 0.16, (rand() - 0.5) * 0.16, 0.46);
        group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 7, 0.0065, 5, false), mats.stem));

        for (let l = 0; l < 4; l++) {
            const pt = curve.getPoint(0.32 + l * 0.16);
            const leaf = new THREE.Mesh(leafGeo, mats.smallLeaf);
            leaf.position.copy(pt);
            leaf.rotation.order = 'YXZ';
            leaf.rotation.y = l * 1.9 + rand() * 0.5;
            leaf.rotation.x = 0.95;
            leaf.scale.setScalar(0.65 + rand() * 0.2);
            group.add(leaf);
        }

        const top = curve.getPoint(1);
        const blooms = 1 + (rand() > 0.4 ? 1 : 0);
        for (let b = 0; b < blooms; b++) {
            const ba = rand() * Math.PI * 2;
            const flower = new THREE.Mesh(bellGeo, mats.jewelPetal);
            flower.position.set(
                top.x + Math.cos(ba) * 0.036,
                top.y - 0.018 - b * 0.032,
                top.z + Math.sin(ba) * 0.036
            );
            flower.rotation.y = ba;

            const spur = new THREE.Mesh(new THREE.ConeGeometry(0.008, 0.034, 6), mats.jewelSpur);
            spur.position.set(0, 0.014, -0.03);
            spur.rotation.x = -Math.PI * 0.65;
            flower.add(spur);

            group.add(flower);
        }
    }

    return group;
}

// ------------------------------------------------------------
// 4. タマスダレ / White Rain Lily（JSONリファレンス準拠の精密造形）
// ------------------------------------------------------------
function createRainLilyCluster(rand, leafGeo, petalGeo, mats) {
    const group = new THREE.Group();

    // 放射状に立ち上がってしなやかに垂れる線形の葉（14〜17本）
    const leafCount = 13 + Math.floor(rand() * 5);
    for (let i = 0; i < leafCount; i++) {
        const ang = (i / leafCount) * Math.PI * 2 + (rand() - 0.5) * 0.35;
        const leaf = new THREE.Mesh(leafGeo, mats.lilyLeaf);
        leaf.rotation.order = 'YXZ';
        leaf.rotation.y = ang;
        leaf.rotation.x = 0.26 + rand() * 0.42;
        leaf.scale.set(0.55 + rand() * 0.2, 0.85 + rand() * 0.38, 1.0);
        leaf.castShadow = true;
        group.add(leaf);
    }

    // すっと伸びる花茎と、星形に開く6弁の白い花（1〜2輪）
    const bloomCount = 1 + (rand() > 0.35 ? 1 : 0);
    for (let b = 0; b < bloomCount; b++) {
        const h = 0.26 + rand() * 0.09;
        const curve = createStemCurve(h, (rand() - 0.5) * 0.09, (rand() - 0.5) * 0.09, 0.46);
        group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 6, 0.0055, 6, false), mats.stem));

        const flower = new THREE.Group();
        flower.position.copy(curve.getPoint(1));
        flower.rotation.set((rand() - 0.5) * 0.25, rand() * Math.PI * 2, (rand() - 0.5) * 0.25);

        for (let p = 0; p < 6; p++) {
            const petal = new THREE.Mesh(petalGeo, mats.lilyPetal);
            petal.rotation.order = 'YXZ';
            petal.rotation.y = (p / 6) * Math.PI * 2;
            petal.rotation.x = 0.92;
            flower.add(petal);
        }

        // 黄金色の雄しべ6本
        for (let s = 0; s < 6; s++) {
            const sa = (s / 6) * Math.PI * 2;
            const anther = new THREE.Mesh(new THREE.SphereGeometry(0.006, 5, 4), mats.stamen);
            anther.position.set(Math.cos(sa) * 0.015, 0.022, Math.sin(sa) * 0.015);
            flower.add(anther);
        }
        group.add(flower);
    }

    return group;
}

export function rebuildFlowers() {
    if (!state.scene) return;
    if (flowerRootGroup) {
        state.scene.remove(flowerRootGroup);
        flowerRootGroup = null;
    }
    animatedClusters.length = 0;

    const rand = seededRandom(20261220);
    const rootGroup = new THREE.Group();
    rootGroup.name = 'yakushima-flowers';

    const rhodoLeafTex = createBotanicalLeafTexture('#2e592d', '#497a3e', 0.72, 0.58);
    const lilyLeafTex = createBotanicalLeafTexture('#31612b', '#7fa66a', 0.72, 0.58);

    const mats = {
        bark: new THREE.MeshStandardMaterial({ color: 0x816953, roughness: 0.9 }),
        stem: new THREE.MeshStandardMaterial({ color: 0x456b38, roughness: 0.8 }),
        rhodoLeaf: new THREE.MeshStandardMaterial({
            map: rhodoLeafTex,
            roughness: 0.52,
            metalness: 0.03,
            side: THREE.DoubleSide
        }),
        smallLeaf: new THREE.MeshStandardMaterial({
            map: rhodoLeafTex,
            roughness: 0.72,
            side: THREE.DoubleSide
        }),
        lilyLeaf: new THREE.MeshStandardMaterial({
            map: lilyLeafTex,
            roughness: 0.82,
            side: THREE.DoubleSide
        }),
        rhodoPetalLight: new THREE.MeshStandardMaterial({
            color: 0xfff3f6,
            roughness: 0.48,
            emissive: 0x221018,
            emissiveIntensity: 0.22,
            side: THREE.DoubleSide
        }),
        rhodoPetalPink: new THREE.MeshStandardMaterial({
            color: 0xf2adc5,
            roughness: 0.48,
            emissive: 0x240f1a,
            emissiveIntensity: 0.22,
            side: THREE.DoubleSide
        }),
        violetPetal: new THREE.MeshStandardMaterial({
            color: 0x9b72d0,
            roughness: 0.52,
            emissive: 0x1a0e29,
            emissiveIntensity: 0.28,
            side: THREE.DoubleSide
        }),
        violetCenter: new THREE.MeshStandardMaterial({ color: 0xfff3c4, roughness: 0.5 }),
        jewelPetal: new THREE.MeshStandardMaterial({
            color: 0xd96ba0,
            roughness: 0.48,
            emissive: 0x260c1b,
            emissiveIntensity: 0.26,
            side: THREE.DoubleSide
        }),
        jewelSpur: new THREE.MeshStandardMaterial({ color: 0xa64475, roughness: 0.58 }),
        lilyPetal: new THREE.MeshStandardMaterial({
            color: 0xfffcf0,
            roughness: 0.42,
            emissive: 0x242116,
            emissiveIntensity: 0.28,
            side: THREE.DoubleSide
        }),
        stamen: new THREE.MeshStandardMaterial({ color: 0xf5d76e, roughness: 0.5 })
    };

    const rhodoLeafGeo = createLanceLeafGeometry(0.11, 0.34, 0.14, 0.18);
    const lilyLeafGeo = createLanceLeafGeometry(0.036, 0.32, 0.22, 0.54);
    const smallLeafGeo = createLanceLeafGeometry(0.085, 0.16, 0.12, 0.1);
    const rhodoPetalGeo = createPetalGeometry(0.048, 0.085, 0.015, 0.025);
    const violetPetalGeo = createPetalGeometry(0.036, 0.056, 0.008, 0.012);
    const lilyPetalGeo = createPetalGeometry(0.042, 0.095, 0.012, 0.028);

    // 1) 対岸の根元にヤクシマシャクナゲ
    const treeAnchors = worldObstacles
        .filter((o) => o && (o.type === 'tree' || o.type === 'trunk') && o.x < getStreamCenterX(o.z) - 1.5 && o.z > -10 && o.z < 12)
        .slice(0, 14);

    let placedRhodo = 0;
    for (let i = 0; i < treeAnchors.length && placedRhodo < flowerCounts.rhodo; i++) {
        const anchor = treeAnchors[i % treeAnchors.length];
        const ang = (rand() - 0.5) * 1.4;
        const dist = (anchor.r || 0.75) + 0.55 + rand() * 0.45;
        const x = anchor.x + Math.cos(ang) * dist;
        const z = anchor.z + Math.sin(ang) * dist;
        if (x > getStreamCenterX(z) - 1.0) continue;
        const y = getTerrainHeight(x, z);
        if (y < WATER_LEVEL + 0.2) continue;

        const shrub = createRhododendronCluster(rand, rhodoLeafGeo, rhodoPetalGeo, mats);
        shrub.position.set(x, y - 0.02, z);
        shrub.rotation.y = rand() * Math.PI * 2;
        shrub.scale.setScalar(1.3 + rand() * 0.35);
        rootGroup.add(shrub);
        animatedClusters.push({ obj: shrub, phase: rand() * Math.PI * 2, amp: 0.015 });
        placedRhodo++;
    }
    let guard = 0;
    while (placedRhodo < flowerCounts.rhodo && guard < 80) {
        guard++;
        const z = -7.0 + rand() * 15.0;
        const x = getStreamCenterX(z) - (2.6 + rand() * 4.8);
        const y = getTerrainHeight(x, z);
        if (y < WATER_LEVEL + 0.2) continue;
        const shrub = createRhododendronCluster(rand, rhodoLeafGeo, rhodoPetalGeo, mats);
        shrub.position.set(x, y - 0.02, z);
        shrub.rotation.y = rand() * Math.PI * 2;
        shrub.scale.setScalar(1.25 + rand() * 0.35);
        rootGroup.add(shrub);
        animatedClusters.push({ obj: shrub, phase: rand() * Math.PI * 2, amp: 0.015 });
        placedRhodo++;
    }

    // 2) 手前の水辺・苔の隙間にスミレ
    let placedViolets = 0;
    guard = 0;
    while (placedViolets < flowerCounts.violet && guard < 240) {
        guard++;
        const z = -5.5 + rand() * 14.0;
        const side = rand() < 0.78 ? 1 : -1;
        const x = getStreamCenterX(z) + side * (2.0 + rand() * 3.4);
        const y = getTerrainHeight(x, z);
        if (y < WATER_LEVEL + 0.04 || y > WATER_LEVEL + 1.05) continue;
        const violet = createVioletCluster(rand, smallLeafGeo, violetPetalGeo, mats);
        violet.position.set(x, y, z);
        violet.rotation.y = rand() * Math.PI * 2;
        violet.scale.setScalar(1.6 + rand() * 0.55);
        rootGroup.add(violet);
        animatedClusters.push({ obj: violet, phase: rand() * Math.PI * 2, amp: 0.025 });
        placedViolets++;
    }

    // 3) 手前の水辺にツリフネソウ
    let placedJewel = 0;
    guard = 0;
    while (placedJewel < flowerCounts.jewelweed && guard < 200) {
        guard++;
        const z = -5.0 + rand() * 13.0;
        const side = rand() < 0.82 ? 1 : -1;
        const x = getStreamCenterX(z) + side * (1.8 + rand() * 2.5);
        const y = getTerrainHeight(x, z);
        if (y < WATER_LEVEL + 0.02 || y > WATER_LEVEL + 0.75) continue;
        const jewel = createJewelweedCluster(rand, smallLeafGeo, mats);
        jewel.position.set(x, y, z);
        jewel.rotation.y = rand() * Math.PI * 2;
        jewel.scale.setScalar(1.5 + rand() * 0.45);
        rootGroup.add(jewel);
        animatedClusters.push({ obj: jewel, phase: rand() * Math.PI * 2, amp: 0.03 });
        placedJewel++;
    }

    // 4) 手前の水辺に白い雨ユリ（タマスダレ風 / JSONリファレンス準拠）
    let placedLilies = 0;
    guard = 0;
    while (placedLilies < flowerCounts.lily && guard < 180) {
        guard++;
        const z = -4.5 + rand() * 12.0;
        const side = rand() < 0.7 ? 1 : -1;
        const x = getStreamCenterX(z) + side * (1.9 + rand() * 2.6);
        const y = getTerrainHeight(x, z);
        if (y < WATER_LEVEL + 0.03 || y > WATER_LEVEL + 0.82) continue;
        const lily = createRainLilyCluster(rand, lilyLeafGeo, lilyPetalGeo, mats);
        lily.position.set(x, y, z);
        lily.rotation.y = rand() * Math.PI * 2;
        lily.scale.setScalar(1.45 + rand() * 0.45);
        rootGroup.add(lily);
        animatedClusters.push({ obj: lily, phase: rand() * Math.PI * 2, amp: 0.026 });
        placedLilies++;
    }

    flowerRootGroup = rootGroup;
    state.scene.add(rootGroup);
}

export function createYakushimaFlowers() {
    rebuildFlowers();
}

export function setFlowerCounts(partial) {
    Object.assign(flowerCounts, partial);
    rebuildFlowers();
}

export function updateFlowers(elapsed, windStrength = 1.0) {
    const w = 0.45 + windStrength * 0.55;
    for (let i = 0; i < animatedClusters.length; i++) {
        const c = animatedClusters[i];
        c.obj.rotation.z = Math.sin(elapsed * 1.45 + c.phase) * c.amp * w;
        c.obj.rotation.x = Math.cos(elapsed * 1.12 + c.phase * 0.7) * c.amp * 0.6 * w;
    }
}
