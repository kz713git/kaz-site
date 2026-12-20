import {
    state,
    isMobile,
    WATER_LEVEL,
    simStats,
    deerList,
    birdList,
    fishList,
    timePresets,
    mistMats,
    wetUniform
} from './state.js';
import {
    initAerialUniforms,
    createPhysicalSky,
    applyLightingAndAtmosphere,
    createAtmosphereEffects,
    createRainStreaks,
    createMistLayers
} from './environment.js';
import {
    createTerrain,
    createSoilParticles,
    createRocksAndLogs,
    createStreamWater
} from './terrain.js';
import {
    createYakusugiForest,
    createGrassAndFerns
} from './trees.js';
import { createDistantForest } from './distantForest.js';
import {
    createYakushimaFlowers,
    updateFlowers
} from './flowers.js';
import {
    createYakushimaVines,
    updateVines
} from './vines.js';
import {
    createYakushimaDeer,
    updateDeer
} from './deer.js';
import {
    createForestBirds,
    updateBirds,
    getActiveBirdCount,
    createStreamCharFish,
    updateFish,
    getActiveFishCount
} from './wildlife.js';
import {
    updateCameraPosition,
    setupControls
} from './ui.js';

const THREE = window.THREE;

// ============================================================
// 11. 初期化＆アニメーションループ
// ============================================================
function showError(msg) {
    const box = document.getElementById('error-box');
    const text = document.getElementById('error-message');
    if (box && text) {
        text.textContent = msg;
        box.classList.remove('hidden');
    }
    const loader = document.getElementById('loading-overlay');
    if (loader) loader.style.display = 'none';
}

function init() {
    if (state.isInitialized) return;
    state.isInitialized = true;

    try {
        const container = document.getElementById('canvas-container');
        state.scene = new THREE.Scene();
        const preset = timePresets.morning;
        state.scene.background = new THREE.Color(preset.bg);
        state.scene.fog = new THREE.FogExp2(preset.fog, preset.fogDensity);

        state.camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.1, 240);
        state.clock = new THREE.Clock();

        state.renderer = new THREE.WebGLRenderer({ antialias: !isMobile, powerPreference: 'high-performance' });
        state.renderer.setSize(window.innerWidth, window.innerHeight);
        state.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile ? 1.5 : 2.0));
        state.renderer.shadowMap.enabled = true;
        state.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        state.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        state.renderer.toneMappingExposure = 1.12;
        container.appendChild(state.renderer.domElement);

        // ライティング
        state.hemiLight = new THREE.HemisphereLight(preset.hemiSky, preset.hemiGround, preset.hemiIntensity);
        state.scene.add(state.hemiLight);

        state.sunLight = new THREE.DirectionalLight(preset.sunColor, preset.sunIntensity);
        state.sunLight.position.set(...preset.sunPos);
        state.sunLight.castShadow = true;
        const shadowSize = isMobile ? 1024 : 2048;
        state.sunLight.shadow.mapSize.set(shadowSize, shadowSize);
        state.sunLight.shadow.camera.near = 5;
        state.sunLight.shadow.camera.far = 95;
        const d = 28;
        state.sunLight.shadow.camera.left = -d;
        state.sunLight.shadow.camera.right = d;
        state.sunLight.shadow.camera.top = d;
        state.sunLight.shadow.camera.bottom = -d;
        state.sunLight.shadow.bias = -0.0005;
        state.scene.add(state.sunLight);

        state.fillLight = new THREE.DirectionalLight(0x528070, 0.45);
        state.fillLight.position.set(-20, 12, -18);
        state.scene.add(state.fillLight);

        // プロシージャル自然ワールド構築
        initAerialUniforms();
        createPhysicalSky();
        createTerrain();
        createSoilParticles();
        createRocksAndLogs();
        createStreamWater();
        createYakusugiForest();
        createGrassAndFerns();
        createDistantForest();
        createYakushimaFlowers();
        createYakushimaVines();
        createYakushimaDeer();
        createForestBirds();
        createStreamCharFish();
        createAtmosphereEffects();
        createRainStreaks();
        createMistLayers();
        applyLightingAndAtmosphere(preset);
        setupControls();
        updateCameraPosition(1.0, 0.016);

        window.addEventListener('resize', () => {
            state.camera.aspect = window.innerWidth / window.innerHeight;
            state.camera.updateProjectionMatrix();
            state.renderer.setSize(window.innerWidth, window.innerHeight);
        });

        // ローディング画面をフェードアウト
        const loader = document.getElementById('loading-overlay');
        if (loader) {
            loader.style.opacity = '0';
            setTimeout(() => { loader.style.display = 'none'; }, 700);
        }

        animate();
    } catch (err) {
        console.error(err);
        showError(err && err.message ? err.message : String(err));
    }
}

