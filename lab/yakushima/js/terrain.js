import {
    state,
    isMobile,
    WATER_LEVEL,
    simStats,
    worldObstacles,
    perchPoints,
    timePresets,
    wetUniform
} from './state.js';
import {
    seededRandom,
    valueNoise2D,
    fbm2D,
    getStreamCenterX,
    getTerrainHeight,
    ensureOutwardNormals,
    GLSL_NOISE_LIB
} from './utils.js';
import { attachAerialPerspective } from './environment.js';

const THREE = window.THREE;

// ============================================================
// 4.2 苔むした大地・立体土粒子・高精細花崗岩＆倒木・青く透き通る渓流
// ============================================================
function createTerrain() {
    const size = 96;
    const segs = isMobile ? 128 : 192;
    const geo = new THREE.PlaneGeometry(size, size, segs, segs);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        const y = getTerrainHeight(x, z);
        pos.setY(i, y);

        const streamDist = Math.abs(x - getStreamCenterX(z));
        const n1 = fbm2D(x * 0.25 + 5.0, z * 0.25 + 2.0, 3);
        const n2 = valueNoise2D(x * 0.9, z * 0.9);

        let r, g, b;
        if (y < WATER_LEVEL + 0.08) {
            // 川底の花崗岩砂礫
            r = 0.24 + n2 * 0.10;
            g = 0.25 + n2 * 0.09;
            b = 0.22 + n2 * 0.08;
        } else if (streamDist < 5.0 && y < WATER_LEVEL + 0.55) {
            // 湿った川岸の砂土と苔の混在
            r = 0.26 + n1 * 0.10;
            g = 0.24 + n1 * 0.12;
            b = 0.16 + n2 * 0.06;
        } else {
            // 屋久島のビロード苔と腐植土
            const mossAmt = Math.min(1.0, Math.max(0.0, n1 * 1.15 - 0.12));
            r = 0.14 * (1 - mossAmt) + 0.11 * mossAmt + n2 * 0.04;
            g = 0.10 * (1 - mossAmt) + 0.23 * mossAmt + n2 * 0.05;
            b = 0.06 * (1 - mossAmt) + 0.06 * mossAmt + n2 * 0.02;
        }
        colors[i * 3] = r;
        colors[i * 3 + 1] = g;
        colors[i * 3 + 2] = b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.94,
        metalness: 0.02
    });

    mat.onBeforeCompile = (shader) => {
        shader.uniforms.uWet = wetUniform;
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\nvarying vec3 vWPosT;\nvarying vec3 vWNormT;`)
            .replace('#include <worldpos_vertex>', `
                #include <worldpos_vertex>
                vWPosT = (modelMatrix * vec4(transformed, 1.0)).xyz;
                vWNormT = normalize(mat3(modelMatrix) * objectNormal);
            `);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\nvarying vec3 vWPosT;\nvarying vec3 vWNormT;\nuniform float uWet;\n${GLSL_NOISE_LIB}`)
            .replace('#include <color_fragment>', `
                #include <color_fragment>
                float micro = noise3D(vWPosT * 18.0);
                float mid = fbm3D(vWPosT * 2.4);
                float slope = 1.0 - clamp(vWNormT.y, 0.0, 1.0);
                vec3 wetSoil = vec3(0.11, 0.075, 0.045);
                vec3 granite = vec3(0.32, 0.33, 0.30);
                diffuseColor.rgb = mix(diffuseColor.rgb, wetSoil, smoothstep(0.58, 0.82, mid) * 0.35);
                diffuseColor.rgb = mix(diffuseColor.rgb, granite, smoothstep(0.32, 0.68, slope) * 0.65);
                diffuseColor.rgb *= (0.82 + 0.36 * micro);
                // 雨量連動の濡れた質感（暗化＋艶）
                float rainWet = uWet * (0.45 + 0.55 * smoothstep(0.32, 0.78, mid));
                diffuseColor.rgb *= mix(1.0, 0.62, rainWet);
            `)
            .replace('#include <roughnessmap_fragment>', `
                #include <roughnessmap_fragment>
                float rainWetR = uWet * (0.45 + 0.55 * smoothstep(0.32, 0.78, fbm3D(vWPosT * 2.4)));
                roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.45 + 0.10, rainWetR * 0.85);
            `);
        attachAerialPerspective(shader, false, false);
    };

    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    state.scene.add(mesh);
}

