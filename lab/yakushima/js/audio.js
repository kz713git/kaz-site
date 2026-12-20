import { state, audioMix, WATER_LEVEL } from './state.js';
import { getStreamCenterX } from './utils.js';

const THREE = window.THREE;

// ============================================================
// 3. 物理モデリング立体自然音響エンジン（せせらぎ・1/fゆらぎ風・草踏み足音・鳥のさえずり）
// ============================================================
class YakushimaAudioEngine {
    constructor() {
        this.ctx = null;
        this.isPlaying = false;
        this.masterGain = null;
        this.streamGain = null;
        this.windGain = null;
        this.footstepGain = null;
        this.birdGain = null;
        this.streamPanner = null;
        this.windPanner = null;
        this.streamFilter = null;
        this.windFilter = null;
        this.noiseBuf = null;
        this.nextBubbleTime = 0;
        this.nextDropTime = 0;
        this.fluctPhases = [];
        for (let i = 0; i < 10; i++) {
            this.fluctPhases.push({ freq: 0.09 * Math.pow(1.618, i), phase: Math.random() * Math.PI * 2, amp: 1.0 / Math.pow(1.42, i) });
        }
    }

    createPanner() {
        if (this.ctx.createStereoPanner) return this.ctx.createStereoPanner();
        const g = this.ctx.createGain();
        g.pan = { value: 0, setTargetAtTime: () => {} };
        return g;
    }

