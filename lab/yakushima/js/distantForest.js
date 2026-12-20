import {
    state,
    isMobile,
    WATER_LEVEL
} from './state.js';
import {
    seededRandom,
    getStreamCenterX,
    getTerrainHeight,
    GLSL_NOISE_LIB
} from './utils.js';
import { createCryptomeriaFoliageGeometry } from './trees.js';
import { attachAerialPerspective } from './environment.js';

const THREE = window.THREE;

// ------------------------------------------------------------
// 根元が少し広がった有機的な遠景用屋久杉幹ジオメトリ
// ------------------------------------------------------------
function createFlaredTrunkGeometry() {
    const geo = new THREE.CylinderGeometry(0.18, 0.44, 1.0, 9, 6);
    geo.translate(0, 0.5, 0);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = pos.getZ(i);
        const ang = Math.atan2(z, x);
        const flare = Math.pow(Math.max(0, 1.0 - y * 3.2), 2.0) * (1.0 + 0.35 * Math.sin(ang * 5.0));
        const scale = 1.0 + flare * 0.55;
        pos.setXYZ(i, x * scale, y, z * scale);
    }
    geo.computeVertexNormals();
    return geo;
}

// ------------------------------------------------------------
// 遠景の薄い草ブレード（近景と馴染む繊細なシルエット）
// ------------------------------------------------------------
function createDistantGrassTuftGeo() {
    const geo = new THREE.BufferGeometry();
    const verts = [];
    const uvs = [];
    const indices = [];

    const blades = 5;
    for (let i = 0; i < blades; i++) {
        const ang = (i / blades) * Math.PI * 2 + i * 0.35;
        const bx = Math.cos(ang) * 0.14;
        const bz = Math.sin(ang) * 0.14;
        const tx = Math.cos(ang) * 0.04;
        const tz = Math.sin(ang) * 0.04;
        const w = 0.032;
        const h = 0.38 + (i % 3) * 0.12;
        const nx = -Math.sin(ang) * w;
        const nz = Math.cos(ang) * w;
        const base = i * 3;
        verts.push(
            bx - nx, 0, bz - nz,
            bx + nx, 0, bz + nz,
            bx + tx + nx * 0.25, h, bz + tz + nz * 0.25
        );
        uvs.push(0, 0, 1, 0, 0.5, 1);
        indices.push(base, base + 1, base + 2);
    }

    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
}

