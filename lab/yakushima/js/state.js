// ============================================================
// 1. グローバル設定・状態管理・プリセット
// ============================================================
const THREE = window.THREE;

export const isMobile = /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export const WATER_LEVEL = -0.35;

export const state = {
    scene: undefined,
    camera: undefined,
    renderer: undefined,
    clock: undefined,
    hemiLight: undefined,
    sunLight: undefined,
    fillLight: undefined,
    grassUniforms: undefined,
    fernUniforms: undefined,
    foliageUniforms: undefined,
    waterUniforms: undefined,
    sporeUniforms: undefined,
    godRayUniforms: undefined,
    skyUniforms: undefined,
    aerialUniforms: undefined,
    skyMesh: null,

    isInitialized: false,
    windStrength: 1.0,
    cloudCoverUI: 0.48,
    sunIntensityScale: 0.60,
    rainfall: 0.0,
    forestFog: 0.35,
    wetness: 0.0,
    mistUniforms: null,
    rainMesh: null,
    mistGroup: null,
    rainUniforms: null,
    currentTimeKey: 'morning',
    followDeerMode: false,
    followBirdMode: false,
    followFishMode: false,
    autoTourMode: false,
    audioEngine: null
};

export const mistMats = [];
export const wetUniform = { value: 0.0 };

export const audioMix = {
    master: 0.75,
    stream: 1.15,
    wind: 0.45,
    footsteps: 1.20,
    birds: 0.85,
    rain: 1.0
};

export const simStats = {
    grassBlades: 0,
    ferns: 0,
    trees: 0,
    needleClusters: 0,
    needlesTotal: 0,
    soilGrains: 0,
    rocks: 0,
    fpsFrames: 0,
    fpsAcc: 0,
    fpsDisplay: 60,
    msDisplay: 16.6,
    lastTelemetryUpdate: 0
};

export const keysPressed = {};
export const worldObstacles = [];
export const perchPoints = [];
export const branchAnchors = [];
export const deerList = [];
export const birdList = [];
export const fishList = [];

export const camState = {
    yaw: 0.55,
    pitch: 0.24,
    distance: 13.5,
    desiredYaw: 0.55,
    desiredPitch: 0.24,
    desiredDistance: 13.5,
    target: new THREE.Vector3(1.5, 1.3, 1.5),
    desiredTarget: new THREE.Vector3(1.5, 1.3, 1.5),
    isDragging: false,
    prevX: 0,
    prevY: 0,
    pinchDist: 0
};

export const timePresets = {
    morning: {
        bg: 0x162b26,
        fog: 0x26443d,
        fogDensity: 0.0155,
        hemiSky: 0x9ec9be,
        hemiGround: 0x1d2e1b,
        hemiIntensity: 0.85,
        sunColor: 0xfff0d4,
        sunIntensity: 2.35,
        sunPos: [26, 22, -24],
        rayColor: 0xd8f5e0,
        rayOpacity: 0.14,
        cloudCover: 0.48
    },
    noon: {
        bg: 0x254b58,
        fog: 0x3b6360,
        fogDensity: 0.0115,
        hemiSky: 0xc2e2eb,
        hemiGround: 0x25381f,
        hemiIntensity: 1.0,
        sunColor: 0xfffbf0,
        sunIntensity: 2.85,
        sunPos: [18, 38, -14],
        rayColor: 0xf4ffe8,
        rayOpacity: 0.18,
        cloudCover: 0.36
    },
    sunset: {
        bg: 0x2a1c1a,
        fog: 0x452d24,
        fogDensity: 0.0145,
        hemiSky: 0xdba078,
        hemiGround: 0x211913,
        hemiIntensity: 0.72,
        sunColor: 0xff9e5e,
        sunIntensity: 2.55,
        sunPos: [34, 9.5, -20],
        rayColor: 0xffba7a,
        rayOpacity: 0.16,
        cloudCover: 0.54
    }
};