function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(0.05, state.clock.getDelta());
    const elapsed = state.clock.getElapsedTime();

    if (state.grassUniforms) {
        state.grassUniforms.uTime.value = elapsed;
        state.grassUniforms.uWind.value = state.windStrength;
    }
    if (state.fernUniforms) {
        state.fernUniforms.uTime.value = elapsed;
        state.fernUniforms.uWind.value = state.windStrength;
    }
    if (state.foliageUniforms) {
        state.foliageUniforms.uTime.value = elapsed;
        state.foliageUniforms.uWind.value = state.windStrength;
    }
    if (state.waterUniforms) {
        state.waterUniforms.uTime.value = elapsed;
        state.waterUniforms.uWind.value = state.windStrength;
        if (state.aerialUniforms) {
            state.waterUniforms.uHazeColor.value.copy(state.aerialUniforms.uAerialHazeCol.value);
            state.waterUniforms.uHazeDensity.value = state.aerialUniforms.uAerialDensity.value;
        }
    }
    if (state.sporeUniforms) {
        state.sporeUniforms.uTime.value = elapsed;
        state.sporeUniforms.uWind.value = state.windStrength;
    }
    if (state.godRayUniforms) {
        state.godRayUniforms.uTime.value = elapsed;
    }
    if (state.skyUniforms) {
        state.skyUniforms.uTime.value = elapsed;
        state.skyUniforms.uWind.value = state.windStrength;
    }

    // 雨・霧・濡れ・雲量・太陽光の連動
    const rainDim = 1.0 - 0.45 * state.rainfall;
    if (state.skyUniforms) {
        state.skyUniforms.uCloudCover.value = Math.min(0.95, Math.max(0.0, 0.64 - state.cloudCoverUI * 0.30 - state.rainfall * 0.38));
    }
    const curPreset = timePresets[state.currentTimeKey] || timePresets.morning;
    if (state.sunLight) {
        state.sunLight.intensity = curPreset.sunIntensity * state.sunIntensityScale * rainDim;
    }
    if (state.godRayUniforms) {
        state.godRayUniforms.uOpacity.value = curPreset.rayOpacity * state.sunIntensityScale * (1.0 - 0.6 * state.rainfall);
    }
    if (wetUniform) {
        const w = Math.min(1.0, Math.max(0.0, (state.rainfall - 0.02) / 0.85));
        wetUniform.value = w * w * (3.0 - 2.0 * w);
    }
    if (state.waterUniforms) {
        state.waterUniforms.uRain.value = state.rainfall;
    }
    if (state.aerialUniforms) {
        state.aerialUniforms.uAerialFogBoost.value = 0.15 + state.forestFog * 2.15;
    }
    if (state.rainUniforms) {
        state.rainUniforms.uTime.value = elapsed;
        state.rainUniforms.uCameraPos.value.copy(state.camera.position);
        state.rainUniforms.uWind.value = state.windStrength;
        state.rainUniforms.uRain.value = state.rainfall;
        state.rainUniforms.uSunDir.value.copy(state.sunLight.position).normalize();
        state.rainUniforms.uSunInt.value = state.sunIntensityScale * (1.0 - 0.35 * state.rainfall);
    }
    if (state.rainMesh) {
        state.rainMesh.visible = state.rainfall > 0.02;
    }
    if (state.mistGroup) {
        const mistDensity = 0.04 + state.forestFog * 0.42;
        state.mistGroup.visible = state.forestFog > 0.03;
        for (let mi = 0; mi < mistMats.length; mi++) {
            const mm = mistMats[mi];
            mm.uniforms.uTime.value = elapsed;
            mm.uniforms.uDensity.value = mistDensity;
            mm.uniforms.uWind.value = state.windStrength;
        }
        for (let mi = 0; mi < state.mistGroup.children.length; mi++) {
            state.mistGroup.children[mi].quaternion.copy(state.camera.quaternion);
        }
    }

    updateDeer(dt, elapsed);
    updateBirds(dt, elapsed);
    updateFish(dt, elapsed);
    updateFlowers(elapsed, state.windStrength);
    updateVines(elapsed, state.windStrength);
    updateCameraPosition(0.08, dt);

    // 水中カメラ時のクリアな渓流フォグ＆水色ティント切替
    const uwOverlay = document.getElementById('underwater-overlay');
    if (state.scene && state.scene.fog && state.camera) {
        const isUnderwater = state.camera.position.y < WATER_LEVEL - 0.02;
        if (uwOverlay) {
            uwOverlay.style.opacity = isUnderwater ? '1' : '0';
        }
        if (isUnderwater) {
            state.scene.fog.color.setHex(0x1b5258);
            state.scene.fog.density = 0.11;
            if (state.scene.background) state.scene.background.setHex(0x143e45);
        } else {
            state.scene.fog.color.setHex(curPreset.fog);
            state.scene.fog.density = curPreset.fogDensity;
            if (state.scene.background) state.scene.background.setHex(curPreset.bg);
        }
    }

    if (state.skyMesh && state.camera) {
        state.skyMesh.position.copy(state.camera.position);
    }

    if (state.audioEngine) {
        state.audioEngine.update(elapsed, state.windStrength, state.camera);
    }

    state.renderer.render(state.scene, state.camera);

    // リアルタイムテレメトリ更新（0.25秒間隔）
    simStats.fpsFrames++;
    simStats.fpsAcc += dt;
    if (elapsed - simStats.lastTelemetryUpdate > 0.25 && simStats.fpsAcc > 0) {
        simStats.fpsDisplay = Math.round(simStats.fpsFrames / simStats.fpsAcc);
        simStats.msDisplay = (simStats.fpsAcc / simStats.fpsFrames) * 1000;
        simStats.fpsFrames = 0;
        simStats.fpsAcc = 0;
        simStats.lastTelemetryUpdate = elapsed;

        const elFps = document.getElementById('stat-fps');
        if (elFps) {
            elFps.textContent = simStats.fpsDisplay + ' fps';
            document.getElementById('stat-ms').textContent = simStats.msDisplay.toFixed(1) + ' ms';
            document.getElementById('stat-grass').textContent = simStats.grassBlades.toLocaleString();
            document.getElementById('stat-ferns').textContent = simStats.ferns.toLocaleString();
            document.getElementById('stat-trees').textContent = simStats.trees + ' / ' + (simStats.needlesTotal / 1000).toFixed(0) + 'k';
            document.getElementById('stat-soil').textContent = (simStats.soilGrains / 1000).toFixed(1) + 'k';
            document.getElementById('stat-wildlife').textContent = deerList.length + 'D ' + getActiveBirdCount() + 'B ' + getActiveFishCount() + 'F';
            const rInfo = state.renderer.info.render;
            document.getElementById('stat-tris').textContent = (rInfo.triangles / 1000).toFixed(0) + 'k / ' + rInfo.calls;
            const hDens = state.aerialUniforms ? state.aerialUniforms.uAerialDensity.value : 0;
            document.getElementById('stat-air').textContent = 'σ=' + hDens.toFixed(4) + ' · Wind ' + state.windStrength.toFixed(1) + 'x · Sun ' + Math.round(state.sunIntensityScale * 100) + '%';
        }
    }
}

if (document.readyState === 'complete') {
    init();
} else {
    window.addEventListener('load', init);
}
