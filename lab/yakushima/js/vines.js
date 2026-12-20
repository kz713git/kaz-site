import {
    state,
    worldObstacles,
    branchAnchors
} from './state.js';
import {
    seededRandom,
    getTerrainHeight
} from './utils.js';

const THREE = window.THREE;

let vineRootGroup = null;
const animatedSway = [];
export let vineDensity = 1.0;

// ------------------------------------------------------------
// english-ivy-262602.json 準拠: 5裂アイビー葉のカットアウトテクスチャ
// leaf:#275334 / tips:#8aa866 / veins:0.74 / variation:0.62
// ------------------------------------------------------------
function createIvyLeafTexture(seed = 262602) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    const rand = seededRandom(seed);

    ctx.clearRect(0, 0, 256, 256);

    const drawLeafPath = () => {
        ctx.beginPath();
        ctx.moveTo(128, 224);
        ctx.bezierCurveTo(96, 228, 60, 206, 42, 182);
        ctx.bezierCurveTo(26, 162, 18, 138, 34, 130);
        ctx.bezierCurveTo(56, 122, 68, 114, 54, 96);
        ctx.bezierCurveTo(38, 76, 40, 56, 68, 62);
        ctx.bezierCurveTo(88, 66, 98, 56, 108, 38);
        ctx.bezierCurveTo(118, 20, 126, 10, 128, 10);
        ctx.bezierCurveTo(130, 10, 138, 20, 148, 38);
        ctx.bezierCurveTo(158, 56, 168, 66, 188, 62);
        ctx.bezierCurveTo(216, 56, 218, 76, 202, 96);
        ctx.bezierCurveTo(188, 114, 200, 122, 222, 130);
        ctx.bezierCurveTo(238, 138, 230, 162, 214, 182);
        ctx.bezierCurveTo(196, 206, 160, 228, 128, 224);
        ctx.closePath();
    };

    ctx.save();
    drawLeafPath();
    ctx.clip();

    const grad = ctx.createLinearGradient(128, 228, 128, 10);
    grad.addColorStop(0.0, '#1a3a24');
    grad.addColorStop(0.45, '#275334');
    grad.addColorStop(0.84, '#4e7b49');
    grad.addColorStop(1.0, '#8aa866');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);

    for (let i = 0; i < 28; i++) {
        const px = rand() * 256;
        const py = rand() * 256;
        const r = 14 + rand() * 34;
        const g = ctx.createRadialGradient(px, py, 0, px, py, r);
        const light = rand() > 0.48 ? 'rgba(138,168,102,0.16)' : 'rgba(18,40,24,0.18)';
        g.addColorStop(0, light);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(px - r, py - r, r * 2, r * 2);
    }

    const veinDirs = [
        [128, 24, 3.0],
        [68, 72, 2.2],
        [188, 72, 2.2],
        [44, 144, 1.8],
        [212, 144, 1.8]
    ];
    for (const [tx, ty, lw] of veinDirs) {
        ctx.strokeStyle = 'rgba(176, 206, 138, 0.52)';
        ctx.lineWidth = lw;
        ctx.beginPath();
        ctx.moveTo(128, 212);
        ctx.quadraticCurveTo((128 + tx) * 0.5, (212 + ty) * 0.52, tx, ty);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(155, 190, 125, 0.24)';
        ctx.lineWidth = 1.0;
        for (let k = 0.25; k <= 0.75; k += 0.25) {
            const mx = 128 + (tx - 128) * k;
            const my = 212 + (ty - 212) * k;
            ctx.beginPath();
            ctx.moveTo(mx, my);
            ctx.lineTo(mx + (rand() - 0.5) * 32, my - 10 - rand() * 14);
            ctx.stroke();
        }
    }

    ctx.restore();

    const tex = new THREE.CanvasTexture(canvas);
    tex.encoding = THREE.sRGBEncoding;
    tex.anisotropy = 4;
    return tex;
}