export function createDistantForest() {
    if (!state.scene) return;
    const rand = seededRandom(908172);
    const group = new THREE.Group();
    group.name = 'distant-forest-lod';

    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    // --------------------------------------------------------
    // 1) 近景の屋久杉と全く同じ色・苔・地衣類・大気遠近法を適用したマテリアル
    //    （InstancedMesh 対応のため attachAerialPerspective(shader, true, false)）
    // --------------------------------------------------------
    const trunkMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.94,
        metalness: 0.01
    });
    trunkMat.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\nvarying vec3 vWPosB;\nvarying vec3 vWNormB;`)
            .replace('#include <worldpos_vertex>', `
                #include <worldpos_vertex>
                vec4 distWP = vec4(transformed, 1.0);
                #ifdef USE_INSTANCING
                    distWP = instanceMatrix * distWP;
                #endif
                distWP = modelMatrix * distWP;
                vWPosB = distWP.xyz;
                vec3 distWN = objectNormal;
                #ifdef USE_INSTANCING
                    distWN = mat3(instanceMatrix) * distWN;
                #endif
                vWNormB = normalize(mat3(modelMatrix) * distWN);
            `);

        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\nvarying vec3 vWPosB;\nvarying vec3 vWNormB;\n${GLSL_NOISE_LIB}
                float yakusugiBarkHeightDist(vec3 p) {
                    float warp = fbm3D(vec3(p.x * 1.4, p.y * 0.35, p.z * 1.4)) * 0.65;
                    vec3 q = vec3(p.x * 6.8 + warp, p.y * 0.85, p.z * 6.8 - warp);
                    float deepFurrow = fbm3D(q);
                    float ridge1 = pow(clamp(1.0 - abs(deepFurrow * 2.0 - 1.0), 0.0, 1.0), 1.65);
                    float fineFiber = noise3D(vec3(p.x * 26.0 + warp * 2.0, p.y * 3.8, p.z * 26.0));
                    return ridge1 * 0.72 + fineFiber * 0.28;
                }
            `)
            .replace('#include <color_fragment>', `
                #include <color_fragment>
                float bH = yakusugiBarkHeightDist(vWPosB);
                float crevice = smoothstep(0.18, 0.62, bH);
                float ridgeTop = smoothstep(0.62, 0.92, bH);
                float microGrain = noise3D(vWPosB * 42.0);
                vec3 deepCreviceCol = vec3(0.065, 0.042, 0.028);
                vec3 redCedarCol    = vec3(0.32, 0.185, 0.105);
                vec3 weatheredGrey  = vec3(0.38, 0.34, 0.29);
                vec3 barkCol = mix(deepCreviceCol, redCedarCol, crevice);
                barkCol = mix(barkCol, weatheredGrey, ridgeTop * (0.42 + 0.35 * fbm3D(vWPosB * 1.6)));
                barkCol *= (0.86 + 0.28 * microGrain);
                float lowerMask = 1.0 - smoothstep(0.15, 6.4, vWPosB.y);
                float upMask = smoothstep(0.18, 0.72, vWNormB.y);
                float mossN = fbm3D(vWPosB * 2.6 + vec3(8.3, 1.2, 4.7));
                float mossMask = clamp((lowerMask * 0.78 + upMask * 1.05) * smoothstep(0.28, 0.66, mossN) * (0.7 + 0.5 * bH), 0.0, 0.92);
                vec3 mossCol = mix(vec3(0.085, 0.21, 0.055), vec3(0.23, 0.41, 0.11), noise3D(vWPosB * 18.0)) * (0.78 + 0.42 * mossN);
                float lichenN = fbm3D(vWPosB * 4.5 + vec3(21.4, 3.3, 11.8));
                float lichenMask = smoothstep(0.68, 0.80, lichenN) * smoothstep(1.2, 4.0, vWPosB.y) * (1.0 - mossMask) * 0.48;
                barkCol = mix(barkCol, mossCol, mossMask * 0.65);
                barkCol = mix(barkCol, vec3(0.32, 0.38, 0.32), lichenMask * 0.65);
                // 遠景が前に出すぎないよう、うっすら暗く落ち着かせて奥行きを出す
                barkCol *= 0.46;
                diffuseColor.rgb = barkCol;
            `);
        attachAerialPerspective(shader, true, false);
    };

    const foliageMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        color: 0xffffff,
        roughness: 0.78,
        metalness: 0.01,
        side: THREE.DoubleSide
    });
    foliageMat.onBeforeCompile = (shader) => {
        attachAerialPerspective(shader, true, false);
    };

    const tuftMat = new THREE.MeshStandardMaterial({
        color: 0x3b6333,
        roughness: 0.88,
        side: THREE.DoubleSide
    });
    tuftMat.onBeforeCompile = (shader) => {
        attachAerialPerspective(shader, true, false);
    };

    // --------------------------------------------------------
    // 2) 遠景専用の屋久杉（半径 32m〜47m、霧に自然に溶け込む）
    // --------------------------------------------------------
    const treeCount = isMobile ? 55 : 95;
    const trunkGeo = createFlaredTrunkGeometry();
    const foliageGeo = createCryptomeriaFoliageGeometry(rand);

    const trunkMatrices = [];
    const foliageInstances = [];

    let guard = 0;
    while (trunkMatrices.length < treeCount && guard < treeCount * 8) {
        guard++;
        const ang = rand() * Math.PI * 2;
        const dist = 32.0 + Math.pow(rand(), 0.85) * 15.0; // 近景を避けて 32〜47m のみ
        const x = Math.cos(ang) * dist;
        const z = Math.sin(ang) * dist;

        if (Math.abs(x - getStreamCenterX(z)) < 4.0) continue;

        const cx = Math.max(-46, Math.min(46, x));
        const cz = Math.max(-46, Math.min(46, z));
        const y = getTerrainHeight(cx, cz);
        if (y < WATER_LEVEL + 0.08) continue;

        const h = 11.5 + rand() * 9.5;
        const rScale = 1.25 + rand() * 1.15;

        // 斜面でも絶対に根元が浮かないよう y - 0.95 に深く埋め込む
        dummy.position.set(x, y - 0.95, z);
        dummy.rotation.set((rand() - 0.5) * 0.06, rand() * Math.PI * 2, (rand() - 0.5) * 0.06);
        dummy.scale.set(rScale, h * 0.95, rScale);
        dummy.updateMatrix();
        trunkMatrices.push(dummy.matrix.clone());

        const clusterCount = isMobile ? 5 : (7 + Math.floor(rand() * 3));
        for (let c = 0; c < clusterCount; c++) {
            const cAng = c * 2.39996 + rand() * 0.6;
            const tH = 0.42 + (c / clusterCount) * 0.52;
            const spread = (1.1 - (tH - 0.42) * 1.1) * (1.4 + rand() * 1.9);
            const fx = x + Math.cos(cAng) * spread;
            const fz = z + Math.sin(cAng) * spread;
            const fy = y + h * tH + (rand() - 0.5) * 0.9;

            dummy.position.set(fx, fy, fz);
            dummy.rotation.set((rand() - 0.5) * 0.45, rand() * Math.PI * 2, (rand() - 0.5) * 0.45);
            const fsc = 1.55 + rand() * 1.45;
            dummy.scale.set(fsc * 1.18, fsc * 0.92, fsc * 1.18);
            dummy.updateMatrix();
            foliageInstances.push({
                mat: dummy.matrix.clone(),
                shade: 0.92 + tH * 0.25 + rand() * 0.14
            });
        }
    }

    if (trunkMatrices.length > 0) {
        const imTrunk = new THREE.InstancedMesh(trunkGeo, trunkMat, trunkMatrices.length);
        for (let i = 0; i < trunkMatrices.length; i++) {
            imTrunk.setMatrixAt(i, trunkMatrices[i]);
        }
        imTrunk.instanceMatrix.needsUpdate = true;
        group.add(imTrunk);
    }

    if (foliageInstances.length > 0) {
        const imFoliage = new THREE.InstancedMesh(foliageGeo, foliageMat, foliageInstances.length);
        for (let i = 0; i < foliageInstances.length; i++) {
            imFoliage.setMatrixAt(i, foliageInstances[i].mat);
            const s = foliageInstances[i].shade;
            color.setRGB(s, s * 1.03, s * 0.96);
            imFoliage.setColorAt(i, color);
        }
        imFoliage.instanceMatrix.needsUpdate = true;
        if (imFoliage.instanceColor) imFoliage.instanceColor.needsUpdate = true;
        group.add(imFoliage);
    }

    // --------------------------------------------------------
    // 3) 遠景の草ブレード（半径 26m〜45m）：霧に溶ける境界ぼかし
    // --------------------------------------------------------
    const grassCount = isMobile ? 600 : 1200;
    const tuftGeo = createDistantGrassTuftGeo();
    const grassMats = [];
    guard = 0;
    while (grassMats.length < grassCount && guard < grassCount * 4) {
        guard++;
        const ang = rand() * Math.PI * 2;
        const dist = 26.0 + Math.pow(rand(), 0.8) * 19.0;
        const x = Math.cos(ang) * dist;
        const z = Math.sin(ang) * dist;
        const y = getTerrainHeight(x, z);
        if (y < WATER_LEVEL + 0.05) continue;

        dummy.position.set(x, y - 0.06, z);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        const sc = 0.85 + rand() * 0.75;
        dummy.scale.set(sc, 0.75 + rand() * 0.65, sc);
        dummy.updateMatrix();
        grassMats.push({
            mat: dummy.matrix.clone(),
            shade: 0.74 + rand() * 0.36
        });
    }

    if (grassMats.length > 0) {
        const imGrass = new THREE.InstancedMesh(tuftGeo, tuftMat, grassMats.length);
        for (let i = 0; i < grassMats.length; i++) {
            imGrass.setMatrixAt(i, grassMats[i].mat);
            const s = grassMats[i].shade;
            color.setRGB(0.28 * s, 0.50 * s, 0.25 * s);
            imGrass.setColorAt(i, color);
        }
        imGrass.instanceMatrix.needsUpdate = true;
        if (imGrass.instanceColor) imGrass.instanceColor.needsUpdate = true;
        group.add(imGrass);
    }

    state.scene.add(group);
    console.log(`[distantForest] matched aerial trees=${trunkMatrices.length}, foliageClusters=${foliageInstances.length}, grassTufts=${grassMats.length}`);
}
