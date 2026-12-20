import {
    state,
    isMobile,
    WATER_LEVEL,
    mistMats,
    wetUniform,
    timePresets
} from './state.js';
import { seededRandom, valueNoise2D, getStreamCenterX, getTerrainHeight, GLSL_NOISE_LIB } from './utils.js';

const THREE = window.THREE;

function computeSunTransmittance(sunDirVec) {
    const RE = 6360e3, RA = 6460e3;
    const BR = [5.802e-6, 13.558e-6, 33.1e-6];
    const BMe = 5.5e-6;
    const BO = [0.65e-6, 1.881e-6, 0.085e-6];
    const sy = Math.max(0.015, sunDirVec.y);
    const sx = sunDirVec.x, sz = sunDirVec.z;
    const oy = RE + 2.0;
    const b = oy * sy;
    const c = oy * oy - RA * RA;
    const t = -b + Math.sqrt(Math.max(0, b * b - c));
    const od = [0, 0, 0];
    const steps = 48;
    for (let i = 0; i < steps; i++) {
        const tt = t * (i + 0.5) / steps;
        const px = sx * tt, py = oy + sy * tt, pz = sz * tt;
        const h = Math.hypot(px, py, pz) - RE;
        const dr = Math.exp(-h / 8000.0);
        const dm = Math.exp(-h / 1200.0);
        const dz = Math.max(0, 1.0 - Math.abs(h - 25000.0) / 15000.0);
        for (let k = 0; k < 3; k++) {
            od[k] += (BR[k] * dr + BMe * dm + BO[k] * dz) * (t / steps);
        }
    }
    return new THREE.Vector3(Math.exp(-od[0]), Math.exp(-od[1]), Math.exp(-od[2]));
}

// Open Oceanの単一散乱＆地平線霞み（Aerial Perspective）を森スケールへ適用する共通シェーダー関数
function initAerialUniforms() {
    const preset = timePresets.morning;
    const sunDir = new THREE.Vector3(...preset.sunPos).normalize();
    state.aerialUniforms = {
        uAerialSunDir: { value: sunDir.clone() },
        uAerialSunCol: { value: new THREE.Color(preset.sunColor) },
        uAerialHazeCol: { value: new THREE.Color(preset.fog) },
        uAerialSkyTint: { value: new THREE.Color(preset.hemiSky) },
        uAerialDensity: { value: preset.fogDensity },
        uAerialSunInt: { value: state.sunIntensityScale },
        uAerialFogBoost: { value: 0.90 }
    };
}