// ------------------------------------------------------------
// 高解像度・繊細なサルオガセ（地衣類）レース状テクスチャ
// ------------------------------------------------------------
function createUsneaTexture(seed = 31415) {
    const canvas = document.createElement('canvas');
    canvas.width = 192;
    canvas.height = 384;
    const ctx = canvas.getContext('2d');
    const rand = seededRandom(seed);

    ctx.clearRect(0, 0, 192, 384);

    const strands = 16;
    for (let s = 0; s < strands; s++) {
        const startSpread = (s / (strands - 1) - 0.5) * 48;
        let x = 96 + startSpread + (rand() - 0.5) * 8;
        const maxY = 185 + rand() * 190;
        const baseR = 144 + Math.floor(rand() * 28);
        const baseG = 168 + Math.floor(rand() * 26);
        const baseB = 138 + Math.floor(rand() * 22);

        let py = 0;
        let px = x;
        for (let y = 10; y <= maxY; y += 9) {
            const t = y / maxY;
            const sway = (rand() - 0.5) * (5 + t * 11);
            x += sway + (x - 96) * 0.014;
            const alpha = (1.0 - t * 0.72) * (0.3 + rand() * 0.28);

            ctx.strokeStyle = `rgba(${baseR}, ${baseG}, ${baseB}, ${alpha.toFixed(3)})`;
            ctx.lineWidth = Math.max(0.7, (1.0 - t * 0.55) * (1.2 + rand() * 1.1));
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.lineTo(x, y);
            ctx.stroke();

            if (rand() < 0.65) {
                const side = rand() < 0.5 ? -1 : 1;
                const bx = x + side * (6 + rand() * 18);
                const by = y + 8 + rand() * 20;
                ctx.lineWidth = 0.65;
                ctx.strokeStyle = `rgba(${baseR + 8}, ${baseG + 8}, ${baseB + 6}, ${(alpha * 0.8).toFixed(3)})`;
                ctx.beginPath();
                ctx.moveTo(x, y);
                ctx.lineTo(bx, by);
                ctx.stroke();
            }
            px = x;
            py = y;
        }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.encoding = THREE.sRGBEncoding;
    tex.anisotropy = 4;
    return tex;
}

function createCurvedIvyLeafGeo(size = 0.16) {
    const geo = new THREE.PlaneGeometry(size, size, 3, 3);
    geo.translate(0, -size * 0.42, 0);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const distX = Math.abs(x) / (size * 0.5);
        const distY = -y / size;
        const z = distX * size * 0.16 - distY * distY * size * 0.22;
        pos.setZ(i, z);
    }
    geo.computeVertexNormals();
    return geo;
}

function createDroopingBladeGeo(width, length) {
    const geo = new THREE.PlaneGeometry(width, length, 3, 8);
    geo.translate(0, -length * 0.5, 0);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const t = -y / length;
        const wProf = Math.sin(Math.pow(t, 0.7) * Math.PI);
        const nx = x * (0.16 + 0.9 * wProf);
        const archZ = t * t * length * 0.18 + Math.abs(x) * 0.2;
        pos.setXYZ(i, nx, y, archZ);
    }
    geo.computeVertexNormals();
    return geo;
}

