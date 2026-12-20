import {
    state,
    WATER_LEVEL,
    camState,
    keysPressed,
    timePresets,
    audioMix,
    deerList,
    birdList,
    fishList
} from './state.js';
import { getStreamCenterX, getTerrainHeight } from './utils.js';
import { applyLightingAndAtmosphere } from './environment.js';
import { YakushimaAudioEngine } from './audio.js';
import { setFlowerCounts } from './flowers.js';
import { setVineDensity } from './vines.js';
import { setBirdCount, setFishCount, setFishJumpInterval } from './wildlife.js';
import { startDroneTour, stopDroneTour, updateDroneTour, getDroneShotSpeedScale } from './droneTour.js';

const THREE = window.THREE;

// ============================================================
// 10. カメラ制御・矢印キー移動・UIイベント
// ============================================================
function updateCameraPosition(lerpFactor, dt) {
    let moveFwd = 0, moveSide = 0, moveUp = 0;
    if (keysPressed['ArrowUp'] || keysPressed['KeyW']) moveFwd += 1;
    if (keysPressed['ArrowDown'] || keysPressed['KeyS']) moveFwd -= 1;
    if (keysPressed['ArrowRight'] || keysPressed['KeyD']) moveSide += 1;
    if (keysPressed['ArrowLeft']) moveSide -= 1;
    if (keysPressed['KeyA']) moveUp += 1;
    if (keysPressed['KeyZ']) moveUp -= 1;

    if (moveFwd !== 0 || moveSide !== 0) {
        state.followDeerMode = false;
        state.followBirdMode = false;
        state.followFishMode = false;
        stopDroneTour();
        const moveSpeed = 7.5 * dt;
        const fwdX = -Math.sin(camState.yaw);
        const fwdZ = -Math.cos(camState.yaw);
        const rightX = Math.cos(camState.yaw);
        const rightZ = -Math.sin(camState.yaw);

        camState.desiredTarget.x += (fwdX * moveFwd + rightX * moveSide) * moveSpeed;
        camState.desiredTarget.z += (fwdZ * moveFwd + rightZ * moveSide) * moveSpeed;
        camState.desiredTarget.x = Math.max(-34, Math.min(34, camState.desiredTarget.x));
        camState.desiredTarget.z = Math.max(-34, Math.min(34, camState.desiredTarget.z));
        const gY = getTerrainHeight(camState.desiredTarget.x, camState.desiredTarget.z);
        if (camState.desiredTarget.y < gY + 0.14) camState.desiredTarget.y = gY + 0.25;
    }

    if (moveUp !== 0) {
        state.followDeerMode = false;
        state.followBirdMode = false;
        state.followFishMode = false;
        stopDroneTour();
        const vertSpeed = 6.0 * dt;
        const gY = getTerrainHeight(camState.desiredTarget.x, camState.desiredTarget.z);
        camState.desiredTarget.y = Math.max(gY + 0.12, Math.min(28.0, camState.desiredTarget.y + moveUp * vertSpeed));
    }

    if (state.autoTourMode) {
        updateDroneTour(dt);
    } else if (state.followDeerMode && deerList.length > 0) {
        const lead = deerList[0].root.position;
        camState.desiredTarget.set(lead.x, lead.y + 1.05, lead.z);
    } else if (state.followBirdMode && birdList.length > 0) {
        const leadBird = birdList[0].root.position;
        camState.desiredTarget.set(leadBird.x, leadBird.y + 0.08, leadBird.z);
    } else if (state.followFishMode && fishList.length > 0) {
        const leadFish = fishList.find((f) => f.root.visible) || fishList[0];
        const fp = leadFish.root.position;
        const fBed = getTerrainHeight(fp.x, fp.z);
        camState.desiredTarget.set(fp.x, Math.max(fBed + 0.12, fp.y + 0.02), fp.z);
    }

    if (state.autoTourMode) {
        // 全体スピードを50%に落とし、切り替え時は3.5秒かけてふわっと加速（鹿・鳥・魚はさらに20%の超スロー）
        const spdScale = getDroneShotSpeedScale();
        const maxPosStep = 0.575 * dt * Math.max(0.08, spdScale);
        const maxAngStep = 0.08 * dt * Math.max(0.08, spdScale);
        const maxDistStep = 0.45 * dt * Math.max(0.08, spdScale);

        const moveToward = (cur, target, maxStep) => {
            const d = target - cur;
            return Math.abs(d) <= maxStep ? target : cur + Math.sign(d) * maxStep;
        };

        const dx = camState.desiredTarget.x - camState.target.x;
        const dy = camState.desiredTarget.y - camState.target.y;
        const dz = camState.desiredTarget.z - camState.target.z;
        const distT = Math.hypot(dx, dy, dz);
        if (distT > maxPosStep) {
            const k = maxPosStep / distT;
            camState.target.x += dx * k;
            camState.target.y += dy * k;
            camState.target.z += dz * k;
        } else {
            camState.target.copy(camState.desiredTarget);
        }

        let dyaw = camState.desiredYaw - camState.yaw;
        while (dyaw > Math.PI) dyaw -= Math.PI * 2;
        while (dyaw < -Math.PI) dyaw += Math.PI * 2;
        camState.yaw += Math.max(-maxAngStep, Math.min(maxAngStep, dyaw));

        camState.pitch = moveToward(camState.pitch, camState.desiredPitch, maxAngStep * 0.65);
        camState.distance = moveToward(camState.distance, camState.desiredDistance, maxDistStep);
    } else {
        camState.yaw += (camState.desiredYaw - camState.yaw) * lerpFactor;
        camState.pitch += (camState.desiredPitch - camState.pitch) * lerpFactor;
        camState.distance += (camState.desiredDistance - camState.distance) * lerpFactor;
        camState.target.lerp(camState.desiredTarget, lerpFactor);
    }

    const cx = camState.target.x + Math.sin(camState.yaw) * Math.cos(camState.pitch) * camState.distance;
    const cz = camState.target.z + Math.cos(camState.yaw) * Math.cos(camState.pitch) * camState.distance;
    let cy = camState.target.y + Math.sin(camState.pitch) * camState.distance;

    // 川底より少し上までに緩和し、水中へスムーズに潜れるようにする
    const minCamY = getTerrainHeight(cx, cz) + 0.14;
    if (cy < minCamY) cy = minCamY;

    state.camera.position.set(cx, cy, cz);
    state.camera.lookAt(camState.target);
}

