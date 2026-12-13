/* 音效：全部用 WebAudio 实时合成，不依赖任何音频文件 */
(function () {
  'use strict';
  const FPS = window.FPS;
  const U = FPS.U;
  const A = (FPS.Audio = {});

  let volume = 0.7;
  let ctx = null;
  let master = null;
  let noiseBuf = null;
  const listener = { x: 0, y: 0, z: 0, yaw: 0 };

  A.init = function () {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      ctx = new AC();
    } catch (e) {
      ctx = null;
      return;
    }
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 18;
    comp.ratio.value = 5;
    comp.attack.value = 0.003;
    comp.release.value = 0.15;
    master = ctx.createGain();
    master.gain.value = volume;
    master.connect(comp);
    comp.connect(ctx.destination);

    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  };

  /** 主音量（0~1），可在初始化前调用 */
  A.setVolume = function (v) {
    if (!Number.isFinite(v)) return;
    volume = U.clamp(v, 0, 1);
    if (master) master.gain.value = volume;
  };

  A.setListener = function (x, y, z, yaw) {
    listener.x = x;
    listener.y = y;
    listener.z = z;
    listener.yaw = yaw;
  };

  function noise(dest, t, dur, gain, type, f0, f1, q) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    const flt = ctx.createBiquadFilter();
    flt.type = type;
    flt.frequency.setValueAtTime(f0, t);
    if (f1) flt.frequency.exponentialRampToValueAtTime(f1, t + dur);
    flt.Q.value = q || 0.7;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(flt);
    flt.connect(g);
    g.connect(dest);
    src.start(t, Math.random() * 1.5);
    src.stop(t + dur + 0.03);
  }

  function tone(dest, t, dur, gain, type, f0, f1, attack) {
    const o = ctx.createOscillator();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(f0, t);
    if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + (attack || 0.002));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(dest);
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  /** 按参数生成差异化枪声：主噪声音色 + 高频爆点 + 低频冲击 + 尾音 */
  function gunshot(o) {
    return function (d, t, p) {
      noise(d, t, o.dur, o.gain, o.filter, o.f0 * p, o.f1 * p, o.q);
      noise(d, t, o.hiDur || 0.04, o.hiGain || 0.7, 'highpass', o.hi || 4000, null, 0.5);
      tone(d, t, o.toneDur, o.toneGain || 0.8, 'sine', o.toneF * p, o.toneF1 || 45);
      noise(d, t + 0.02, o.tail || 0.4, o.tailGain || 0.18, 'lowpass', o.tailF || 900, o.tailF1 || 300, 0.5);
    };
  }

  const SOUNDS = {
    ak47(d, t, p) {
      noise(d, t, 0.22, 0.9, 'bandpass', 1100 * p, 500 * p, 0.7);
      noise(d, t, 0.05, 0.8, 'highpass', 3500, null, 0.5);
      tone(d, t, 0.16, 0.9, 'sine', 150 * p, 45);
      noise(d, t + 0.02, 0.45, 0.18, 'lowpass', 900, 300, 0.5);
    },
    m4a1(d, t, p) {
      noise(d, t, 0.16, 0.75, 'bandpass', 1900 * p, 700 * p, 0.8);
      noise(d, t, 0.04, 0.7, 'highpass', 4500, null, 0.5);
      tone(d, t, 0.12, 0.7, 'sine', 190 * p, 60);
      noise(d, t + 0.02, 0.35, 0.14, 'lowpass', 1200, 400, 0.5);
    },
    awm(d, t, p) {
      noise(d, t, 0.55, 1.0, 'lowpass', 2400 * p, 200, 0.6);
      noise(d, t, 0.07, 0.9, 'highpass', 3000, null, 0.5);
      tone(d, t, 0.4, 1.0, 'sine', 110 * p, 28);
      noise(d, t + 0.03, 1.1, 0.3, 'lowpass', 700, 150, 0.5);
    },
    mp5(d, t, p) {
      noise(d, t, 0.1, 0.6, 'bandpass', 2400 * p, 900 * p, 0.8);
      noise(d, t, 0.03, 0.5, 'highpass', 5000, null, 0.5);
      tone(d, t, 0.09, 0.55, 'sine', 220 * p, 80);
      noise(d, t + 0.015, 0.22, 0.1, 'lowpass', 1400, 500, 0.5);
    },
    g18(d, t, p) {
      noise(d, t, 0.12, 0.7, 'bandpass', 2300 * p, 800 * p, 0.9);
      noise(d, t, 0.03, 0.6, 'highpass', 4800, null, 0.5);
      tone(d, t, 0.1, 0.7, 'sine', 240 * p, 90);
      noise(d, t + 0.015, 0.2, 0.1, 'lowpass', 1100, 400, 0.5);
    },
    m870(d, t, p) {
      noise(d, t, 0.34, 1.0, 'lowpass', 2000 * p, 140, 0.6);
      noise(d, t, 0.05, 0.9, 'highpass', 2600, null, 0.5);
      tone(d, t, 0.3, 1.0, 'sine', 95 * p, 30);
      noise(d, t + 0.03, 0.8, 0.28, 'lowpass', 600, 120, 0.5);
    },
    vector(d, t, p) {
      noise(d, t, 0.08, 0.55, 'bandpass', 2700 * p, 1000 * p, 0.9);
      noise(d, t, 0.025, 0.45, 'highpass', 5600, null, 0.5);
      tone(d, t, 0.07, 0.5, 'sine', 260 * p, 110);
      noise(d, t + 0.01, 0.18, 0.09, 'lowpass', 1500, 550, 0.5);
    },
    mk14(d, t, p) {
      noise(d, t, 0.2, 0.9, 'bandpass', 1700 * p, 600 * p, 0.8);
      noise(d, t, 0.05, 0.85, 'highpass', 3800, null, 0.5);
      tone(d, t, 0.16, 0.85, 'sine', 165 * p, 55);
      noise(d, t + 0.02, 0.5, 0.22, 'lowpass', 950, 220, 0.5);
    },
    m249(d, t, p) {
      noise(d, t, 0.18, 0.95, 'lowpass', 1500 * p, 320, 0.7);
      noise(d, t, 0.04, 0.8, 'highpass', 3200, null, 0.5);
      tone(d, t, 0.15, 0.9, 'sine', 125 * p, 42);
      noise(d, t + 0.02, 0.4, 0.2, 'lowpass', 800, 180, 0.5);
    },
    svd(d, t, p) {
      noise(d, t, 0.26, 1.0, 'lowpass', 2600 * p, 220, 0.6);
      noise(d, t, 0.06, 0.95, 'highpass', 3400, null, 0.5);
      tone(d, t, 0.22, 1.0, 'sine', 130 * p, 34);
      noise(d, t + 0.03, 0.9, 0.26, 'lowpass', 680, 140, 0.5);
    },
    scar: gunshot({ dur: 0.19, gain: 0.85, filter: 'bandpass', f0: 1450, f1: 560, q: 0.8, hiDur: 0.05, hi: 4000, toneDur: 0.14, toneF: 160, toneF1: 50, tail: 0.42, tailGain: 0.2, tailF: 1000, tailF1: 260 }),
    g3: gunshot({ dur: 0.23, gain: 0.95, filter: 'lowpass', f0: 1750, f1: 260, q: 0.6, hiDur: 0.055, hi: 3200, toneDur: 0.19, toneF: 135, toneF1: 38, tail: 0.58, tailGain: 0.24, tailF: 760, tailF1: 160 }),
    m24: gunshot({ dur: 0.42, gain: 1.0, filter: 'lowpass', f0: 2300, f1: 180, q: 0.6, hiDur: 0.07, hiGain: 0.85, hi: 3200, toneDur: 0.34, toneGain: 0.95, toneF: 115, toneF1: 28, tail: 0.95, tailGain: 0.28, tailF: 620, tailF1: 120 }),
    barrett: gunshot({ dur: 0.58, gain: 1.0, filter: 'lowpass', f0: 1800, f1: 90, q: 0.5, hiDur: 0.09, hiGain: 0.9, hi: 2800, toneDur: 0.5, toneGain: 1.0, toneF: 85, toneF1: 22, tail: 1.25, tailGain: 0.32, tailF: 480, tailF1: 90 }),
    ump45: gunshot({ dur: 0.12, gain: 0.68, filter: 'bandpass', f0: 1900, f1: 700, q: 0.9, hiDur: 0.035, hi: 4600, toneDur: 0.1, toneGain: 0.6, toneF: 205, toneF1: 75, tail: 0.26, tailGain: 0.12, tailF: 1300, tailF1: 450 }),
    p90: gunshot({ dur: 0.09, gain: 0.6, filter: 'bandpass', f0: 2900, f1: 1100, q: 0.95, hiDur: 0.03, hiGain: 0.5, hi: 5600, toneDur: 0.075, toneGain: 0.5, toneF: 280, toneF1: 120, tail: 0.2, tailGain: 0.09, tailF: 1600, tailF1: 600 }),
    deagle: gunshot({ dur: 0.24, gain: 1.0, filter: 'bandpass', f0: 2100, f1: 520, q: 0.9, hiDur: 0.055, hiGain: 0.9, hi: 4200, toneDur: 0.18, toneGain: 0.9, toneF: 185, toneF1: 55, tail: 0.5, tailGain: 0.2, tailF: 1000, tailF1: 240 }),
    usp: gunshot({ dur: 0.13, gain: 0.7, filter: 'bandpass', f0: 2200, f1: 780, q: 0.9, hiDur: 0.03, hiGain: 0.6, hi: 4800, toneDur: 0.1, toneGain: 0.65, toneF: 230, toneF1: 85, tail: 0.22, tailGain: 0.1, tailF: 1200, tailF1: 420 }),
    aa12: gunshot({ dur: 0.38, gain: 1.0, filter: 'lowpass', f0: 1700, f1: 110, q: 0.55, hiDur: 0.06, hiGain: 0.85, hi: 2500, toneDur: 0.32, toneGain: 1.0, toneF: 90, toneF1: 26, tail: 0.9, tailGain: 0.3, tailF: 520, tailF1: 100 }),
    spas12: gunshot({ dur: 0.36, gain: 1.0, filter: 'lowpass', f0: 2100, f1: 130, q: 0.6, hiDur: 0.055, hiGain: 0.9, hi: 2800, toneDur: 0.3, toneGain: 1.0, toneF: 100, toneF1: 28, tail: 0.85, tailGain: 0.28, tailF: 600, tailF1: 120 }),
    sks: gunshot({ dur: 0.22, gain: 0.9, filter: 'bandpass', f0: 1600, f1: 500, q: 0.8, hiDur: 0.05, hi: 3900, toneDur: 0.18, toneGain: 0.85, toneF: 170, toneF1: 52, tail: 0.55, tailGain: 0.22, tailF: 900, tailF1: 200 }),
    qbu: gunshot({ dur: 0.3, gain: 1.0, filter: 'lowpass', f0: 2400, f1: 180, q: 0.6, hiDur: 0.06, hiGain: 0.9, hi: 3400, toneDur: 0.26, toneGain: 0.95, toneF: 125, toneF1: 32, tail: 0.75, tailGain: 0.26, tailF: 700, tailF1: 140 }),
    rpk: gunshot({ dur: 0.2, gain: 0.9, filter: 'lowpass', f0: 1400, f1: 300, q: 0.7, hiDur: 0.045, hi: 3100, toneDur: 0.16, toneGain: 0.85, toneF: 130, toneF1: 40, tail: 0.46, tailGain: 0.2, tailF: 820, tailF1: 180 }),
    mg4: gunshot({ dur: 0.17, gain: 0.95, filter: 'lowpass', f0: 1250, f1: 260, q: 0.7, hiDur: 0.04, hi: 3000, toneDur: 0.14, toneGain: 0.9, toneF: 118, toneF1: 36, tail: 0.42, tailGain: 0.21, tailF: 750, tailF1: 170 }),
    m110: gunshot({ dur: 0.25, gain: 0.95, filter: 'bandpass', f0: 1500, f1: 420, q: 0.8, hiDur: 0.05, hi: 3700, toneDur: 0.21, toneGain: 0.9, toneF: 155, toneF1: 46, tail: 0.62, tailGain: 0.24, tailF: 850, tailF1: 190 }),
    psg1: gunshot({ dur: 0.28, gain: 1.0, filter: 'bandpass', f0: 1800, f1: 380, q: 0.85, hiDur: 0.055, hiGain: 0.9, hi: 3900, toneDur: 0.24, toneGain: 0.95, toneF: 145, toneF1: 40, tail: 0.7, tailGain: 0.25, tailF: 780, tailF1: 160 }),
    infect(d, t) {
      tone(d, t, 0.22, 0.6, 'sawtooth', 180, 70);
      noise(d, t, 0.16, 0.5, 'lowpass', 900, 180, 0.6);
      tone(d, t + 0.04, 0.16, 0.3, 'square', 320, 140);
    },
    magOut(d, t) {
      noise(d, t, 0.06, 0.35, 'bandpass', 2500, null, 2);
      tone(d, t, 0.05, 0.15, 'square', 180);
    },
    magIn(d, t) {
      noise(d, t, 0.07, 0.4, 'bandpass', 1800, null, 2);
      tone(d, t, 0.06, 0.2, 'square', 140);
      noise(d, t + 0.05, 0.03, 0.3, 'highpass', 3000, null, 1);
    },
    bolt(d, t) {
      noise(d, t, 0.05, 0.4, 'bandpass', 3000, null, 3);
      noise(d, t + 0.14, 0.06, 0.45, 'bandpass', 2200, null, 3);
      tone(d, t + 0.14, 0.05, 0.15, 'square', 260);
    },
    dry(d, t) {
      tone(d, t, 0.03, 0.2, 'square', 900);
      noise(d, t, 0.02, 0.2, 'highpass', 4000, null, 1);
    },
    hit(d, t) {
      tone(d, t, 0.05, 0.35, 'triangle', 1900, 1200);
      noise(d, t, 0.025, 0.25, 'highpass', 5000, null, 1);
    },
    headshot(d, t) {
      tone(d, t, 0.3, 0.4, 'sine', 2600);
      tone(d, t, 0.22, 0.25, 'sine', 3900);
      noise(d, t, 0.03, 0.3, 'highpass', 6000, null, 1);
    },
    kill(d, t) {
      tone(d, t, 0.09, 0.3, 'triangle', 880);
      tone(d, t + 0.09, 0.18, 0.32, 'triangle', 1320);
    },
    /* 连杀播报：逐档升调的双音/多音叠加上行短促噪声 */
    streak2(d, t) {
      tone(d, t, 0.09, 0.3, 'triangle', 660);
      tone(d, t + 0.09, 0.16, 0.32, 'triangle', 880);
    },
    streak3(d, t) {
      tone(d, t, 0.08, 0.28, 'triangle', 660);
      tone(d, t + 0.08, 0.08, 0.28, 'triangle', 880);
      tone(d, t + 0.16, 0.2, 0.32, 'triangle', 1175);
    },
    streak4(d, t) {
      tone(d, t, 0.07, 0.26, 'triangle', 660);
      tone(d, t + 0.07, 0.07, 0.26, 'triangle', 880);
      tone(d, t + 0.14, 0.07, 0.28, 'triangle', 1175);
      tone(d, t + 0.21, 0.24, 0.34, 'triangle', 1568);
      noise(d, t + 0.21, 0.06, 0.14, 'highpass', 5000, null, 1);
    },
    streak5(d, t) {
      tone(d, t, 0.065, 0.25, 'triangle', 660);
      tone(d, t + 0.065, 0.065, 0.25, 'triangle', 880);
      tone(d, t + 0.13, 0.065, 0.26, 'triangle', 1175);
      tone(d, t + 0.195, 0.065, 0.28, 'triangle', 1568);
      tone(d, t + 0.26, 0.28, 0.34, 'triangle', 2093);
      noise(d, t + 0.26, 0.07, 0.16, 'highpass', 5200, null, 1);
    },
    streak6(d, t) {
      tone(d, t, 0.06, 0.24, 'triangle', 660);
      tone(d, t + 0.06, 0.06, 0.24, 'triangle', 880);
      tone(d, t + 0.12, 0.06, 0.25, 'triangle', 1175);
      tone(d, t + 0.18, 0.06, 0.27, 'triangle', 1568);
      tone(d, t + 0.24, 0.32, 0.34, 'triangle', 2093);
      tone(d, t + 0.24, 0.3, 0.22, 'sawtooth', 110, 70);
      noise(d, t + 0.24, 0.08, 0.18, 'highpass', 5400, null, 1);
    },
    /* 投掷物：出手风声（掠过空气的带通噪声扫频） */
    nadeThrow(d, t) {
      noise(d, t, 0.16, 0.3, 'bandpass', 1800, 600, 1.2);
      tone(d, t, 0.05, 0.12, 'sine', 220, 120);
    },
    /* 爆炸：低频冲击 + 中频爆裂噪声 + 长尾嘶声 */
    explode(d, t) {
      tone(d, t, 0.42, 0.95, 'sine', 120, 32);
      tone(d, t, 0.18, 0.55, 'triangle', 260, 70);
      noise(d, t, 0.09, 0.85, 'highpass', 2400, null, 0.6);
      noise(d, t, 0.34, 0.6, 'lowpass', 1800, 400, 0.7);
      noise(d, t + 0.05, 0.7, 0.22, 'lowpass', 900, 180, 0.5);
    },
    /* 闪光弹：爆开的短促脆响 */
    flashPop(d, t) {
      noise(d, t, 0.06, 0.45, 'highpass', 3200, null, 0.8);
      tone(d, t, 0.05, 0.26, 'triangle', 900, 420);
    },
    /* 耳鸣：被闪后的高频持续鸣响 */
    flash(d, t) {
      tone(d, t, 2.4, 0.3, 'sine', 4000, 3900);
      tone(d, t + 0.02, 2.2, 0.16, 'sine', 5600, 5200);
      noise(d, t, 1.2, 0.09, 'highpass', 6000, null, 1);
    },
    /* 烟雾弹：低沉嘶声 */
    smoke(d, t) {
      noise(d, t, 1.2, 0.3, 'lowpass', 700, 260, 0.7);
      noise(d, t + 0.05, 0.9, 0.16, 'bandpass', 1200, 500, 0.8);
    },
    hurt(d, t) {
      tone(d, t, 0.18, 0.8, 'sine', 140, 50);
      noise(d, t, 0.12, 0.5, 'lowpass', 700, null, 0.6);
    },
    impact(d, t) {
      noise(d, t, 0.05, 0.3, 'bandpass', 3000, 1500, 1.5);
    },
    swing(d, t, p) {
      // 挥击破风声：带通噪声由高到低扫过
      noise(d, t, 0.22, 0.45, 'bandpass', 2400 * p, 500 * p, 1.0);
    },
    meleeHit(d, t, p) {
      // 近战命中：低频下坠的闷响 + 一小段噪声
      tone(d, t, 0.18, 0.9, 'sine', 130 * p, 42);
      tone(d, t, 0.1, 0.45, 'triangle', 260 * p, 70);
      noise(d, t, 0.08, 0.55, 'lowpass', 1100, 300, 0.7);
    },
    step(d, t) {
      noise(d, t, 0.07, 0.16, 'lowpass', 500, 200, 0.6);
      tone(d, t, 0.06, 0.1, 'sine', 90, 60);
    },
    jump(d, t) {
      noise(d, t, 0.08, 0.12, 'lowpass', 600, null, 0.6);
    },
    land(d, t) {
      noise(d, t, 0.12, 0.3, 'lowpass', 400, null, 0.6);
      tone(d, t, 0.1, 0.3, 'sine', 80, 40);
    },
    switch(d, t) {
      noise(d, t, 0.08, 0.25, 'bandpass', 1500, null, 1);
      tone(d, t, 0.04, 0.12, 'square', 300);
    },
    scope(d, t) {
      noise(d, t, 0.06, 0.12, 'bandpass', 2000, null, 2);
    },
    spawn(d, t) {
      tone(d, t, 0.25, 0.15, 'sine', 300, 600, 0.03);
    },
    death(d, t) {
      tone(d, t, 0.25, 0.3, 'sawtooth', 200, 60);
      noise(d, t, 0.2, 0.25, 'lowpass', 500, null, 0.6);
    },
    ui(d, t) {
      tone(d, t, 0.05, 0.2, 'sine', 660, 880);
    },
    buy(d, t) {
      tone(d, t, 0.08, 0.26, 'triangle', 720, 980);
      tone(d, t + 0.08, 0.16, 0.24, 'triangle', 980, 1320);
      noise(d, t, 0.04, 0.12, 'highpass', 4200, null, 1);
    },
    deny(d, t) {
      tone(d, t, 0.12, 0.24, 'square', 200, 140);
      tone(d, t + 0.1, 0.12, 0.2, 'square', 160, 110);
    },
    coin(d, t) {
      tone(d, t, 0.07, 0.22, 'sine', 1180, 1180);
      tone(d, t + 0.06, 0.14, 0.2, 'sine', 1560, 1560);
    },
    start(d, t) {
      tone(d, t, 0.12, 0.25, 'triangle', 440);
      tone(d, t + 0.12, 0.12, 0.25, 'triangle', 554);
      tone(d, t + 0.24, 0.3, 0.3, 'triangle', 659);
    },
    win(d, t) {
      [523, 659, 784, 1047].forEach((f, i) => tone(d, t + i * 0.14, 0.22, 0.28, 'triangle', f));
      [523, 659, 784].forEach((f) => tone(d, t + 0.6, 0.8, 0.16, 'sine', f, null, 0.02));
    },
    lose(d, t) {
      [392, 330, 262, 196].forEach((f, i) => tone(d, t + i * 0.18, 0.3, 0.28, 'triangle', f));
    },
  };

  /* 并发与枪声节流：混战中限制同时存活的音效调用，避免每帧创建大量音频节点 */
  const voiceTimes = new Map();
  const GUNSHOTS = new Set([
    'ak47', 'm4a1', 'awm', 'mp5', 'g18', 'm870', 'vector', 'mk14', 'm249', 'svd',
    'scar', 'g3', 'm24', 'barrett', 'ump45', 'p90', 'deagle', 'usp', 'aa12', 'spas12',
    'sks', 'qbu', 'rpk', 'mg4', 'm110', 'psg1',
  ]);
  const MAX_VOICES = 24;
  const GUNSHOT_GAP = 0.045;
  function allowVoice(name) {
    const now = ctx.currentTime;
    // 每次都清理全部音效的过期记录，避免冷门音效的历史计数长期占用并发额度
    let total = 0;
    voiceTimes.forEach((arr) => {
      while (arr.length && now - arr[0] > 1) arr.shift();
      total += arr.length;
    });
    let times = voiceTimes.get(name);
    if (!times) {
      times = [];
      voiceTimes.set(name, times);
    }
    if (GUNSHOTS.has(name) && times.length && now - times[times.length - 1] < GUNSHOT_GAP) return false;
    if (total >= MAX_VOICES) return false;
    times.push(now);
    return true;
  }

  /** 非空间音效（玩家自身） */
  A.play = function (name, vol, pitch) {
    if (!ctx || !SOUNDS[name] || !allowVoice(name)) return;
    const g = ctx.createGain();
    g.gain.value = vol == null ? 1 : vol;
    g.connect(master);
    SOUNDS[name](g, ctx.currentTime + 0.001, pitch || 1);
  };

  /** 空间音效：按距离衰减并做左右声像 */
  A.playAt = function (name, x, y, z, vol) {
    if (!ctx || !SOUNDS[name]) return;
    const dx = x - listener.x;
    const dz = z - listener.z;
    const dy = y - listener.y;
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (dist > 95 || !allowVoice(name)) return;
    const gain = (vol == null ? 1 : vol) / (1 + dist * 0.09);
    let pan = 0;
    if (dist > 0.5) {
      const rx = Math.cos(listener.yaw);
      const rz = -Math.sin(listener.yaw);
      pan = U.clamp(((dx * rx + dz * rz) / dist) * 0.8, -1, 1);
    }
    const g = ctx.createGain();
    g.gain.value = gain;
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      g.connect(p);
      p.connect(master);
    } else {
      g.connect(master);
    }
    SOUNDS[name](g, ctx.currentTime + 0.001, U.rand(0.94, 1.06));
  };
})();