function attachAerialPerspective(shader, isInstanced = false, hasCustomProject = false) {
    if (!state.aerialUniforms) initAerialUniforms();
    shader.uniforms.uAerialSunDir = state.aerialUniforms.uAerialSunDir;
    shader.uniforms.uAerialSunCol = state.aerialUniforms.uAerialSunCol;
    shader.uniforms.uAerialHazeCol = state.aerialUniforms.uAerialHazeCol;
    shader.uniforms.uAerialSkyTint = state.aerialUniforms.uAerialSkyTint;
    shader.uniforms.uAerialDensity = state.aerialUniforms.uAerialDensity;
    shader.uniforms.uAerialSunInt = state.aerialUniforms.uAerialSunInt;
    shader.uniforms.uAerialFogBoost = state.aerialUniforms.uAerialFogBoost;

    shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vAerialWPos;`);

    if (!hasCustomProject) {
        const wpExpr = isInstanced
            ? '(modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz'
            : '(modelMatrix * vec4(transformed, 1.0)).xyz';
        shader.vertexShader = shader.vertexShader.replace('#include <worldpos_vertex>', `
            #include <worldpos_vertex>
            vAerialWPos = ${wpExpr};
        `);
    }

    shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
            uniform vec3 uAerialSunDir;
            uniform vec3 uAerialSunCol;
            uniform vec3 uAerialHazeCol;
            uniform vec3 uAerialSkyTint;
            uniform float uAerialDensity;
            uniform float uAerialSunInt;
            uniform float uAerialFogBoost;
            varying vec3 vAerialWPos;
        `)
        .replace('#include <fog_fragment>', `
            // 物理ベースの大気遠近法（距離減衰＋標高谷霧＋Rayleigh/Mie散乱）
            vec3 aToFrag = vAerialWPos - cameraPosition;
            float aDist = length(aToFrag);
            vec3 aDir = aToFrag / max(aDist, 1e-4);
            float aCosT = dot(aDir, normalize(uAerialSunDir));
            // 標高が低い渓流・林床ほど湿潤な空気がわずかに濃い
            // 谷底ほど厚く溜まる標高係数（標高が低いほど霧が濃い）
            float aHeightFactor = 0.85 + 0.75 * exp(-max(0.0, vAerialWPos.y + 0.5) * 0.11);
            // 距離の2次光学厚み：近くは線形的、遠くほど急速に濃くなる
            float aOptDepth = (aDist * 0.011 + aDist * aDist * 0.00034) * (uAerialDensity / 0.0155) * aHeightFactor * uAerialFogBoost;
            float aFogF = 1.0 - exp(-aOptDepth);
            // Mie前方散乱（Henyey-Greenstein近似）とRayleigh空気層の色シフト
            float aG = 0.72;
            float aMie = (1.0 - aG * aG) / pow(max(1.0 + aG * aG - 2.0 * aG * aCosT, 0.05), 1.5);
            float aMieAmt = clamp(aMie * 0.11, 0.0, 0.85) * (0.25 + 0.75 * uAerialSunInt);
            // 遠くほど空の散乱色を帯びて少し青白く霞み、太陽方向は温かく光る
            vec3 aBaseAir = mix(uAerialHazeCol, uAerialSkyTint * 0.62, smoothstep(8.0, 52.0, aDist) * 0.52);
            vec3 aInscatter = aBaseAir + uAerialSunCol * aMieAmt * 0.48;
            // 遠景のコントラストをわずかに空気で和らげる
            gl_FragColor.rgb = mix(gl_FragColor.rgb, aInscatter, clamp(aFogF, 0.0, 0.94));
        `);
}