    initGraph() {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        this.ctx = new AudioCtx();

        // 3秒のピンク寄りノイズバッファ生成
        const sr = this.ctx.sampleRate;
        const len = sr * 3;
        this.noiseBuf = this.ctx.createBuffer(2, len, sr);
        for (let ch = 0; ch < 2; ch++) {
            const data = this.noiseBuf.getChannelData(ch);
            let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
            for (let i = 0; i < len; i++) {
                const w = Math.random() * 2 - 1;
                b0 = 0.99886 * b0 + w * 0.0555179;
                b1 = 0.99332 * b1 + w * 0.0750759;
                b2 = 0.96900 * b2 + w * 0.1538520;
                b3 = 0.86650 * b3 + w * 0.3104856;
                b4 = 0.55000 * b4 + w * 0.5329522;
                b5 = -0.7616 * b5 - w * 0.0168980;
                data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.045;
                b6 = w * 0.115926;
            }
        }

        // マスター＆チャンネルバス
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = audioMix.master;
        this.masterGain.connect(this.ctx.destination);

        // 森のやわらかな空間リバーブ（ディレイフィードバック）
        const revIn = this.ctx.createGain();
        const d1 = this.ctx.createDelay(); d1.delayTime.value = 0.17;
        const d2 = this.ctx.createDelay(); d2.delayTime.value = 0.29;
        const fb = this.ctx.createGain(); fb.gain.value = 0.22;
        const revLP = this.ctx.createBiquadFilter(); revLP.type = 'lowpass'; revLP.frequency.value = 2600;
        const revOut = this.ctx.createGain(); revOut.gain.value = 0.22;
        revIn.connect(d1); d1.connect(d2); d2.connect(revLP); revLP.connect(fb); fb.connect(d1);
        revLP.connect(revOut); revOut.connect(this.masterGain);
        this.reverbSend = revIn;

        // 1) 渓流のせせらぎバス（深層水流＋瀬音＋浅瀬飛沫）
        this.streamGain = this.ctx.createGain();
        this.streamGain.gain.value = 0.48 * audioMix.stream;
        this.streamPanner = this.createPanner();
        this.streamGain.connect(this.streamPanner);
        this.streamPanner.connect(this.masterGain);
        this.streamPanner.connect(this.reverbSend);

        const streamSrc1 = this.ctx.createBufferSource();
        streamSrc1.buffer = this.noiseBuf;
        streamSrc1.loop = true;
        this.streamFilter = this.ctx.createBiquadFilter();
        this.streamFilter.type = 'bandpass';
        this.streamFilter.frequency.value = 950;
        this.streamFilter.Q.value = 0.65;
        const s1Gain = this.ctx.createGain();
        s1Gain.gain.value = 0.72;
        streamSrc1.connect(this.streamFilter);
        this.streamFilter.connect(s1Gain);
        s1Gain.connect(this.streamGain);
        streamSrc1.start();

        const streamSrc2 = this.ctx.createBufferSource();
        streamSrc2.buffer = this.noiseBuf;
        streamSrc2.loop = true;
        const lowRumble = this.ctx.createBiquadFilter();
        lowRumble.type = 'lowpass';
        lowRumble.frequency.value = 280;
        const s2Gain = this.ctx.createGain();
        s2Gain.gain.value = 0.55;
        streamSrc2.connect(lowRumble);
        lowRumble.connect(s2Gain);
        s2Gain.connect(this.streamGain);
        streamSrc2.start(0, 1.1);

        // 2) 森を渡る1/fゆらぎ風音バス
        this.windGain = this.ctx.createGain();
        this.windGain.gain.value = 0.16 * audioMix.wind;
        this.windPanner = this.createPanner();
        this.windGain.connect(this.windPanner);
        this.windPanner.connect(this.masterGain);
        this.windPanner.connect(this.reverbSend);

        const windSrc = this.ctx.createBufferSource();
        windSrc.buffer = this.noiseBuf;
        windSrc.loop = true;
        this.windFilter = this.ctx.createBiquadFilter();
        this.windFilter.type = 'bandpass';
        this.windFilter.frequency.value = 460;
        this.windFilter.Q.value = 1.4;
        windSrc.connect(this.windFilter);
        this.windFilter.connect(this.windGain);
        windSrc.start(0, 0.5);

        // 3) 鹿の足音＆小鳥のさえずりバス
        this.footstepGain = this.ctx.createGain();
        this.footstepGain.gain.value = 0.95 * audioMix.footsteps;
        this.footstepGain.connect(this.masterGain);

        this.birdGain = this.ctx.createGain();
        this.birdGain.gain.value = 0.55 * audioMix.birds;
        this.birdGain.connect(this.masterGain);
        this.birdGain.connect(this.reverbSend);

        // 4) 雨音3層（針葉を打つ高域・地面を叩く広帯域・個別の大粒滴音）
        this.rainGain = this.ctx.createGain();
        this.rainGain.gain.value = 0.0;
        this.rainGain.connect(this.masterGain);
        this.rainGain.connect(this.reverbSend);

        // 4a) 針葉を打つ繊細な高域雨音（バンドパス高域ノイズ）
        this.rainNeedleGain = this.ctx.createGain();
        this.rainNeedleGain.gain.value = 0.35;
        this.rainNeedleGain.connect(this.rainGain);
        const needleSrc = this.ctx.createBufferSource();
        needleSrc.buffer = this.noiseBuf;
        needleSrc.loop = true;
        this.rainNeedleFilter = this.ctx.createBiquadFilter();
        this.rainNeedleFilter.type = 'bandpass';
        this.rainNeedleFilter.frequency.value = 6200;
        this.rainNeedleFilter.Q.value = 0.9;
        needleSrc.connect(this.rainNeedleFilter);
        this.rainNeedleFilter.connect(this.rainNeedleGain);
        needleSrc.start(0, 0.3);

        // 4b) 苔や地面を叩くしっとりした広帯域雨音（ローパスノイズ＋ゆらぎ）
        this.rainBodyGain = this.ctx.createGain();
        this.rainBodyGain.gain.value = 0.75;
        this.rainBodyGain.connect(this.rainGain);

        // 4c) 大粒雨滴の個別ピチャン音バス
        this.rainPlinkGain = this.ctx.createGain();
        this.rainPlinkGain.gain.value = 0.45;
        this.rainPlinkGain.connect(this.rainGain);
        this._rainMasterScale = 1.0;
        const bodySrc = this.ctx.createBufferSource();
        bodySrc.buffer = this.noiseBuf;
        bodySrc.loop = true;
        this.rainBodyFilter = this.ctx.createBiquadFilter();
        this.rainBodyFilter.type = 'lowpass';
        this.rainBodyFilter.frequency.value = 780;
        this.rainBodyFilter.Q.value = 0.6;
        bodySrc.connect(this.rainBodyFilter);
        this.rainBodyFilter.connect(this.rainBodyGain);
        bodySrc.start(0, 1.7);

        this.nextPlinkTime = 0;
    }