function createSoilParticles() {
    const rand = seededRandom(20261);
    // 1インスタンスに6粒の土塊・花崗岩小石・腐葉土を束ねた立体クラスター
    const pPos = [], pNorm = [], pCol = [];
    const baseGeo = new THREE.DodecahedronGeometry(0.032, 0);
    const bPos = baseGeo.attributes.position;
    const bNorm = baseGeo.attributes.normal;

    for (let g = 0; g < 6; g++) {
        const ox = (rand() - 0.5) * 0.42;
        const oz = (rand() - 0.5) * 0.42;
        const scX = 0.55 + rand() * 1.15;
        const scY = 0.35 + rand() * 0.70;
        const scZ = 0.55 + rand() * 1.15;
        const kind = rand();
        let cr, cg, cb;
        if (kind < 0.45) { // 湿った黒土・腐葉土
            cr = 0.14 + rand() * 0.07; cg = 0.10 + rand() * 0.05; cb = 0.06 + rand() * 0.04;
        } else if (kind < 0.78) { // 花崗岩の砂礫・小石
            const v = 0.34 + rand() * 0.22;
            cr = v; cg = v * 0.98; cb = v * 0.92;
        } else { // 落ち葉・枯れ枝片
            cr = 0.28 + rand() * 0.12; cg = 0.17 + rand() * 0.07; cb = 0.07 + rand() * 0.04;
        }
        for (let i = 0; i < bPos.count; i++) {
            pPos.push(bPos.getX(i) * scX + ox, bPos.getY(i) * scY + 0.012, bPos.getZ(i) * scZ + oz);
            pNorm.push(bNorm.getX(i), bNorm.getY(i), bNorm.getZ(i));
            pCol.push(cr, cg, cb);
        }
    }

    const clusterGeo = new THREE.BufferGeometry();
    clusterGeo.setAttribute('position', new THREE.Float32BufferAttribute(pPos, 3));
    clusterGeo.setAttribute('normal', new THREE.Float32BufferAttribute(pNorm, 3));
    clusterGeo.setAttribute('color', new THREE.Float32BufferAttribute(pCol, 3));

    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0.02 });
    mat.onBeforeCompile = (shader) => {
        attachAerialPerspective(shader, true, false);
    };
    const count = isMobile ? 5500 : 12000;
    simStats.soilGrains = count * 6;
    const inst = new THREE.InstancedMesh(clusterGeo, mat, count);
    const dummy = new THREE.Object3D();

    for (let i = 0; i < count; i++) {
        const rad = Math.sqrt(rand()) * 32.0;
        const ang = rand() * Math.PI * 2;
        const x = Math.cos(ang) * rad;
        const z = Math.sin(ang) * rad;
        const y = getTerrainHeight(x, z);
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        const sc = 0.75 + rand() * 1.15;
        dummy.scale.set(sc, sc, sc);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.receiveShadow = true;
    state.scene.add(inst);
}