function applyLightingAndAtmosphere(preset) {
    if (!state.scene || !preset) return;
    const sScale = Math.max(0.0, state.sunIntensityScale);
    const sunDir = new THREE.Vector3(...preset.sunPos).normalize();
    const tr = computeSunTransmittance(sunDir);

    state.scene.background.setHex(preset.bg);
    state.scene.fog.color.setHex(preset.fog);
    state.scene.fog.density = preset.fogDensity * (0.35 + state.forestFog * 1.75);

    if (state.aerialUniforms) {
        state.aerialUniforms.uAerialSunDir.value.copy(sunDir);
        state.aerialUniforms.uAerialSunCol.value.setHex(preset.sunColor);
        state.aerialUniforms.uAerialHazeCol.value.setHex(preset.fog);
        state.aerialUniforms.uAerialSkyTint.value.setHex(preset.hemiSky);
        state.aerialUniforms.uAerialDensity.value = preset.fogDensity;
        state.aerialUniforms.uAerialSunInt.value = sScale;
    }
    if (state.rainUniforms) {
        state.rainUniforms.uSunColor.value.setHex(preset.sunColor);
        state.rainUniforms.uSkyTint.value.setHex(preset.hemiSky);
    }
    for (let i = 0; i < mistMats.length; i++) {
        mistMats[i].uniforms.uHazeColor.value.setHex(preset.fog);
    }
    if (state.sunLight) {
        state.sunLight.color.setHex(preset.sunColor);
        state.sunLight.intensity = preset.sunIntensity * sScale;
        state.sunLight.position.set(...preset.sunPos);
    }
    if (state.fillLight) {
        state.fillLight.intensity = 0.42 * (0.65 + 0.35 * sScale);
    }
    if (state.waterUniforms) {
        state.waterUniforms.uSunDir.value.copy(sunDir);
        state.waterUniforms.uSunColor.value.setHex(preset.sunColor);
        state.waterUniforms.uSunIntensity.value = sScale;
        state.waterUniforms.uSkyColor.value.setHex(preset.hemiSky);
    }
    if (state.grassUniforms) {
        state.grassUniforms.uSunDir.value.copy(sunDir);
        state.grassUniforms.uSunIntensity.value = sScale;
    }
    if (state.foliageUniforms) {
        state.foliageUniforms.uSunDir.value.copy(sunDir);
    }
    if (state.godRayUniforms) {
        state.godRayUniforms.uColor.value.setHex(preset.rayColor);
        state.godRayUniforms.uOpacity.value = preset.rayOpacity * sScale;
    }
    if (state.skyUniforms) {
        state.skyUniforms.uSunDir.value.copy(sunDir);
        const sunI = 18.0 * (0.30 + 0.70 * sScale);
        state.skyUniforms.uSunE.value.set(tr.x * sunI, tr.y * sunI, tr.z * sunI);
        const lift = Math.max(0.18, Math.min(1.0, sunDir.y * 2.8 + 0.18));
        state.skyUniforms.uZenith.value.set(0.16 * lift, 0.30 * lift, 0.62 * lift);
        state.skyUniforms.uFogColor.value.setHex(preset.fog);
        const rainFallNow = (typeof state.rainfall !== 'undefined' ? state.rainfall : 0);
        state.skyUniforms.uCloudCover.value = Math.min(0.95, Math.max(0.0, 0.64 - state.cloudCoverUI * 0.30 - rainFallNow * 0.38));
        state.skyUniforms.uExposure.value = 0.72 + 0.42 * sScale;
    }
}