function setupControls() {
    const dom = state.renderer.domElement;

    // マウスドラッグ＆ホイール
    dom.addEventListener('mousedown', (e) => {
        camState.isDragging = true;
        camState.prevX = e.clientX;
        camState.prevY = e.clientY;
    });
    window.addEventListener('mouseup', () => { camState.isDragging = false; });
    window.addEventListener('mousemove', (e) => {
        if (!camState.isDragging) return;
        const dx = e.clientX - camState.prevX;
        const dy = e.clientY - camState.prevY;
        camState.prevX = e.clientX;
        camState.prevY = e.clientY;
        camState.desiredYaw -= dx * 0.0055;
        camState.desiredPitch = Math.max(-0.08, Math.min(1.25, camState.desiredPitch + dy * 0.0045));
    });
    dom.addEventListener('wheel', (e) => {
        e.preventDefault();
        camState.desiredDistance = Math.max(2.0, Math.min(34.0, camState.desiredDistance + e.deltaY * 0.012));
    }, { passive: false });

    // タッチ操作（1本指回転・2本指ピンチズーム）
    dom.addEventListener('touchstart', (e) => {
        if (e.touches.length === 1) {
            camState.isDragging = true;
            camState.prevX = e.touches[0].clientX;
            camState.prevY = e.touches[0].clientY;
        } else if (e.touches.length === 2) {
            camState.isDragging = false;
            camState.pinchDist = Math.hypot(
                e.touches[0].clientX - e.touches[1].clientX,
                e.touches[0].clientY - e.touches[1].clientY
            );
        }
    }, { passive: true });
    dom.addEventListener('touchmove', (e) => {
        if (e.touches.length === 1 && camState.isDragging) {
            const dx = e.touches[0].clientX - camState.prevX;
            const dy = e.touches[0].clientY - camState.prevY;
            camState.prevX = e.touches[0].clientX;
            camState.prevY = e.touches[0].clientY;
            camState.desiredYaw -= dx * 0.0065;
            camState.desiredPitch = Math.max(-0.08, Math.min(1.25, camState.desiredPitch + dy * 0.0055));
        } else if (e.touches.length === 2) {
            const dist = Math.hypot(
                e.touches[0].clientX - e.touches[1].clientX,
                e.touches[0].clientY - e.touches[1].clientY
            );
            const delta = camState.pinchDist - dist;
            camState.pinchDist = dist;
            camState.desiredDistance = Math.max(2.0, Math.min(34.0, camState.desiredDistance + delta * 0.04));
        }
    }, { passive: true });
    dom.addEventListener('touchend', () => { camState.isDragging = false; });

    // 矢印キー・WASD移動
    window.addEventListener('keydown', (e) => {
        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
            e.preventDefault();
        }
        keysPressed[e.code] = true;
    });
    window.addEventListener('keyup', (e) => {
        keysPressed[e.code] = false;
    });

    // 風の強さスライダー
    const windSlider = document.getElementById('wind-slider');
    const windVal = document.getElementById('wind-value');
    windSlider.addEventListener('input', (e) => {
        state.windStrength = parseFloat(e.target.value);
        windVal.textContent = state.windStrength.toFixed(1) + 'x';
    });

    // 雲量スライダー
    const cloudSlider = document.getElementById('cloud-slider');
    const cloudVal = document.getElementById('cloud-value');
    if (cloudSlider && cloudVal) {
        cloudSlider.addEventListener('input', (e) => {
            state.cloudCoverUI = parseFloat(e.target.value);
            cloudVal.textContent = Math.round(state.cloudCoverUI * 100) + '%';
            if (state.skyUniforms) {
                const rainFallSlider = (typeof state.rainfall !== 'undefined' ? state.rainfall : 0);
                state.skyUniforms.uCloudCover.value = Math.min(0.95, Math.max(0.0, 0.64 - state.cloudCoverUI * 0.30 - rainFallSlider * 0.38));
            }
        });
    }

    // 太陽光の強さスライダー（デフォルト60%）
    const sunSlider = document.getElementById('sun-slider');
    const sunVal = document.getElementById('sun-value');
    if (sunSlider && sunVal) {
        sunSlider.addEventListener('input', (e) => {
            state.sunIntensityScale = parseFloat(e.target.value);
            sunVal.textContent = Math.round(state.sunIntensityScale * 100) + '%';
            applyLightingAndAtmosphere(timePresets[state.currentTimeKey] || timePresets.morning);
        });
    }

    // Rainfall スライダー
    const rainfallSlider = document.getElementById('rainfall-slider');
    const rainfallVal = document.getElementById('rainfall-value');
    if (rainfallSlider && rainfallVal) {
        rainfallSlider.addEventListener('input', (e) => {
            state.rainfall = parseFloat(e.target.value);
            rainfallVal.textContent = Math.round(state.rainfall * 100) + '%';
        });
    }

    // Forest Fog スライダー
    const fogSlider = document.getElementById('fog-slider');
    const fogVal = document.getElementById('fog-value');
    if (fogSlider && fogVal) {
        fogSlider.addEventListener('input', (e) => {
            state.forestFog = parseFloat(e.target.value);
            fogVal.textContent = Math.round(state.forestFog * 100) + '%';
            if (state.scene && state.scene.fog) {
                const preset = timePresets[state.currentTimeKey] || timePresets.morning;
                state.scene.fog.density = preset.fogDensity * (0.35 + state.forestFog * 1.75);
            }
            if (state.aerialUniforms) {
                state.aerialUniforms.uAerialFogBoost.value = 0.15 + state.forestFog * 2.15;
            }
        });
    }

    // Rain ボリュームスライダー
    const rainVolSlider = document.getElementById('rain-vol-slider');
    const rainVolVal = document.getElementById('rain-vol-val');
    if (rainVolSlider && rainVolVal) {
        rainVolSlider.addEventListener('input', (e) => {
            const v = parseFloat(e.target.value);
            audioMix.rain = v;
            rainVolVal.textContent = Math.round(v * 100) + '%';
            if (state.audioEngine) state.audioEngine.setChannelVolume('rain', v);
        });
    }

    // 立体自然音ボタン＆個別ミキサー
    const audioBtn = document.getElementById('audio-toggle-btn');
    const volSlider = document.getElementById('volume-slider');
    const volVal = document.getElementById('volume-val');
    const streamVolSlider = document.getElementById('stream-vol-slider');
    const streamVolVal = document.getElementById('stream-vol-val');
    const windVolSlider = document.getElementById('wind-vol-slider');
    const windVolVal = document.getElementById('wind-vol-val');
    const footstepVolSlider = document.getElementById('footstep-vol-slider');
    const footstepVolVal = document.getElementById('footstep-vol-val');
    const birdVolSlider = document.getElementById('bird-vol-slider');
    const birdVolVal = document.getElementById('bird-vol-val');

    audioBtn.addEventListener('click', () => {
        if (!state.audioEngine) state.audioEngine = new YakushimaAudioEngine();
        const playing = state.audioEngine.toggle();
        audioBtn.textContent = playing ? 'Mute Audio' : 'Enable Audio';
        audioBtn.className = playing
            ? 'text-xs px-3 py-1 rounded-lg bg-amber-600/85 hover:bg-amber-500 text-white font-medium transition shadow'
            : 'text-xs px-3 py-1 rounded-lg bg-emerald-600/80 hover:bg-emerald-500 text-white font-medium transition shadow';
    });

    volSlider.addEventListener('input', (e) => {
        const v = parseFloat(e.target.value);
        audioMix.master = v;
        volVal.textContent = Math.round(v * 100) + '%';
        if (state.audioEngine) state.audioEngine.setVolume(v);
    });
    streamVolSlider.addEventListener('input', (e) => {
        const v = parseFloat(e.target.value);
        audioMix.stream = v;
        streamVolVal.textContent = Math.round(v * 100) + '%';
        if (state.audioEngine) state.audioEngine.setChannelVolume('stream', v);
    });
    windVolSlider.addEventListener('input', (e) => {
        const v = parseFloat(e.target.value);
        audioMix.wind = v;
        windVolVal.textContent = Math.round(v * 100) + '%';
        if (state.audioEngine) state.audioEngine.setChannelVolume('wind', v);
    });
    footstepVolSlider.addEventListener('input', (e) => {
        const v = parseFloat(e.target.value);
        audioMix.footsteps = v;
        footstepVolVal.textContent = Math.round(v * 100) + '%';
        if (state.audioEngine) state.audioEngine.setChannelVolume('footsteps', v);
    });
    birdVolSlider.addEventListener('input', (e) => {
        const v = parseFloat(e.target.value);
        audioMix.birds = v;
        birdVolVal.textContent = Math.round(v * 100) + '%';
        if (state.audioEngine) state.audioEngine.setChannelVolume('birds', v);
    });

    // 時間帯切替
    const timeBtns = document.querySelectorAll('.time-btn');
    timeBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            const preset = timePresets[btn.dataset.time];
            if (!preset) return;
            state.currentTimeKey = btn.dataset.time;

            timeBtns.forEach(b => {
                b.className = 'time-btn text-xs py-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/10 text-emerald-100 transition';
            });
            btn.className = 'time-btn text-xs py-1.5 rounded-xl bg-emerald-600/75 border border-emerald-300/40 text-white font-medium transition';

            if (typeof preset.cloudCover === 'number') {
                state.cloudCoverUI = preset.cloudCover;
                if (cloudSlider && cloudVal) {
                    cloudSlider.value = state.cloudCoverUI.toFixed(2);
                    cloudVal.textContent = Math.round(state.cloudCoverUI * 100) + '%';
                }
            }
            applyLightingAndAtmosphere(preset);
        });
    });

    // カメラプリセット
    const camAutoBtn = document.getElementById('cam-auto');
    const syncAutoBtn = () => {
        if (!camAutoBtn) return;
        camAutoBtn.className = state.autoTourMode
            ? 'text-[11px] py-1.5 rounded-xl bg-emerald-600/75 border border-emerald-300/40 text-white font-medium transition'
            : 'text-[11px] py-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/10 text-emerald-100 transition';
    };

    document.getElementById('cam-forest').addEventListener('click', () => {
        state.followDeerMode = false;
        state.followBirdMode = false;
        state.followFishMode = false;
        stopDroneTour();
        syncAutoBtn();
        camState.desiredTarget.set(1.5, 1.3, 1.5);
        camState.desiredDistance = 13.5;
        camState.desiredPitch = 0.24;
    });
    document.getElementById('cam-stream').addEventListener('click', () => {
        state.followDeerMode = false;
        state.followBirdMode = false;
        state.followFishMode = false;
        stopDroneTour();
        syncAutoBtn();
        const sx = getStreamCenterX(2.0);
        camState.desiredTarget.set(sx, WATER_LEVEL + 0.6, 2.0);
        camState.desiredDistance = 6.2;
        camState.desiredPitch = 0.22;
    });
    document.getElementById('cam-deer').addEventListener('click', () => {
        state.followDeerMode = true;
        state.followBirdMode = false;
        state.followFishMode = false;
        stopDroneTour();
        syncAutoBtn();
        camState.desiredDistance = 3.8;
        camState.desiredPitch = 0.16;
    });
    document.getElementById('cam-bird').addEventListener('click', () => {
        state.followDeerMode = false;
        state.followBirdMode = true;
        state.followFishMode = false;
        stopDroneTour();
        syncAutoBtn();
        camState.desiredDistance = 2.6;
        camState.desiredPitch = 0.14;
    });
    const camFishBtn = document.getElementById('cam-fish');
    if (camFishBtn) {
        camFishBtn.addEventListener('click', () => {
            state.followDeerMode = false;
            state.followBirdMode = false;
            state.followFishMode = true;
            stopDroneTour();
            syncAutoBtn();
            camState.desiredDistance = 1.65;
            camState.desiredPitch = 0.02;
        });
    }
    if (camAutoBtn) {
        camAutoBtn.addEventListener('click', () => {
            if (state.autoTourMode) {
                stopDroneTour();
            } else {
                startDroneTour();
            }
            syncAutoBtn();
        });
    }

    // 設定パネル開閉
    const toggleBtn = document.getElementById('toggle-panel-btn');
    const panelHeader = document.getElementById('panel-header');
    const controlsBody = document.getElementById('controls-body');
    if (toggleBtn && controlsBody) {
        const togglePanel = () => {
            const isHidden = controlsBody.classList.toggle('hidden');
            toggleBtn.textContent = isHidden ? 'Show' : 'Hide';
        };
        toggleBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            togglePanel();
        });
        if (panelHeader) {
            panelHeader.addEventListener('click', togglePanel);
        }
    }

    // 花の株数スライダー連携
    const bindFlowerSlider = (sliderId, valId, key) => {
        const slider = document.getElementById(sliderId);
        const val = document.getElementById(valId);
        if (!slider || !val) return;
        slider.addEventListener('input', (e) => {
            const count = parseInt(e.target.value, 10);
            val.textContent = String(count);
            setFlowerCounts({ [key]: count });
        });
    };
    bindFlowerSlider('flower-rhodo-slider', 'flower-rhodo-val', 'rhodo');
    bindFlowerSlider('flower-violet-slider', 'flower-violet-val', 'violet');
    bindFlowerSlider('flower-jewel-slider', 'flower-jewel-val', 'jewelweed');
    bindFlowerSlider('flower-lily-slider', 'flower-lily-val', 'lily');

    // 蔦・サルオガセの密度スライダー連携
    const vineSlider = document.getElementById('vine-density-slider');
    const vineVal = document.getElementById('vine-density-val');
    if (vineSlider && vineVal) {
        vineSlider.addEventListener('change', (e) => {
            const v = parseFloat(e.target.value);
            vineVal.textContent = Math.round(v * 100) + '%';
            setVineDensity(v);
        });
        vineSlider.addEventListener('input', (e) => {
            const v = parseFloat(e.target.value);
            vineVal.textContent = Math.round(v * 100) + '%';
        });
    }

    // 渓流の魚の数スライダー連携
    const fishSlider = document.getElementById('fish-count-slider');
    const fishVal = document.getElementById('fish-count-val');
    if (fishSlider && fishVal) {
        fishSlider.addEventListener('input', (e) => {
            const count = parseInt(e.target.value, 10);
            fishVal.textContent = String(count);
            setFishCount(count);
        });
    }

    // 魚のジャンプ平均間隔スライダー連携（分散30秒²）
    const fishJumpSlider = document.getElementById('fish-jump-slider');
    const fishJumpVal = document.getElementById('fish-jump-val');
    if (fishJumpSlider && fishJumpVal) {
        fishJumpSlider.addEventListener('input', (e) => {
            const sec = parseInt(e.target.value, 10);
            fishJumpVal.textContent = sec <= 0 ? 'Off' : sec + 's';
            setFishJumpInterval(sec);
        });
    }

    // 森の小鳥の数スライダー連携
    const birdSlider = document.getElementById('bird-count-slider');
    const birdVal = document.getElementById('bird-count-val');
    if (birdSlider && birdVal) {
        birdSlider.addEventListener('input', (e) => {
            const count = parseInt(e.target.value, 10);
            birdVal.textContent = String(count);
            setBirdCount(count);
        });
    }

    // 設定画面からカーソルが離れたらパネル＆左上タイトルをふわっとフェードアウト
    const controlPanel = document.getElementById('control-panel');
    const siteHeader = document.getElementById('site-header');
    if (controlPanel && siteHeader) {
        let fadeTimer = null;
        const showHud = () => {
            if (fadeTimer) {
                clearTimeout(fadeTimer);
                fadeTimer = null;
            }
            controlPanel.classList.remove('hud-hidden');
            siteHeader.classList.remove('hud-hidden');
        };
        const hideHud = () => {
            if (fadeTimer) clearTimeout(fadeTimer);
            fadeTimer = setTimeout(() => {
                controlPanel.classList.add('hud-hidden');
                siteHeader.classList.add('hud-hidden');
            }, 600);
        };
        controlPanel.addEventListener('mouseenter', showHud);
        controlPanel.addEventListener('mouseleave', hideHud);
    }
}

export {
    updateCameraPosition,
    setupControls
};