function createRocksAndLogs() {
    const rand = seededRandom(77412);

    const rockMat = new THREE.MeshStandardMaterial({
        color: 0x626761,
        roughness: 0.88,
        metalness: 0.04
    });

    rockMat.onBeforeCompile = (shader) => {
        shader.uniforms.uWet = wetUniform;
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\nvarying vec3 vWPosR;\nvarying vec3 vWNormR;`)
            .replace('#include <worldpos_vertex>', `
                #include <worldpos_vertex>
                vWPosR = (modelMatrix * vec4(transformed, 1.0)).xyz;
                vWNormR = normalize(mat3(modelMatrix) * objectNormal);
            `);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\nvarying vec3 vWPosR;\nvarying vec3 vWNormR;\nuniform float uWet;\n${GLSL_NOISE_LIB}`)
            .replace('#include <color_fragment>', `
                #include <color_fragment>
                // 花崗岩の石英・長石・黒雲母の結晶粒
                float speck = noise3D(vWPosR * 48.0);
                float crack = abs(fbm3D(vWPosR * 2.8) - 0.5);
                vec3 granite = mix(vec3(0.24, 0.25, 0.24), vec3(0.56, 0.57, 0.53), smoothstep(0.22, 0.78, speck));
                granite *= (0.72 + 0.35 * smoothstep(0.02, 0.14, crack));
                // 水際の濡れた暗化
                float wetMask = 1.0 - smoothstep(${WATER_LEVEL.toFixed(2)}, ${(WATER_LEVEL + 0.38).toFixed(2)}, vWPosR.y);
                granite *= mix(1.0, 0.52, wetMask);
                // 雨量連動の濡れた暗化＋艶
                granite *= mix(1.0, 0.60, uWet * (0.55 + 0.45 * wetMask));
                // 上面を厚く覆うビロード苔
                float mossN = fbm3D(vWPosR * 3.1 + vec3(4.2));
                float mossMask = smoothstep(0.32, 0.72, vWNormR.y) * smoothstep(0.28, 0.64, mossN) * (1.0 - wetMask * 0.85);
                vec3 mossCol = mix(vec3(0.09, 0.22, 0.06), vec3(0.26, 0.44, 0.12), noise3D(vWPosR * 14.0));
                diffuseColor.rgb = mix(granite, mossCol, mossMask * 0.92);
            `)
            .replace('#include <roughnessmap_fragment>', `
                #include <roughnessmap_fragment>
                float wetR = 1.0 - smoothstep(${WATER_LEVEL.toFixed(2)}, ${(WATER_LEVEL + 0.35).toFixed(2)}, vWPosR.y);
                roughnessFactor = mix(roughnessFactor, 0.22, wetR * 0.85);
                roughnessFactor = mix(roughnessFactor, 0.18, uWet * 0.55);
            `);
        attachAerialPerspective(shader, false, false);
    };

    const rockCount = isMobile ? 22 : 34;
    simStats.rocks = rockCount;
    const segU = isMobile ? 24 : 36;
    const segV = isMobile ? 18 : 26;

    for (let i = 0; i < rockCount; i++) {
        const rad = 2.5 + Math.sqrt(rand()) * 25.0;
        const ang = rand() * Math.PI * 2;
        const x = Math.cos(ang) * rad;
        const z = Math.sin(ang) * rad;
        const gy = getTerrainHeight(x, z);

        const rx = 0.65 + rand() * 1.45;
        const ry = 0.42 + rand() * 0.85;
        const rz = 0.65 + rand() * 1.35;

        // 連続共有頂点のスカルプト花崗岩（角ばったポリゴン感を完全解消）
        const geo = new THREE.SphereGeometry(1.0, segU, segV);
        const pos = geo.attributes.position;
        const s1 = rand() * 50.0, s2 = rand() * 50.0;
        for (let k = 0; k < pos.count; k++) {
            let vx = pos.getX(k), vy = pos.getY(k), vz = pos.getZ(k);
            const n1 = fbm2D(vx * 1.8 + vz * 1.2 + s1, vy * 1.8 + vz * 0.9 + s2, 4);
            const n2 = valueNoise2D(vx * 5.2 + s2, vz * 5.2 + vy * 3.1 + s1);
            const ridge = 1.0 - Math.abs(n1 * 2.0 - 1.0);
            const disp = 0.78 + n1 * 0.32 + ridge * 0.14 + (n2 - 0.5) * 0.08;
            vx *= rx * disp;
            vy *= ry * disp * (vy < 0 ? 0.65 : 1.0);
            vz *= rz * disp;
            pos.setXYZ(k, vx, vy, vz);
        }
        geo.computeVertexNormals();

        const mesh = new THREE.Mesh(geo, rockMat);
        const yPos = gy + ry * 0.32;
        mesh.position.set(x, yPos, z);
        mesh.rotation.y = rand() * Math.PI * 2;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        state.scene.add(mesh);

        const hitRadius = Math.max(rx, rz) * 1.12;
        const topY = yPos + ry * 0.92;
        const isJumpable = (gy > WATER_LEVEL + 0.15) && (ry < 0.88) && (hitRadius > 0.85) && (hitRadius < 1.95);
        worldObstacles.push({
            type: 'rock',
            x,
            z,
            radius: hitRadius,
            topY,
            jumpable: isJumpable
        });

        if (topY > WATER_LEVEL + 0.25 && Math.hypot(x, z) < 22.0) {
            perchPoints.push({ x, y: topY + 0.04, z, type: 'rock' });
        }
    }

    // コマドリやルリビタキが地面へ降りて採餌・ホッピングできる安全な林床スポットも追加
    for (let g = 0; g < 10; g++) {
        const rad = 3.0 + rand() * 14.0;
        const ang = rand() * Math.PI * 2;
        const gx = Math.cos(ang) * rad;
        const gz = Math.sin(ang) * rad;
        const gy = getTerrainHeight(gx, gz);
        if (gy > WATER_LEVEL + 0.35) {
            perchPoints.push({ x: gx, y: gy + 0.02, z: gz, type: 'ground' });
        }
    }
}