// ============================================================
// 4. Open Ocean準拠 物理大気散乱スカイ＆2層プロシージャル雲
// ============================================================
function createPhysicalSky() {
    const preset = timePresets.morning;
    const sunDir = new THREE.Vector3(...preset.sunPos).normalize();
    const tr = computeSunTransmittance(sunDir);

    state.skyUniforms = {
        uTime: { value: 0 },
        uWind: { value: 1.0 },
        uSunDir: { value: sunDir.clone() },
        uSunE: { value: tr.clone().multiplyScalar(14.0) },
        uZenith: { value: new THREE.Vector3(0.16, 0.30, 0.62) },
        uFogColor: { value: new THREE.Color(preset.fog) },
        uCloudCover: { value: 0.64 - state.cloudCoverUI * 0.30 },
        uExposure: { value: 0.98 }
    };

    const skyGeo = new THREE.SphereGeometry(205, 48, 28);
    const skyMat = new THREE.ShaderMaterial({
        uniforms: state.skyUniforms,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        vertexShader: `
            varying vec3 vWorldDir;
            void main() {
                vWorldDir = position;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
        `,
        fragmentShader: `
            uniform float uTime;
            uniform float uWind;
            uniform vec3 uSunDir;
            uniform vec3 uSunE;
            uniform vec3 uZenith;
            uniform vec3 uFogColor;
            uniform float uCloudCover;
            uniform float uExposure;
            varying vec3 vWorldDir;

            const float PI = 3.14159265359;
            ${GLSL_NOISE_LIB}

            float hg(float c, float g) {
                float g2 = g * g;
                return (1.0 - g2) / (4.0 * PI * pow(max(1.0 + g2 - 2.0 * g * c, 1e-4), 1.5));
            }

            float shellT(vec3 d, float h) {
                float R = 6360e3;
                vec3 o = vec3(0.0, R + 2.0, 0.0);
                float b = dot(o, d);
                float c = dot(o, o) - (R + h) * (R + h);
                return -b + sqrt(max(b * b - c, 0.0));
            }

            vec3 atmosphereScattering(vec3 d, vec3 sun) {
                vec3 dd = normalize(vec3(d.x, max(d.y, 0.002), d.z));
                float mu = dot(dd, sun);
                float pR = 3.0 / (16.0 * PI) * (1.0 + mu * mu);
                float g = 0.78;
                float pM = 3.0 / (8.0 * PI) * ((1.0 - g * g) * (1.0 + mu * mu)) / ((2.0 + g * g) * pow(max(1.0 + g * g - 2.0 * g * mu, 1e-4), 1.5));

                // 光学厚さの解析近似（地平線ほど大気層が厚く赤み・白みを帯びる）
                float airMass = 1.0 / (dd.y + 0.14 * pow(max(dd.y + 0.04, 0.01), -0.65));
                vec3 betaR = vec3(5.802e-6, 13.558e-6, 33.1e-6) * 8200.0;
                vec3 betaM = vec3(5.5e-6) * 1400.0;
                vec3 tau = (betaR + betaM) * airMass * 0.42;
                vec3 trans = exp(-tau);
                vec3 scatter = (1.0 - trans);

                vec3 skyR = scatter * (betaR / (betaR + betaM)) * pR * 3.2;
                vec3 skyM = scatter * (betaM / (betaR + betaM)) * pM * 2.4;
                float sunLift = max(sun.y + 0.12, 0.05);
                vec3 col = (skyR + skyM) * (uSunE * 0.65 + uZenith * 2.8) + uZenith * (0.28 + 0.55 * dd.y) * sunLift;
                return col;
            }

            vec4 proceduralClouds(vec3 d, vec3 sun, vec3 skyCol) {
                if (d.y <= 0.01) return vec4(0.0);
                float cosT = dot(d, sun);
                float phase = mix(hg(cosT, 0.65), hg(cosT, -0.15), 0.35) * 4.0 * PI;
                vec2 sunH = normalize(sun.xz + vec2(1e-4, 0.0));
                float windMul = 0.45 + uWind * 0.75;
                // 流れの方向を少し斜めにして、2層で独立にスクロールさせる
                vec2 windOff = vec2(uTime * 0.0115, uTime * 0.0046) * windMul;
                vec2 morphOff = vec2(-uTime * 0.0052, uTime * 0.0074) * windMul;
                vec3 col = vec3(0.0);
                float alpha = 0.0;

                // 1) 高層巻雲 (Cirrus): ゆっくり流れて細くちぎれる
                {
                    float t = shellT(d, 8500.0);
                    vec2 p = (d * t).xz;
                    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
                    vec2 r = rot * p;
                    vec2 uv = vec2(r.x * 0.000042, r.y * 0.00018) + vec2(11.0, 3.0) + windOff * 0.34;
                    float warpC = fbm2D(uv * 2.0 + morphOff * 0.45) * 1.45;
                    float c = fbm2D(uv + vec2(warpC, -warpC * 0.35));
                    // 巻雲の濃度もゆるやかに増減させる
                    float cirrusShift = (fbm2D(uv * 0.32 - morphOff * 0.25) - 0.5) * 0.16;
                    c = smoothstep(0.50 + cirrusShift, 0.86, c) * 0.44;
                    float fogT = 1.0 - exp(-t / 65000.0);
                    vec3 cc = (uSunE * (0.08 + 0.75 * phase * 0.11) + uZenith * 1.45) * 0.92;
                    cc = mix(cc, skyCol, fogT);
                    float a = c * (1.0 - fogT * fogT);
                    col = cc * a;
                    alpha = a;
                }

                // 2) 積雲 (Fair-weather Cumulus): 時間変化ドメインワーピングでちぎれ・湧き・消滅
                {
                    float t = shellT(d, 1550.0);
                    vec2 p = (d * t).xz;
                    vec2 uv = p * 0.00032 + vec2(3.1, 7.7) + windOff;
                    // 時間で動くドメインワーピングにより、雲が固定模様にならず絶えず変形・分裂する
                    vec2 warp = vec2(
                        fbm2D(uv * 0.55 + vec2(5.2, 1.3) + morphOff * 0.75),
                        fbm2D(uv * 0.55 + vec2(1.3, 8.7) - morphOff * 0.62)
                    ) - 0.5;
                    vec2 q = uv + warp * 0.58;

                    // 局所・時間での雲量の増減（生まれ→育ち→ちぎれて消える）
                    float coverWave = sin(uTime * 0.045) * 0.045;
                    float localLife = (fbm2D(uv * 0.24 + morphOff * 0.35) - 0.5) * 0.22;
                    float dynCover = clamp(uCloudCover + coverWave + localLife, 0.08, 0.94);

                    // ベース密度＋細かな縁のちぎれ（エッジ侵食ノイズ）
                    float base = fbm2D(q);
                    float erode = fbm2D(q * 2.6 - morphOff * 1.15) - 0.5;
                    float dens = clamp(((base + erode * 0.24) - dynCover) * 3.15, 0.0, 1.0);
                    if (dens > 0.001) {
                        vec2 qs = q + sunH * 0.085;
                        float dsBase = fbm2D(qs);
                        float dsErode = fbm2D(qs * 2.6 - morphOff * 1.15) - 0.5;
                        float ds = clamp(((dsBase + dsErode * 0.24) - dynCover) * 3.15, 0.0, 1.0);
                        float light = exp(-ds * 3.0);
                        float powder = 1.0 - exp(-dens * 5.8);
                        vec3 cc = uSunE * (light * (0.55 + 0.45 * powder) * phase * 0.14 + 0.02)
                                + uZenith * mix(1.45, 0.65, dens);
                        float fogT = 1.0 - exp(-t / 28000.0);
                        cc = mix(cc, skyCol, fogT);
                        float a = smoothstep(0.0, 0.34, dens) * (1.0 - fogT * fogT * fogT);
                        col = mix(col, cc, a);
                        alpha = alpha + a * (1.0 - alpha);
                    }
                }
                return vec4(col, alpha);
            }

            vec3 acesFilm(vec3 x) {
                float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
                return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
            }

            void main() {
                vec3 d = normalize(vWorldDir);
                vec3 sun = normalize(uSunDir);
                vec3 col = atmosphereScattering(d, sun);

                // 太陽円盤＋周縁減光
                float sinA = length(cross(d, sun));
                float R = 0.018;
                vec4 cl = proceduralClouds(d, sun, col);
                if (dot(d, sun) > 0.0 && sinA < R * 1.2) {
                    float r = sinA / R;
                    float ld = 1.0 - 0.55 * (1.0 - sqrt(max(1.0 - r * r, 0.0)));
                    float edge = 1.0 - smoothstep(0.88, 1.12, r);
                    col += uSunE * 18.0 * ld * edge;
                }
                col = col * (1.0 - cl.a) + cl.rgb;

                // 太陽周囲の前方散乱オーレオラ
                float ang = acos(clamp(dot(d, sun), -1.0, 1.0));
                col += uSunE * (0.55 * exp(-ang * 26.0) + 0.06 * exp(-ang * 6.0)) * (1.0 - cl.a * 0.65);

                col = acesFilm(col * uExposure);
                // 地平線付近を森の霧へ滑らかにブレンド
                float horizFog = 1.0 - smoothstep(-0.02, 0.13, d.y);
                col = mix(col, uFogColor, horizFog * 0.92);
                gl_FragColor = vec4(col, 1.0);
            }
        `
    });

    state.skyMesh = new THREE.Mesh(skyGeo, skyMat);
    state.skyMesh.frustumCulled = false;
    state.scene.add(state.skyMesh);
}


