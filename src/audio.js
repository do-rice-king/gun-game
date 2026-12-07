/* 音效：全部用 WebAudio 实时合成，不依赖任何音频文件 */
(function () {
  'use strict';
  const FPS = window.FPS;
  const U = FPS.U;
  const A = (FPS.Audio = {});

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
    master.gain.value = 0.7;
    master.connect(comp);
    comp.connect(ctx.destination);

    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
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
    hurt(d, t) {
      tone(d, t, 0.18, 0.8, 'sine', 140, 50);
      noise(d, t, 0.12, 0.5, 'lowpass', 700, null, 0.6);
    },
    impact(d, t) {
      noise(d, t, 0.05, 0.3, 'bandpass', 3000, 1500, 1.5);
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

  /** 非空间音效（玩家自身） */
  A.play = function (name, vol, pitch) {
    if (!ctx || !SOUNDS[name]) return;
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
    if (dist > 95) return;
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