    toggle() {
        if (!this.ctx) this.initGraph();
        if (this.isPlaying) {
            this.ctx.suspend();
            this.isPlaying = false;
        } else {
            this.ctx.resume();
            this.isPlaying = true;
        }
        return this.isPlaying;
    }

    setVolume(v) {
        if (this.masterGain && this.ctx) {
            this.masterGain.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
        }
    }

    setChannelVolume(channel, v) {
        if (!this.ctx) return;
        const t = this.ctx.currentTime;
        if (channel === 'stream' && this.streamGain) this.streamGain.gain.setTargetAtTime(0.48 * v, t, 0.08);
        if (channel === 'wind' && this.windGain) this.windGain.gain.setTargetAtTime(0.16 * v, t, 0.08);
        if (channel === 'footsteps' && this.footstepGain) this.footstepGain.gain.setTargetAtTime(0.95 * v, t, 0.05);
        if (channel === 'birds' && this.birdGain) this.birdGain.gain.setTargetAtTime(0.55 * v, t, 0.05);
        if (channel === 'rain' && this.rainGain) this._rainMasterScale = v;
    }

    computePanAndAtten(worldPos, maxDist) {
        if (!state.camera) return { pan: 0, atten: 0 };
        const dx = worldPos.x - state.camera.position.x;
        const dy = worldPos.y - state.camera.position.y;
        const dz = worldPos.z - state.camera.position.z;
        const dist = Math.hypot(dx, dy, dz);
        if (dist > maxDist) return { pan: 0, atten: 0 };
        const atten = Math.pow(Math.max(0, 1.0 - dist / maxDist), 1.65);
        const right = new THREE.Vector3(1, 0, 0).applyQuaternion(state.camera.quaternion);
        const dir = new THREE.Vector3(dx, dy, dz).normalize();
        const pan = Math.max(-0.95, Math.min(0.95, right.dot(dir)));
        return { pan, atten };
    }