export function rebuildVines() {
    if (!state.scene) return;
    if (vineRootGroup) {
        state.scene.remove(vineRootGroup);
        vineRootGroup = null;
    }
    animatedSway.length = 0;

    if (vineDensity <= 0.01) return;

    const rand = seededRandom(20261221);
    const rootGroup = new THREE.Group();
    rootGroup.name = 'yakushima-vines';

    const vineBarkMat = new THREE.MeshStandardMaterial({
        color: 0x3b3526,
        roughness: 0.94
    });

    const ivyTex = createIvyLeafTexture(262602);
    const ivyLeafMatDark = new THREE.MeshStandardMaterial({
        map: ivyTex,
        color: 0xd8e8cf,
        alphaTest: 0.39,
        roughness: 0.76,
        side: THREE.DoubleSide
    });
    const ivyLeafMatTip = new THREE.MeshStandardMaterial({
        map: ivyTex,
        color: 0xf4ffd8,
        alphaTest: 0.39,
        roughness: 0.72,
        side: THREE.DoubleSide
    });

    const epiphyteLeafMat = new THREE.MeshStandardMaterial({
        color: 0x2f5a30,
        roughness: 0.62,
        side: THREE.DoubleSide
    });

    const usneaTex = createUsneaTexture(77213);
    const usneaMat = new THREE.MeshStandardMaterial({
        map: usneaTex,
        transparent: true,
        opacity: 0.88,
        alphaTest: 0.04,
        depthWrite: false,
        roughness: 0.92,
        side: THREE.DoubleSide
    });

    const ivyLeafGeo = createCurvedIvyLeafGeo(0.16);
    const bladeGeo = createDroopingBladeGeo(0.068, 0.58);
    const usneaGeo = new THREE.PlaneGeometry(0.46, 1.45, 2, 6);
    usneaGeo.translate(0, -0.725, 0);

    // InstancedMesh 用に葉のワールド行列をまとめて収集（10倍密度でも超軽量！）
    const darkLeafMatrices = [];
    const tipLeafMatrices = [];
    const dummy = new THREE.Object3D();

    const trees = worldObstacles
        .filter((o) => o && (o.type === 'tree' || o.type === 'trunk') && Math.abs(o.z) < 16)
        .slice(0, 18);

    const spiralProb = Math.min(1.0, 0.68 * vineDensity);
    const epiProb = Math.min(1.0, 0.62 * vineDensity);
    const leafMul = Math.min(2.0, Math.max(0.25, vineDensity));

    let placedSpiral = 0;
    let placedEpiphyte = 0;

    // --------------------------------------------------------
    // 1) 幹に密着する螺旋蔓＋高密度（10倍）アイビー葉＋シシンラン
    // --------------------------------------------------------
    for (let i = 0; i < trees.length; i++) {
        const tree = trees[i];
        const baseY = getTerrainHeight(tree.x, tree.z);
        const r = Math.max(0.45, (tree.r || 0.72) * 0.94);

        if (rand() < spiralProb) {
            const height = 4.2 + rand() * 3.8;
            const turns = 1.15 + rand() * 1.1;
            const startAng = rand() * Math.PI * 2;
            const pts = [];
            const steps = 26;
            for (let s = 0; s <= steps; s++) {
                const t = s / steps;
                const ang = startAng + t * Math.PI * 2 * turns;
                const rad = r * (1.0 - t * 0.14) + 0.025;
                pts.push(new THREE.Vector3(
                    tree.x + Math.cos(ang) * rad,
                    baseY + 0.2 + t * height,
                    tree.z + Math.sin(ang) * rad
                ));
            }
            const curve = new THREE.CatmullRomCurve3(pts);
            rootGroup.add(new THREE.Mesh(
                new THREE.TubeGeometry(curve, 36, 0.02 + rand() * 0.009, 6, false),
                vineBarkMat
            ));

            // 約10倍の葉密度（InstancedMeshで一括描画）
            const leafSteps = Math.floor(340 * leafMul);
            for (let ls = 2; ls < leafSteps; ls++) {
                const t = ls / leafSteps;
                const pt = curve.getPoint(t);
                const out = new THREE.Vector3(pt.x - tree.x, 0, pt.z - tree.z).normalize();
                const side = new THREE.Vector3(-out.z, 0, out.x);
                const spreadSide = (rand() - 0.5) * 0.34;
                const spreadOut = 0.02 + rand() * 0.09;

                dummy.position.set(
                    pt.x + side.x * spreadSide + out.x * spreadOut,
                    pt.y + (rand() - 0.5) * 0.12,
                    pt.z + side.z * spreadSide + out.z * spreadOut
                );
                dummy.lookAt(
                    dummy.position.x + out.x + side.x * (rand() - 0.5) * 0.7,
                    dummy.position.y - 0.4 + (rand() - 0.5) * 0.35,
                    dummy.position.z + out.z + side.z * (rand() - 0.5) * 0.7
                );
                const sc = (0.55 + rand() * 0.65) * (1.0 - t * 0.25);
                dummy.scale.setScalar(sc);
                dummy.updateMatrix();

                if (t > 0.72 || rand() < 0.28) {
                    tipLeafMatrices.push(dummy.matrix.clone());
                } else {
                    darkLeafMatrices.push(dummy.matrix.clone());
                }
            }
            placedSpiral++;
        }

        if (rand() < epiProb) {
            const ang = rand() * Math.PI * 2;
            const y = baseY + 2.1 + rand() * 2.5;
            const clump = new THREE.Group();
            clump.position.set(
                tree.x + Math.cos(ang) * (r + 0.03),
                y,
                tree.z + Math.sin(ang) * (r + 0.03)
            );
            const blades = 8 + Math.floor(rand() * 6);
            for (let b = 0; b < blades; b++) {
                const blade = new THREE.Mesh(bladeGeo, epiphyteLeafMat);
                blade.rotation.y = ang + (rand() - 0.5) * 1.2;
                blade.rotation.x = 0.08 + rand() * 0.28;
                blade.scale.set(0.8 + rand() * 0.45, 0.72 + rand() * 0.68, 1.0);
                clump.add(blade);
            }
            rootGroup.add(clump);
            animatedSway.push({ obj: clump, phase: rand() * Math.PI * 2, amp: 0.04 });
            placedEpiphyte++;
        }
    }

    // --------------------------------------------------------
    // 2) 実枝（branchAnchors）に密着する多めのサルオガセ＋細長く垂れる蔓
    // --------------------------------------------------------
    const usneaProb = Math.min(1.0, 0.82 * vineDensity);
    const branchVineProb = Math.min(1.0, 0.34 * vineDensity);

    let placedBranchVines = 0;
    let placedUsnea = 0;

    for (let i = 0; i < branchAnchors.length; i++) {
        const bp = branchAnchors[i];

        // サルオガセを増量（枝1箇所あたり1〜3房）
        if (rand() < usneaProb) {
            const tuftCount = 1 + Math.floor(rand() * (1 + vineDensity));
            for (let tc = 0; tc < tuftCount; tc++) {
                const tuft = new THREE.Group();
                tuft.position.set(
                    bp.x + (rand() - 0.5) * 0.28,
                    bp.y - bp.r * 0.55,
                    bp.z + (rand() - 0.5) * 0.28
                );
                const scale = 0.68 + rand() * 0.72;
                const p1 = new THREE.Mesh(usneaGeo, usneaMat);
                const p2 = new THREE.Mesh(usneaGeo, usneaMat);
                p2.rotation.y = Math.PI * 0.48;
                tuft.add(p1, p2);
                tuft.rotation.y = rand() * Math.PI * 2;
                tuft.scale.set(scale * 0.92, scale, scale * 0.92);

                rootGroup.add(tuft);
                animatedSway.push({ obj: tuft, phase: rand() * Math.PI * 2, amp: 0.068 });
                placedUsnea++;
            }
        }

        // 枝から細く垂れ下がる蔓（繊細な細い紐＋高密度アイビー葉）
        if (rand() < branchVineProb) {
            const len = 1.25 + rand() * 1.65;
            const droopGroup = new THREE.Group();
            droopGroup.position.set(bp.x, bp.y - bp.r * 0.48, bp.z);

            const curve = new THREE.CatmullRomCurve3([
                new THREE.Vector3(0, 0.04, 0),
                new THREE.Vector3((rand() - 0.5) * 0.14, -len * 0.35, (rand() - 0.5) * 0.14),
                new THREE.Vector3((rand() - 0.5) * 0.22, -len * 0.72, (rand() - 0.5) * 0.22),
                new THREE.Vector3((rand() - 0.5) * 0.26, -len, (rand() - 0.5) * 0.26)
            ]);
            droopGroup.add(new THREE.Mesh(
                new THREE.TubeGeometry(curve, 16, 0.0085, 5, false),
                vineBarkMat
            ));

            // 垂れ蔓にも密に葉を配置（約10倍密度）
            const localLeafCount = Math.floor((65 + rand() * 40) * Math.min(1.5, leafMul));
            const localDark = [];
            const localTip = [];
            for (let k = 1; k <= localLeafCount; k++) {
                const t = k / (localLeafCount + 1);
                const pt = curve.getPoint(t);
                const ang = k * 2.3999 + rand() * 0.5;
                const rad = 0.018 + rand() * 0.045;
                dummy.position.set(
                    pt.x + Math.cos(ang) * rad,
                    pt.y + (rand() - 0.5) * 0.03,
                    pt.z + Math.sin(ang) * rad
                );
                dummy.rotation.set(0.32 + rand() * 0.45, ang, (rand() - 0.5) * 0.45);
                dummy.scale.setScalar((0.5 + rand() * 0.42) * (1.0 - t * 0.45));
                dummy.updateMatrix();
                if (t > 0.7 || rand() < 0.25) {
                    localTip.push(dummy.matrix.clone());
                } else {
                    localDark.push(dummy.matrix.clone());
                }
            }
            if (localDark.length > 0) {
                const im = new THREE.InstancedMesh(ivyLeafGeo, ivyLeafMatDark, localDark.length);
                for (let m = 0; m < localDark.length; m++) im.setMatrixAt(m, localDark[m]);
                im.instanceMatrix.needsUpdate = true;
                droopGroup.add(im);
            }
            if (localTip.length > 0) {
                const im = new THREE.InstancedMesh(ivyLeafGeo, ivyLeafMatTip, localTip.length);
                for (let m = 0; m < localTip.length; m++) im.setMatrixAt(m, localTip[m]);
                im.instanceMatrix.needsUpdate = true;
                droopGroup.add(im);
            }

            rootGroup.add(droopGroup);
            animatedSway.push({ obj: droopGroup, phase: rand() * Math.PI * 2, amp: 0.055 });
            placedBranchVines++;
        }
    }

    // 幹の螺旋蔓の大量葉を2回の InstancedMesh で一括描画
    if (darkLeafMatrices.length > 0) {
        const imDark = new THREE.InstancedMesh(ivyLeafGeo, ivyLeafMatDark, darkLeafMatrices.length);
        for (let i = 0; i < darkLeafMatrices.length; i++) imDark.setMatrixAt(i, darkLeafMatrices[i]);
        imDark.instanceMatrix.needsUpdate = true;
        rootGroup.add(imDark);
    }
    if (tipLeafMatrices.length > 0) {
        const imTip = new THREE.InstancedMesh(ivyLeafGeo, ivyLeafMatTip, tipLeafMatrices.length);
        for (let i = 0; i < tipLeafMatrices.length; i++) imTip.setMatrixAt(i, tipLeafMatrices[i]);
        imTip.instanceMatrix.needsUpdate = true;
        rootGroup.add(imTip);
    }

    vineRootGroup = rootGroup;
    state.scene.add(rootGroup);
    console.log(`[vines] density=${vineDensity.toFixed(2)} spiral=${placedSpiral}, leaves=${darkLeafMatrices.length + tipLeafMatrices.length}, branchVines=${placedBranchVines}, usnea=${placedUsnea}`);
}

export function createYakushimaVines() {
    rebuildVines();
}

export function setVineDensity(val) {
    vineDensity = Math.max(0, Math.min(2.0, val));
    rebuildVines();
}

export function updateVines(elapsed, windStrength = 1.0) {
    const w = 0.4 + windStrength * 0.65;
    for (let i = 0; i < animatedSway.length; i++) {
        const s = animatedSway[i];
        s.obj.rotation.z = Math.sin(elapsed * 1.15 + s.phase) * s.amp * w;
        s.obj.rotation.x = Math.cos(elapsed * 0.88 + s.phase * 0.8) * s.amp * 0.55 * w;
    }
}
