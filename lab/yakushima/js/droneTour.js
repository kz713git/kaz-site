import {
    state,
    WATER_LEVEL,
    camState,
    deerList,
    birdList,
    fishList,
    worldObstacles
} from './state.js';
import {
    getStreamCenterX,
    getTerrainHeight
} from './utils.js';

// ============================================================
// シネマティック・ドローンツアー（酔い防止の緩やかなイージング＆構成）
// ============================================================
const SHOT_LIST = [
    'canopy_glide',
    'stream_skim',
    'deer_companion',
    'yakusugi_tilt',
    'fish_dive',
    'flowers_macro',
    'bird_eye'
];

let currentShot = 'canopy_glide';
let lastShot = '';
let shotElapsed = 0;
let shotDuration = 9.0;
let shotSeed = 0;

function smoothEase(t) {
    // 5次スムースステップ（開始・終了の加速度変化が極小で酔いにくい）
    const c = Math.max(0, Math.min(1, t));
    return c * c * c * (c * (c * 6 - 15) + 10);
}

function pickNextShot() {
    const candidates = SHOT_LIST.filter((s) => s !== lastShot);
    const next = candidates[Math.floor(Math.random() * candidates.length)];
    lastShot = currentShot;
    currentShot = next;
    shotElapsed = 0;
    shotSeed = Math.random() * Math.PI * 2;
    // 鹿・鳥・魚は最低30秒以上かけてゆっくりその子の周りを回る
    if (next === 'deer_companion' || next === 'bird_eye' || next === 'fish_dive') {
        shotDuration = 34.0;
    } else if (next === 'canopy_glide') {
        shotDuration = 36.0;
    } else {
        shotDuration = 30.0;
    }
}

export function getDroneShotSpeedScale() {
    // 切り替え直後の3.5秒かけてふわっと加速し、カクつきを完全に防ぐ
    const rampIn = smoothEase(Math.min(1.0, shotElapsed / 3.5));
    const isWildlife = currentShot === 'deer_companion' || currentShot === 'bird_eye' || currentShot === 'fish_dive';
    // 鹿・鳥・魚ショット中はさらに20%の超スローパン（移動直後は少し穏やかに寄る）
    const base = isWildlife ? (0.20 + 0.35 * (1.0 - smoothEase(Math.min(1.0, shotElapsed / 9.0)))) : 1.0;
    return rampIn * base;
}

export function startDroneTour() {
    state.followDeerMode = false;
    state.followBirdMode = false;
    state.followFishMode = false;
    state.autoTourMode = true;
    currentShot = 'canopy_glide';
    lastShot = '';
    shotElapsed = 0;
    shotDuration = 36.0;
    shotSeed = Math.random() * Math.PI * 2;
}

export function stopDroneTour() {
    state.autoTourMode = false;
}

export function updateDroneTour(dt) {
    if (!state.autoTourMode) return;

    shotElapsed += dt;
    if (shotElapsed >= shotDuration) {
        pickNextShot();
    }

    const u = smoothEase(shotElapsed / shotDuration);

    let tx = 1.5, ty = 1.4, tz = 1.5;
    let yaw = 0.55, pitch = 0.22, dist = 12.0;

    if (currentShot === 'canopy_glide') {
        // 1) 樹冠と雲を見渡しながら森の奥へ滑らかに滑り込む俯瞰ショット
        tx = 1.2 + Math.sin(u * Math.PI) * 2.4;
        tz = 6.0 - u * 10.5;
        ty = 2.6 - u * 0.9;
        yaw = 0.25 + (u - 0.5) * 0.55;
        pitch = 0.34 - u * 0.14;
        dist = 15.5 - u * 3.8;
    } else if (currentShot === 'stream_skim') {
        // 2) 渓流の水面スレスレを川に沿って上流へ遡る低空リバーショット
        tz = 8.5 - u * 14.5;
        tx = getStreamCenterX(tz);
        ty = WATER_LEVEL + 0.45 + Math.sin(u * Math.PI) * 0.22;
        yaw = Math.sin(u * 2.0 + shotSeed) * 0.22;
        pitch = 0.08 + Math.sin(u * Math.PI) * 0.04;
        dist = 5.4 - Math.sin(u * Math.PI) * 1.1;
    } else if (currentShot === 'deer_companion' && deerList.length > 0) {
        // 3) ヤクシカの周りを34秒かけて20%の超スローでゆっくり回る
        const d = deerList[Math.floor(shotSeed) % deerList.length];
        const p = d.root.position;
        tx = p.x;
        ty = p.y + 0.92;
        tz = p.z;
        yaw = d.heading + 0.8 + (u - 0.5) * 1.4;
        pitch = 0.12 + Math.sin(u * Math.PI) * 0.04;
        dist = 4.3 - Math.sin(u * Math.PI) * 0.6;
    } else if (currentShot === 'bird_eye' && birdList.length > 0) {
        // 4) 小鳥の周りを34秒かけて超スローで回り込む
        const visibleBirds = birdList.filter((x) => x.root.visible);
        const pool = visibleBirds.length > 0 ? visibleBirds : birdList;
        const b = pool[Math.floor(shotSeed * 2) % pool.length];
        const p = b.root.position;
        tx = p.x;
        ty = p.y + 0.08;
        tz = p.z;
        yaw = shotSeed + (u - 0.5) * 1.6;
        pitch = 0.06;
        dist = 2.7 + Math.sin(u * Math.PI) * 0.45;
    } else if (currentShot === 'fish_dive' && fishList.length > 0) {
        // 5) 水面からゆっくり潜水し、群れるイワナの周りを34秒かけて超スローで回る
        const f = fishList.find((x) => x.root.visible) || fishList[0];
        const p = f.root.position;
        const bed = getTerrainHeight(p.x, p.z);
        const diveCurve = Math.sin(u * Math.PI);
        tx = p.x;
        tz = p.z;
        ty = Math.max(bed + 0.16, p.y + 0.05 + (1.0 - diveCurve) * 0.35);
        yaw = f.heading + 0.9 + (u - 0.5) * 1.5;
        pitch = 0.14 - diveCurve * 0.16;
        dist = 2.7 - diveCurve * 0.95;
    } else if (currentShot === 'flowers_macro') {
        // 6) 手前の水辺の苔・花々を低い目線でゆっくりなめるマクロショット
        tz = 3.2 - u * 4.4;
        tx = getStreamCenterX(tz) + 2.35;
        const gY = getTerrainHeight(tx, tz);
        ty = Math.max(WATER_LEVEL + 0.25, gY + 0.28);
        yaw = 1.05 + (u - 0.5) * 0.45;
        pitch = 0.20 - Math.sin(u * Math.PI) * 0.06;
        dist = 3.4 - Math.sin(u * Math.PI) * 0.8;
    } else {
        // 7) 屋久杉の板根からサルオガセの揺れる樹冠へ見上げながら引くティルトアップ
        const tree = worldObstacles.find((o) => o && (o.type === 'tree' || o.type === 'trunk') && Math.abs(o.z) < 9) || { x: -2.0, z: 0.0 };
        const baseY = getTerrainHeight(tree.x, tree.z);
        tx = tree.x;
        tz = tree.z;
        ty = baseY + 0.9 + u * 4.2;
        yaw = 0.75 + (u - 0.5) * 0.65;
        pitch = 0.06 + u * 0.24;
        dist = 6.2 + u * 2.4;
    }

    camState.desiredTarget.set(tx, ty, tz);
    camState.desiredYaw = yaw;
    camState.desiredPitch = pitch;
    camState.desiredDistance = dist;
}