    // 草と苔を柔らかく踏みしめるソフトな足音（ポクポク音なし）
    playDeerFootstep(worldPos, surfaceType = 'grass', intensity = 1.0) {
        if (!this.isPlaying || !this.ctx || !this.noiseBuf) return;
        const { pan, atten } = this.computePanAndAtten(worldPos, 20.0);
        if (atten < 0.02) return;

        const now = this.ctx.currentTime;
        const panner = this.createPanner();
        panner.pan.value = pan;
        panner.connect(this.footstepGain);

        // 1) 苔と湿った土の柔らかな低域クッション音
        const thudSrc = this.ctx.createBufferSource();
        thudSrc.buffer = this.noiseBuf;
        const thudLP = this.ctx.createBiquadFilter();
        thudLP.type = 'lowpass';
        thudLP.frequency.value = surfaceType === 'water' ? 320 : 210;
        const thudEnv = this.ctx.createGain();
        const lvl = atten * intensity * 0.45;
        thudEnv.gain.setValueAtTime(0.0001, now);
        thudEnv.gain.linearRampToValueAtTime(lvl, now + 0.028);
        thudEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
        thudSrc.connect(thudLP); thudLP.connect(thudEnv); thudEnv.connect(panner);
        thudSrc.start(now, Math.random() * 2.0, 0.22);

        // 2) 草葉を柔らかく押し分ける「サッ…フサッ…」擦過音
        const brushSrc = this.ctx.createBufferSource();
        brushSrc.buffer = this.noiseBuf;
        const brushBP = this.ctx.createBiquadFilter();
        brushBP.type = 'bandpass';
        brushBP.frequency.value = surfaceType === 'water' ? 1850 : (1150 + Math.random() * 420);
        brushBP.Q.value = surfaceType === 'water' ? 1.4 : 0.95;
        const brushEnv = this.ctx.createGain();
        const bLvl = atten * intensity * (surfaceType === 'water' ? 0.55 : 0.36);
        brushEnv.gain.setValueAtTime(0.0001, now + 0.01);
        brushEnv.gain.linearRampToValueAtTime(bLvl, now + 0.055);
        brushEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.21);
        brushSrc.connect(brushBP); brushBP.connect(brushEnv); brushEnv.connect(panner);
        brushSrc.start(now + 0.01, Math.random() * 2.0, 0.25);
    }

    // 屋久島野鳥4種の鳴管（Syrinx）ベースリアルさえずり合成（倍音＋微小ブレスノイズ＋種別フレーズ）
    playBirdChirp(worldPos, speciesIdx = 0) {
        if (!this.isPlaying || !this.ctx) return;
        const { pan, atten } = this.computePanAndAtten(worldPos, 34.0);
        if (atten < 0.03) return;

        const now = this.ctx.currentTime;
        const panner = this.createPanner();
        panner.pan.value = pan;
        panner.connect(this.birdGain);

        const playSyllable = (t0, dur, f0, f1, peak, hasVibrato = false, harmonicAmt = 0.14) => {
            const osc = this.ctx.createOscillator();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(f0, t0);
            osc.frequency.exponentialRampToValueAtTime(Math.max(200, f1), t0 + dur);

            // 鳥の澄んだ第2倍音（弱めに加えて「生っぽい」響きを出す）
            const harm = this.ctx.createOscillator();
            harm.type = 'sine';
            harm.frequency.setValueAtTime(f0 * 2.0, t0);
            harm.frequency.exponentialRampToValueAtTime(Math.max(400, f1 * 2.0), t0 + dur);
            const hGain = this.ctx.createGain();
            hGain.gain.value = harmonicAmt;

            const env = this.ctx.createGain();
            env.gain.setValueAtTime(0.0001, t0);
            env.gain.linearRampToValueAtTime(peak, t0 + Math.min(0.018, dur * 0.22));
            env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

            if (hasVibrato) {
                const lfo = this.ctx.createOscillator();
                const lfoGain = this.ctx.createGain();
                lfo.frequency.value = 24 + Math.random() * 5;
                lfoGain.gain.value = f0 * 0.022;
                lfo.connect(lfoGain);
                lfoGain.connect(osc.frequency);
                lfo.start(t0);
                lfo.stop(t0 + dur + 0.02);
            }

            osc.connect(env);
            harm.connect(hGain);
            hGain.connect(env);
            env.connect(panner);

            // 鳴き始めの繊細な息ノイズ（電子音・ビヨビヨ感を消す）
            if (this.noiseBuf) {
                const nSrc = this.ctx.createBufferSource();
                nSrc.buffer = this.noiseBuf;
                const bp = this.ctx.createBiquadFilter();
                bp.type = 'bandpass';
                bp.frequency.value = (f0 + f1) * 0.5;
                bp.Q.value = 6.5;
                const nGain = this.ctx.createGain();
                nGain.gain.setValueAtTime(0.0001, t0);
                nGain.gain.linearRampToValueAtTime(peak * 0.18, t0 + dur * 0.16);
                nGain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur * 0.65);
                nSrc.connect(bp);
                bp.connect(nGain);
                nGain.connect(panner);
                nSrc.start(t0, Math.random() * 1.2, dur + 0.02);
            }

            osc.start(t0);
            harm.start(t0);
            osc.stop(t0 + dur + 0.02);
            harm.stop(t0 + dur + 0.02);
        };

        const sp = speciesIdx % 4;
        const jitter = 0.96 + Math.random() * 0.08;
        if (sp === 0) {
            // メジロ（チィ・チィ・チュリリ）
            playSyllable(now, 0.065, 5100 * jitter, 5650 * jitter, atten * 0.11, false, 0.10);
            playSyllable(now + 0.105, 0.06, 5250 * jitter, 5800 * jitter, atten * 0.11, false, 0.10);
            playSyllable(now + 0.21, 0.13, 4700 * jitter, 6100 * jitter, atten * 0.13, true, 0.14);
        } else if (sp === 1) {
            // ルリビタキ（ヒョロリ…澄んだフルート状の下降句）
            playSyllable(now, 0.11, 3850 * jitter, 3420 * jitter, atten * 0.13, false, 0.08);
            playSyllable(now + 0.14, 0.09, 4120 * jitter, 3550 * jitter, atten * 0.12, false, 0.08);
            playSyllable(now + 0.27, 0.18, 3600 * jitter, 2950 * jitter, atten * 0.13, true, 0.07);
        } else if (sp === 2) {
            // コマドリ（ヒン・カラカラカラ…小刻みなトリル）
            playSyllable(now, 0.16, 3300 * jitter, 4650 * jitter, atten * 0.12, false, 0.12);
            for (let k = 0; k < 4; k++) {
                playSyllable(now + 0.20 + k * 0.072, 0.055, (4250 - k * 140) * jitter, (3850 - k * 140) * jitter, atten * 0.11, false, 0.15);
            }
        } else {
            // ヤマガラ（ツーツー・ピー…澄んだ2音ホイッスル）
            playSyllable(now, 0.11, 3950 * jitter, 3900 * jitter, atten * 0.12, false, 0.09);
            playSyllable(now + 0.15, 0.12, 3980 * jitter, 3920 * jitter, atten * 0.12, false, 0.09);
            playSyllable(now + 0.31, 0.22, 4650 * jitter, 4220 * jitter, atten * 0.14, false, 0.11);
        }
    }

    playStreamBubble(pan, atten) {
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        osc.type = 'sine';
        const f0 = 380 + Math.random() * 1450;
        const dur = 0.035 + Math.random() * 0.055;
        osc.frequency.setValueAtTime(f0, now);
        osc.frequency.exponentialRampToValueAtTime(f0 * (1.35 + Math.random() * 0.45), now + dur);

        const env = this.ctx.createGain();
        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(atten * 0.055, now + 0.008);
        env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

        const p = this.createPanner();
        p.pan.value = Math.max(-0.95, Math.min(0.95, pan + (Math.random() - 0.5) * 0.4));
        osc.connect(env); env.connect(p); p.connect(this.streamGain);
        osc.start(now); osc.stop(now + dur + 0.01);
    }

    update(elapsed, windStr, cam) {
        if (!this.isPlaying || !this.ctx || !cam) return;
        const now = this.ctx.currentTime;

        // 1/fゆらぎ合成
        let f1 = 0, norm = 0;
        for (let i = 0; i < this.fluctPhases.length; i++) {
            const p = this.fluctPhases[i];
            f1 += Math.sin(elapsed * p.freq + p.phase) * p.amp;
            norm += p.amp;
        }
        const pinkFluct = 0.5 + 0.5 * (f1 / norm);

        // カメラと渓流の相対位置・パン
        const sx = getStreamCenterX(cam.position.z);
        const streamPos = new THREE.Vector3(sx, WATER_LEVEL, cam.position.z);
        const distStream = cam.position.distanceTo(streamPos);
        const streamAtten = Math.max(0.18, Math.min(1.15, 1.0 / (1.0 + distStream * 0.085)));
        const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
        const toStream = streamPos.clone().sub(cam.position).normalize();
        const streamPan = Math.max(-0.88, Math.min(0.88, right.dot(toStream)));

        this.streamPanner.pan.setTargetAtTime(streamPan, now, 0.12);
        this.streamGain.gain.setTargetAtTime(0.48 * audioMix.stream * streamAtten, now, 0.12);
        this.streamFilter.frequency.setTargetAtTime(750 + pinkFluct * 520 + streamAtten * 250, now, 0.15);

        // 風音（1/fゆらぎ＋高度連動）
        const altBoost = 0.75 + Math.min(0.65, Math.max(0, cam.position.y - 1.5) * 0.06);
        const wLevel = 0.14 * audioMix.wind * windStr * (0.45 + 0.75 * pinkFluct) * altBoost;
        this.windGain.gain.setTargetAtTime(wLevel, now, 0.18);
        this.windFilter.frequency.setTargetAtTime(280 + windStr * 260 + pinkFluct * 380, now, 0.2);
        this.windPanner.pan.setTargetAtTime(Math.sin(elapsed * 0.27) * 0.65, now, 0.25);

        // 渓流の気泡音（Minnaert共振）
        if (now > this.nextBubbleTime) {
            this.playStreamBubble(streamPan, streamAtten);
            this.nextBubbleTime = now + 0.045 + Math.random() * 0.14;
        }

        // 雨音（3層）
        const rf = (typeof state.rainfall !== 'undefined' ? state.rainfall : 0);
        const rainScale = (typeof audioMix !== 'undefined' ? audioMix.rain : 1.0) * (this._rainMasterScale || 1.0);
        const needleLevel = 0.30 * rf * rainScale;
        const bodyLevel = 0.78 * rf * rainScale;
        this.rainNeedleGain.gain.setTargetAtTime(needleLevel, now, 0.12);
        this.rainBodyGain.gain.setTargetAtTime(bodyLevel, now, 0.12);
        this.rainNeedleFilter.frequency.setTargetAtTime(5600 + pinkFluct * 1800, now, 0.25);
        this.rainBodyFilter.frequency.setTargetAtTime(620 + windStr * 220 + pinkFluct * 260, now, 0.2);
        if (this.rainGain) this.rainGain.gain.setTargetAtTime(Math.min(1.0, rf * 1.2) * rainScale, now, 0.12);
        if (now > this.nextPlinkTime && rf > 0.02) {
            const panX = Math.random() * 1.6 - 0.8;
            const atten = 0.35 + Math.random() * 0.65;
            const kind = Math.random() < 0.45 ? 'leaf' : (Math.random() < 0.55 ? 'water' : 'ground');
            this.playDropletPlink(panX, atten, kind, rf);
            this.nextPlinkTime = now + (0.03 + Math.random() * 0.16) / (0.4 + rf * 1.8);
        }
    }

    // 個別の大粒雨滴音（ピチャン・ポツッ）
    playDropletPlink(pan, atten, kind, rainLevel) {
        if (!this.isPlaying || !this.ctx) return;
        const now = this.ctx.currentTime;
        const panner = this.createPanner();
        panner.pan.value = Math.max(-0.9, Math.min(0.9, pan));
        const gain = this.ctx.createGain();
        const peak = 0.05 + Math.random() * 0.10;
        const dur = 0.04 + Math.random() * 0.07;
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(peak * atten, now + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        const osc = this.ctx.createOscillator();
        osc.type = kind === 'leaf' ? 'sine' : (kind === 'water' ? 'triangle' : 'triangle');
        const baseFreq = kind === 'leaf' ? 2600 + Math.random() * 1500 : (kind === 'water' ? 1900 + Math.random() * 900 : 1200 + Math.random() * 700);
        osc.frequency.setValueAtTime(baseFreq, now);
        osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.55, now + dur);
        osc.connect(gain);
        gain.connect(panner);
        panner.connect(this.rainPlinkGain || this.masterGain);
        osc.start(now);
        osc.stop(now + dur + 0.02);
    }

    // 魚の飛び出し・着水音（低中域中心の丸みのある「ザブッ」水音、金属的エッジなし）
    playFishSplash(worldPos, phase = 'exit', intensity = 1.0) {
        if (!this.isPlaying || !this.ctx || !this.noiseBuf) return;
        const { pan, atten: rawAtten } = this.computePanAndAtten(worldPos, 42.0);
        const atten = Math.max(0.28, Math.pow(rawAtten, 0.7));

        const now = this.ctx.currentTime;
        const panner = this.createPanner();
        panner.pan.value = pan;
        panner.connect(this.masterGain || this.streamGain);

        const isEntry = phase === 'entry';

        // 1) 「ザブッ」の本体（低中域の柔らかい水塊ノイズ、アタックを丸めて金属感を消す）
        const bodySrc = this.ctx.createBufferSource();
        bodySrc.buffer = this.noiseBuf;
        const bodyHP = this.ctx.createBiquadFilter();
        bodyHP.type = 'highpass';
        bodyHP.frequency.setValueAtTime(isEntry ? 120 : 220, now);
        const bodyLP = this.ctx.createBiquadFilter();
        bodyLP.type = 'lowpass';
        bodyLP.Q.value = 0.6;
        bodyLP.frequency.setValueAtTime(isEntry ? 1250 : 1650, now);
        bodyLP.frequency.exponentialRampToValueAtTime(isEntry ? 300 : 520, now + (isEntry ? 0.36 : 0.18));

        const bodyEnv = this.ctx.createGain();
        const peak = atten * intensity * (isEntry ? 0.38 : 0.20);
        bodyEnv.gain.setValueAtTime(0.0001, now);
        bodyEnv.gain.linearRampToValueAtTime(peak, now + (isEntry ? 0.055 : 0.036));
        bodyEnv.gain.exponentialRampToValueAtTime(0.0001, now + (isEntry ? 0.42 : 0.24));

        bodySrc.connect(bodyHP);
        bodyHP.connect(bodyLP);
        bodyLP.connect(bodyEnv);
        bodyEnv.connect(panner);
        bodySrc.start(now, Math.random() * 1.5, 0.48);

        // 2) 水を押しのける低域のふくよかな量感
        const lowSrc = this.ctx.createBufferSource();
        lowSrc.buffer = this.noiseBuf;
        const lowLP = this.ctx.createBiquadFilter();
        lowLP.type = 'lowpass';
        lowLP.frequency.setValueAtTime(isEntry ? 280 : 380, now);
        const lowEnv = this.ctx.createGain();
        lowEnv.gain.setValueAtTime(0.0001, now);
        lowEnv.gain.linearRampToValueAtTime(atten * intensity * (isEntry ? 0.28 : 0.14), now + 0.068);
        lowEnv.gain.exponentialRampToValueAtTime(0.0001, now + (isEntry ? 0.3 : 0.18));

        lowSrc.connect(lowLP);
        lowLP.connect(lowEnv);
        lowEnv.connect(panner);
        lowSrc.start(now, Math.random() * 1.5, 0.32);

        // 3) 着水後の柔らかい水しぶき粒（低Q・低めの帯域で丸い水音に）
        const dropCount = isEntry ? (5 + Math.floor(Math.random() * 3)) : 2;
        for (let i = 0; i < dropCount; i++) {
            const delay = isEntry ? (0.045 + i * 0.036 + Math.random() * 0.05) : (0.02 + Math.random() * 0.04);
            const t = now + delay;
            const dSrc = this.ctx.createBufferSource();
            dSrc.buffer = this.noiseBuf;

            const dBP = this.ctx.createBiquadFilter();
            dBP.type = 'bandpass';
            dBP.frequency.value = isEntry
                ? (460 + Math.random() * 680)
                : (680 + Math.random() * 620);
            dBP.Q.value = 1.4 + Math.random() * 0.8;

            const dGain = this.ctx.createGain();
            const dPeak = atten * intensity * (0.20 + Math.random() * 0.16) * (isEntry ? 1.0 : 0.6);
            const dDur = 0.045 + Math.random() * 0.045;
            dGain.gain.setValueAtTime(0.0001, t);
            dGain.gain.linearRampToValueAtTime(dPeak, t + 0.01);
            dGain.gain.exponentialRampToValueAtTime(0.0001, t + dDur);

            dSrc.connect(dBP);
            dBP.connect(dGain);
            dGain.connect(panner);
            dSrc.start(t, Math.random() * 1.5, dDur + 0.02);
        }
    }
}

export {
    YakushimaAudioEngine
};