// ============================================================
// 9. 森の空気感（風に乗って舞う光る胞子＆木漏れ日ゴッドレイ）
// ============================================================
// GPU高密度3D雨粒ストリーク（最大6,500本、カメラ周囲を無限に降り注ぐ）
function createRainStreaks() {
    const COUNT = isMobile ? 2600 : 6500;
    const seeds = new Float32Array(COUNT * 2 * 4);
    const tips = new Float32Array(COUNT * 2);
    const positions = new Float32Array(COUNT * 2 * 3);
    const rng = seededRandom(90210);
    for (let i = 0; i < COUNT; i++) {
        const s0 = rng(), s1 = rng(), s2 = rng(), s3 = rng();
        for (let v = 0; v < 2; v++) {
            const idx = i * 2 + v;
            seeds[idx * 4 + 0] = s0;
            seeds[idx * 4 + 1] = s1;
            seeds[idx * 4 + 2] = s2;
            seeds[idx * 4 + 3] = s3;
            tips[idx] = v;
        }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
    geo.setAttribute('aTip', new THREE.BufferAttribute(tips, 1));

    state.rainUniforms = {
        uTime: { value: 0 },
        uCameraPos: { value: new THREE.Vector3() },
        uWind: { value: 1.0 },
        uRain: { value: 0.0 },
        uSunDir: { value: new THREE.Vector3(0.5, 0.6, 0.3) },
        uSunColor: { value: new THREE.Color(0xfff2d8) },
        uSunInt: { value: 1.0 },
        uSkyTint: { value: new THREE.Color(0xbfd8c8) }
    };

    const mat = new THREE.ShaderMaterial({
        uniforms: state.rainUniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.NormalBlending,
        vertexShader: `
            attribute vec4 aSeed;
            attribute float aTip;
            uniform float uTime;
            uniform vec3 uCameraPos;
            uniform float uWind;
            varying float vTip;
            varying float vFade;
            void main() {
                vTip = aTip;
                float bx = (aSeed.x * 2.0 - 1.0) * 24.0;
                float bz = (aSeed.y * 2.0 - 1.0) * 24.0;
                float speed = 9.0 + aSeed.z * 7.0;
                float cycle = 26.0;
                float y = mod(aSeed.w * cycle - uTime * speed, cycle);
                vec3 world = vec3(uCameraPos.x + bx, uCameraPos.y - 6.0 + y, uCameraPos.z + bz);
                vec3 windDir = normalize(vec3(uWind * 0.55, -1.0, uWind * 0.22));
                float len = 0.55 + aSeed.z * 0.85;
                vec3 pos = world + windDir * len * aTip;
                float dist = length(pos - uCameraPos);
                vFade = smoothstep(0.6, 2.6, dist) * smoothstep(27.0, 14.0, dist);
                gl_Position = projectionMatrix * viewMatrix * vec4(pos, 1.0);
            }
        `,
        fragmentShader: `
            uniform vec3 uSunDir;
            uniform vec3 uSunColor;
            uniform vec3 uSkyTint;
            uniform float uSunInt;
            uniform float uRain;
            varying float vTip;
            varying float vFade;
            void main() {
                float grad = mix(1.0, 0.10, vTip);
                float glint = pow(max(dot(normalize(uSunDir), vec3(0.0, 1.0, 0.0)), 0.0), 2.0);
                vec3 col = mix(uSkyTint, uSunColor, 0.32 + glint * 0.28 * uSunInt);
                col *= 0.84 + 0.16 * uSunInt;
                float alpha = uRain * grad * vFade * 0.60;
                if (alpha < 0.004) discard;
                gl_FragColor = vec4(col, alpha);
            }
        `
    });

    state.rainMesh = new THREE.LineSegments(geo, mat);
    state.rainMesh.frustumCulled = false;
    state.rainMesh.renderOrder = 30;
    state.rainMesh.visible = false;
    state.scene.add(state.rainMesh);
}

// 渓流沿いをちぎれながらゆっくり流れるボリュメトリック霧層
function createMistLayers() {
    const rng = seededRandom(60606);
    state.mistGroup = new THREE.Group();
    for (let i = 0; i < 16; i++) {
        const z = -20 + (i / 15) * 40;
        const cx = getStreamCenterX(z);
        const w = 9 + rng() * 7;
        const h = 3.0 + rng() * 2.4;
        const jitter = (rng() - 0.5) * 3.2;
        const phase = rng() * 100.0;
        const geo = new THREE.PlaneGeometry(w, h);
        const mat = new THREE.ShaderMaterial({
            uniforms: {
                uTime: { value: 0 },
                uWind: { value: 1.0 },
                uHazeColor: { value: new THREE.Color(0xcfe4d6) },
                uDensity: { value: 0.18 },
                uPhase: { value: phase }
            },
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
            blending: THREE.NormalBlending,
            vertexShader: `
                varying vec2 vUv;
                void main() {
                    vUv = uv;
                    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                }
            `,
            fragmentShader: `
                uniform float uTime;
                uniform float uWind;
                uniform vec3 uHazeColor;
                uniform float uDensity;
                uniform float uPhase;
                varying vec2 vUv;
                float hash21(vec2 p) {
                    p = fract(p * vec2(123.34, 456.21));
                    p += dot(p, p + 45.32);
                    return fract(p.x * p.y);
                }
                float noise2(vec2 p) {
                    vec2 i = floor(p);
                    vec2 f = fract(p);
                    f = f * f * (3.0 - 2.0 * f);
                    float a = hash21(i);
                    float b = hash21(i + vec2(1.0, 0.0));
                    float c = hash21(i + vec2(0.0, 1.0));
                    float d = hash21(i + vec2(1.0, 1.0));
                    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
                }
                float fbm(vec2 p) {
                    float v = 0.0;
                    float a = 0.55;
                    for (int i = 0; i < 4; i++) {
                        v += a * noise2(p);
                        p = p * 2.05 + vec2(3.1, 1.7);
                        a *= 0.5;
                    }
                    return v;
                }
                void main() {
                    // ちぎれながら流れる霧（横方向にゆっくりパンする）
                    float t = uTime * 0.05;
                    vec2 sp = vUv * vec2(3.2, 1.6) + vec2(uPhase + t * (0.6 + uWind * 0.4), uPhase * 0.7);
                    float n = fbm(sp);
                    n *= 0.62 + 0.38 * sin(vUv.y * 5.0 + uTime * 0.22 + uPhase);
                    float edgeX = smoothstep(0.0, 0.30, vUv.x) * smoothstep(1.0, 0.70, vUv.x);
                    float edgeY = smoothstep(0.0, 0.32, vUv.y) * smoothstep(1.0, 0.68, vUv.y);
                    float edgeFade = edgeX * edgeY;
                    float alpha = uDensity * n * edgeFade;
                    if (alpha < 0.004) discard;
                    gl_FragColor = vec4(uHazeColor, alpha);
                }
            `
        });
        const plane = new THREE.Mesh(geo, mat);
        plane.position.set(cx + jitter, WATER_LEVEL + 0.55 + rng() * 0.85, z);
        plane.renderOrder = 22;
        plane.frustumCulled = false;
        state.mistGroup.add(plane);
        mistMats.push(mat);
    }
    state.mistGroup.visible = false;
    state.scene.add(state.mistGroup);
}

function createAtmosphereEffects() {
    const rand = seededRandom(51515);
    const sporeCount = isMobile ? 220 : 420;
    const posArr = new Float32Array(sporeCount * 3);
    const seedArr = new Float32Array(sporeCount);

    for (let i = 0; i < sporeCount; i++) {
        posArr[i * 3] = (rand() - 0.5) * 44.0;
        posArr[i * 3 + 1] = 0.5 + rand() * 12.0;
        posArr[i * 3 + 2] = (rand() - 0.5) * 44.0;
        seedArr[i] = rand() * 100.0;
    }

    const sporeGeo = new THREE.BufferGeometry();
    sporeGeo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    sporeGeo.setAttribute('aSeed', new THREE.BufferAttribute(seedArr, 1));

    state.sporeUniforms = {
        uTime: { value: 0 },
        uWind: { value: 1.0 }
    };

    const sporeMat = new THREE.ShaderMaterial({
        uniforms: state.sporeUniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: `
            attribute float aSeed;
            uniform float uTime;
            uniform float uWind;
            varying float vAlpha;
            void main() {
                vec3 p = position;
                p.x = mod(p.x + uTime * 0.45 * uWind + sin(uTime * 0.7 + aSeed) * 0.6 + 22.0, 44.0) - 22.0;
                p.z = mod(p.z + uTime * 0.28 * uWind + cos(uTime * 0.6 + aSeed) * 0.6 + 22.0, 44.0) - 22.0;
                p.y += sin(uTime * 0.9 + aSeed) * 0.45;
                vec4 mv = modelViewMatrix * vec4(p, 1.0);
                gl_PointSize = clamp((24.0 / max(1.0, -mv.z)) * (0.7 + 0.5 * sin(uTime * 2.0 + aSeed)), 1.5, 6.5);
                vAlpha = 0.35 + 0.45 * sin(uTime * 1.8 + aSeed);
                gl_Position = projectionMatrix * mv;
            }
        `,
        fragmentShader: `
            varying float vAlpha;
            void main() {
                float d = length(gl_PointCoord - 0.5);
                if (d > 0.5) discard;
                float glow = smoothstep(0.5, 0.0, d);
                gl_FragColor = vec4(0.82, 0.98, 0.85, glow * vAlpha * 0.65);
            }
        `
    });

    state.scene.add(new THREE.Points(sporeGeo, sporeMat));

    // 木漏れ日のゴッドレイ（ボリュメトリック光条）
    const preset = timePresets.morning;
    state.godRayUniforms = {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(preset.rayColor) },
        uOpacity: { value: preset.rayOpacity }
    };

    const rayMat = new THREE.ShaderMaterial({
        uniforms: state.godRayUniforms,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        vertexShader: `
            varying vec2 vUv;
            varying vec3 vNormalV;
            varying vec3 vViewPos;
            void main() {
                vUv = uv;
                vNormalV = normalize(normalMatrix * normal);
                vec4 mv = modelViewMatrix * vec4(position, 1.0);
                vViewPos = -mv.xyz;
                gl_Position = projectionMatrix * mv;
            }
        `,
        fragmentShader: `
            uniform float uTime;
            uniform vec3 uColor;
            uniform float uOpacity;
            varying vec2 vUv;
            varying vec3 vNormalV;
            varying vec3 vViewPos;
            void main() {
                float edge = pow(abs(dot(normalize(vNormalV), normalize(vViewPos))), 1.6);
                float fadeY = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.25, vUv.y);
                float shimmer = 0.78 + 0.22 * sin(uTime * 0.8 + vUv.x * 12.0);
                gl_FragColor = vec4(uColor, edge * fadeY * shimmer * uOpacity);
            }
        `
    });

    for (let i = 0; i < 6; i++) {
        const rayGeo = new THREE.CylinderGeometry(0.9 + rand() * 0.8, 3.2 + rand() * 1.4, 24, 14, 1, true);
        const rayMesh = new THREE.Mesh(rayGeo, rayMat);
        rayMesh.position.set((rand() - 0.5) * 20, 10.5, (rand() - 0.5) * 20);
        rayMesh.rotation.set(0.18, rand() * Math.PI, -0.24);
        state.scene.add(rayMesh);
    }
}

export {
    computeSunTransmittance,
    initAerialUniforms,
    attachAerialPerspective,
    applyLightingAndAtmosphere,
    createPhysicalSky,
    createRainStreaks,
    createMistLayers,
    createAtmosphereEffects
};
