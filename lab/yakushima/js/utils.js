// 乱数・地形数学・GLSLノイズライブラリ
import { WATER_LEVEL } from './state.js';

const THREE = window.THREE;

// ============================================================
// 2. 乱数・地形数学・GLSLノイズライブラリ
// ============================================================
function seededRandom(seed) {
    let s = seed >>> 0;
    return function () {
        s = (s + 0x6D2B79F5) >>> 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function hash2D(ix, iz) {
    const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
    return n - Math.floor(n);
}

function valueNoise2D(x, z) {
    const ix = Math.floor(x), iz = Math.floor(z);
    const fx = x - ix, fz = z - iz;
    const ux = fx * fx * (3 - 2 * fx);
    const uz = fz * fz * (3 - 2 * fz);
    const a = hash2D(ix, iz);
    const b = hash2D(ix + 1, iz);
    const c = hash2D(ix, iz + 1);
    const d = hash2D(ix + 1, iz + 1);
    return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm2D(x, z, octaves = 4) {
    let val = 0, amp = 0.5, freq = 1.0, norm = 0;
    for (let i = 0; i < octaves; i++) {
        val += amp * valueNoise2D(x * freq, z * freq);
        norm += amp;
        freq *= 2.04;
        amp *= 0.5;
    }
    return val / norm;
}

function getStreamCenterX(z) {
    return Math.sin(z * 0.085) * 4.2 + Math.cos(z * 0.042 + 0.7) * 2.1 - 1.2;
}

function getTerrainHeight(x, z) {
    const base = (fbm2D(x * 0.042 + 12.3, z * 0.042 + 7.1, 4) - 0.45) * 4.6;
    const detail = (fbm2D(x * 0.16 + 3.1, z * 0.16 + 19.4, 3) - 0.5) * 0.65;
    const edgeRise = Math.pow(Math.max(0, (Math.hypot(x, z) - 24.0) / 28.0), 2.0) * 6.5;
    const streamDist = Math.abs(x - getStreamCenterX(z));
    const channel = Math.exp(-Math.pow(streamDist / 3.9, 2.2));
    const bankBlend = Math.exp(-Math.pow(streamDist / 6.5, 2.0));
    const rawLand = base * (1.0 - bankBlend * 0.55) + detail + edgeRise + 0.35;
    const streamBed = WATER_LEVEL - 0.72 + (valueNoise2D(x * 0.55, z * 0.55) - 0.5) * 0.24;
    return rawLand * (1.0 - channel) + streamBed * channel;
}

// メッシュ法線が確実に外向きになるよう検証・修正するヘルパー
function ensureOutwardNormals(geo) {
    geo.computeVertexNormals();
    const pos = geo.attributes.position;
    const norm = geo.attributes.normal;
    let cx = 0, cy = 0, cz = 0;
    for (let i = 0; i < pos.count; i++) {
        cx += pos.getX(i); cy += pos.getY(i); cz += pos.getZ(i);
    }
    cx /= pos.count; cy /= pos.count; cz /= pos.count;
    let dotSum = 0;
    for (let i = 0; i < pos.count; i++) {
        dotSum += (pos.getX(i) - cx) * norm.getX(i) + (pos.getY(i) - cy) * norm.getY(i) + (pos.getZ(i) - cz) * norm.getZ(i);
    }
    if (dotSum < 0 && geo.index) {
        const arr = geo.index.array;
        for (let i = 0; i < arr.length; i += 3) {
            const tmp = arr[i + 1];
            arr[i + 1] = arr[i + 2];
            arr[i + 2] = tmp;
        }
        geo.index.needsUpdate = true;
        geo.computeVertexNormals();
    }
    return geo;
}

const GLSL_NOISE_LIB = `
    float hash31(vec3 p) {
        p = fract(p * 0.1031);
        p += dot(p, p.yzx + 33.33);
        return fract((p.x + p.y) * p.z);
    }
    float noise3D(vec3 p) {
        vec3 i = floor(p);
        vec3 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float n000 = hash31(i + vec3(0,0,0));
        float n100 = hash31(i + vec3(1,0,0));
        float n010 = hash31(i + vec3(0,1,0));
        float n110 = hash31(i + vec3(1,1,0));
        float n001 = hash31(i + vec3(0,0,1));
        float n101 = hash31(i + vec3(1,0,1));
        float n011 = hash31(i + vec3(0,1,1));
        float n111 = hash31(i + vec3(1,1,1));
        return mix(
            mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
            mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
            f.z
        );
    }
    float fbm3D(vec3 p) {
        float s = 0.0, a = 0.5;
        for (int i = 0; i < 4; i++) {
            s += a * noise3D(p);
            p = p * 2.03 + vec3(13.1, 7.7, 5.3);
            a *= 0.5;
        }
        return s;
    }
    float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
    }
    float noise2D(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
    }
    float fbm2D(vec2 p) {
        float s = 0.0, a = 0.5;
        mat2 m = mat2(1.62, 1.17, -1.17, 1.62);
        for (int i = 0; i < 4; i++) {
            s += a * noise2D(p);
            p = m * p + vec2(17.3, 9.1);
            a *= 0.5;
        }
        return s;
    }
`;

// Open Ocean準拠の太陽透過率（Rayleigh + Mie + オゾン）

function smoothstepJS(e0, e1, x) {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
}

export {
    seededRandom,
    hash2D,
    valueNoise2D,
    fbm2D,
    getStreamCenterX,
    getTerrainHeight,
    ensureOutwardNormals,
    smoothstepJS,
    GLSL_NOISE_LIB
};