function createStreamWater() {
    const wGeo = new THREE.PlaneGeometry(24, 92, isMobile ? 48 : 80, isMobile ? 120 : 180);
    wGeo.rotateX(-Math.PI / 2);

    const pos = wGeo.attributes.position;
    const depthAttr = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
        const lx = pos.getX(i);
        const lz = pos.getZ(i);
        const wx = lx + getStreamCenterX(lz);
        pos.setX(i, wx);
        pos.setY(i, WATER_LEVEL);
        const bedY = getTerrainHeight(wx, lz);
        depthAttr[i] = Math.max(0.0, WATER_LEVEL - bedY);
    }
    wGeo.setAttribute('aDepth', new THREE.BufferAttribute(depthAttr, 1));
    wGeo.computeVertexNormals();

    const preset = timePresets.morning;
    state.waterUniforms = {
        uTime: { value: 0 },
        uWind: { value: 1.0 },
        uSunDir: { value: new THREE.Vector3(...preset.sunPos).normalize() },
        uSunColor: { value: new THREE.Color(preset.sunColor) },
        uSunIntensity: { value: state.sunIntensityScale },
        uSkyColor: { value: new THREE.Color(preset.hemiSky) },
        uHazeColor: { value: new THREE.Color(preset.fog) },
        uHazeDensity: { value: preset.fogDensity },
        uRain: { value: 0.0 }
    };

    const wMat = new THREE.ShaderMaterial({
        uniforms: state.waterUniforms,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        vertexShader: `
            attribute float aDepth;
            varying vec3 vWPos;
            varying float vDepth;
            void main() {
                vDepth = aDepth;
                vec4 wp = modelMatrix * vec4(position, 1.0);
                vWPos = wp.xyz;
                gl_Position = projectionMatrix * viewMatrix * wp;
            }
        `,
        fragmentShader: `
            uniform float uTime;
            uniform float uWind;
            uniform vec3 uSunDir;
            uniform vec3 uSunColor;
            uniform float uSunIntensity;
            uniform vec3 uSkyColor;
            uniform vec3 uHazeColor;
            uniform float uHazeDensity;
            uniform float uRain;
            varying vec3 vWPos;
            varying float vDepth;
            ${GLSL_NOISE_LIB}

            // 雨滴が水面に落ちる同心円リップル（多重リップル）
            vec2 rainRippleGrad(vec2 p, float t, float rain) {
                vec2 grad = vec2(0.0);
                float rate = 2.4;
                for (int i = 0; i < 8; i++) {
                    float fi = float(i);
                    float cycle = t * rate + fi * 1.37;
                    float bucket = floor(cycle);
                    float age = fract(cycle);
                    float h1 = hash21(vec2(bucket * 1.13 + fi * 7.7, fi * 2.3));
                    float h2 = hash21(vec2(bucket * 2.71 + fi * 3.3, fi * 9.1));
                    vec2 c = vec2(h1, h2) * vec2(22.0, 88.0) + vec2(-11.0, -44.0);
                    float radius = age * 1.35 + 0.04;
                    float d = length(p - c);
                    float ring = exp(-abs(d - radius) * 26.0) * (1.0 - age);
                    vec2 dir = (p - c) / max(d, 1e-3);
                    grad += dir * ring;
                }
                return grad * rain;
            }

            // 多層リップル法線（数学の線を直接描かず、光の反射の揺らめきのみで水流を表現）
            vec3 computeWaterNormal(vec2 p, float t) {
                vec2 flow1 = vec2(0.0, -t * 1.15);
                vec2 flow2 = vec2(t * 0.14, -t * 1.85);
                float eps = 0.04;
                float h0 = fbm2D(p * 1.35 + flow1) * 0.60 + fbm2D(p * 3.8 + flow2) * 0.28 + noise2D(p * 9.5 + flow2 * 1.4) * 0.12;
                float hx = fbm2D((p + vec2(eps, 0.0)) * 1.35 + flow1) * 0.60 + fbm2D((p + vec2(eps, 0.0)) * 3.8 + flow2) * 0.28 + noise2D((p + vec2(eps, 0.0)) * 9.5 + flow2 * 1.4) * 0.12;
                float hz = fbm2D((p + vec2(0.0, eps)) * 1.35 + flow1) * 0.60 + fbm2D((p + vec2(0.0, eps)) * 3.8 + flow2) * 0.28 + noise2D((p + vec2(0.0, eps)) * 9.5 + flow2 * 1.4) * 0.12;
                float amp = 0.22 + uWind * 0.06;
                return normalize(vec3((h0 - hx) / eps * amp, 1.0, (h0 - hz) / eps * amp));
            }

            void main() {
                if (vDepth <= 0.002) discard;
                vec3 N = computeWaterNormal(vWPos.xz, uTime);
                // 雨リップル法線摂動
                if (uRain > 0.001) {
                    vec2 rippleGrad = rainRippleGrad(vWPos.xz, uTime, uRain);
                    N = normalize(vec3(N.x + rippleGrad.x * 0.55, N.y, N.z + rippleGrad.y * 0.55));
                }
                vec3 V = normalize(cameraPosition - vWPos);
                vec3 L = normalize(uSunDir);

                float ndv = clamp(dot(N, V), 0.001, 1.0);
                float fresnel = 0.025 + 0.975 * pow(1.0 - ndv, 4.5);

                // Beer-Lambert則に基づく水深ごとの屋久島清流ブルー
                vec3 shallowCol = vec3(0.11, 0.34, 0.32);
                vec3 deepBlue   = vec3(0.03, 0.14, 0.26);
                float depthT = 1.0 - exp(-vDepth * 2.6);
                vec3 waterBody = mix(shallowCol, deepBlue, depthT);

                // 樹冠と空の環境反射
                vec3 R = reflect(-V, N);
                vec3 envRefl = mix(vec3(0.06, 0.13, 0.09), uSkyColor * 0.95, smoothstep(0.0, 0.55, max(R.y, 0.0)));

                // 太陽光の鋭い鏡面反射（キラキラした光の煌めき）
                vec3 H = normalize(L + V);
                float specSharp = pow(max(dot(N, H), 0.0), 180.0) * 2.4;
                float specSoft  = pow(max(dot(N, H), 0.0), 28.0) * 0.35;
                vec3 spec = uSunColor * (specSharp + specSoft) * (0.35 + 0.95 * uSunIntensity);

                vec3 col = mix(waterBody, envRefl, fresnel * 0.78) + spec;
                // 水面にも距離に応じた大気遠近法（霞み）を適用
                float wDist = length(vWPos - cameraPosition);
                float wFog = 1.0 - exp(-wDist * uHazeDensity * 1.25);
                vec3 wAir = mix(uHazeColor, uSkyColor * 0.65, smoothstep(8.0, 48.0, wDist) * 0.5);
                col = mix(col, wAir, clamp(wFog, 0.0, 0.92));
                float alpha = clamp(smoothstep(0.0, 0.12, vDepth) * (0.42 + 0.44 * depthT + fresnel * 0.35), 0.0, 0.94);
                gl_FragColor = vec4(col, alpha);
            }
        `
    });

    const wMesh = new THREE.Mesh(wGeo, wMat);
    wMesh.renderOrder = 2;
    state.scene.add(wMesh);
}

export {
    createTerrain,
    createSoilParticles,
    createRocksAndLogs,
    createStreamWater
};
