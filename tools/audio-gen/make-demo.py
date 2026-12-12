# -*- coding: utf-8 -*-
"""合成一段 128 BPM 的原创电子循环，用于 Spectrum Ring 的内置试听曲目。
全部波形由代码生成，没有采样、没有第三方素材，版权 100% 自有。
"""
import math
import os
import random
import struct
import wave

SR = 44100
BPM = 128
BEAT = 60.0 / BPM
BAR = BEAT * 4
BARS = 24
DUR = BARS * BAR            # 45.0 s
N = int(DUR * SR) + SR

random.seed(7)

buses = {k: [0.0] * N for k in ('drums', 'bass', 'music')}
pans = {k: [] for k in buses}   # (pan, bus) 记录，用于最后立体声展开


def mix(bus, t0, sig, gain=1.0, pan=0.0):
    i0 = int(t0 * SR)
    buf = buses[bus]
    for k, s in enumerate(sig):
        i = i0 + k
        if 0 <= i < N:
            buf[i] += s * gain
    if bus != 'drums':
        pans[bus].append((t0, len(sig), pan))


# ---------------- 乐器 ----------------

def kick(dur=0.34):
    n = int(dur * SR)
    out = []
    for i in range(n):
        t = i / SR
        f = 45.0 + 95.0 * math.exp(-t * 42)          # 130Hz -> 45Hz
        ph = 2 * math.pi * (45.0 * t + 95.0 * (1 - math.exp(-t * 42)) / 42)
        env = math.exp(-t * 11.0)
        click = random.uniform(-1, 1) * math.exp(-t * 420) * 0.5
        out.append((math.sin(ph) * env + click) * 0.95)
    return out


def snare(dur=0.22):
    n = int(dur * SR)
    out, prev = [], 0.0
    for i in range(n):
        t = i / SR
        nz = random.uniform(-1, 1)
        hp = nz - prev * 0.6          # 一阶高通
        prev = nz
        body = math.sin(2 * math.pi * 195 * t) * math.exp(-t * 26) * 0.55
        out.append((hp * math.exp(-t * 19) + body) * 0.85)
    return out


def hat(dur=0.055, bright=1.0):
    n = int(dur * SR)
    out, p1, p2 = [], 0.0, 0.0
    for i in range(n):
        t = i / SR
        nz = random.uniform(-1, 1)
        p1 = nz - p1 * 0.85
        p2 = p1 - p2 * 0.85           # 二阶高通，够“叮”
        out.append(p2 * math.exp(-t * 78) * 0.5 * bright)
    return out


def bass(freq, dur, cut=7):
    """锯齿低音：谐波数受限 = 廉价低通，再叠一层正弦保低频。"""
    n = int(dur * SR)
    out = []
    for i in range(n):
        t = i / SR
        s = 0.0
        for h in range(1, cut + 1):
            s += math.sin(2 * math.pi * freq * h * t) / h
        s = s * 0.55 + math.sin(2 * math.pi * freq * t) * 0.55
        env = min(1.0, t * 200) * math.exp(-t * 5.5)
        out.append(s * env * 0.75)
    return out


def pluck(freq, dur=0.16, cut=6):
    n = int(dur * SR)
    out = []
    for i in range(n):
        t = i / SR
        s = 0.0
        for h in range(1, cut + 1):
            s += math.sin(2 * math.pi * freq * h * t + h * 0.7) / (h ** 1.4)
        out.append(s * min(1.0, t * 400) * math.exp(-t * 13) * 0.5)
    return out


def riser(dur):
    """4 拍的上升音：正弦扫频 + 噪声，给高潮前的“吸气”感"""
    n = int(dur * SR)
    out, ph = [], 0.0
    for i in range(n):
        t = i / SR
        k = t / dur
        f = 180 * (1.0 + 7.5 * k * k)
        ph += 2 * math.pi * f / SR
        nz = random.uniform(-1, 1) * (0.35 + 0.5 * k)
        out.append((math.sin(ph) * 0.35 + nz * 0.5) * (k ** 1.8) * 0.55)
    return out


def pad(freqs, dur, detune=0.004):
    n = int(dur * SR)
    out = []
    for i in range(n):
        t = i / SR
        s = 0.0
        for f in freqs:
            for d in (-detune, 0.0, detune):
                s += math.sin(2 * math.pi * f * (1 + d) * t + d * 40)
        env = min(1.0, t / 0.35) * min(1.0, (dur - t) / 0.5)
        out.append(s * env / (len(freqs) * 3) * 0.9)
    return out


# ---------------- 和声 ----------------

def hz(midi):
    return 440.0 * 2 ** ((midi - 69) / 12.0)


# Am - F - C - G（i - VI - III - VII），根音 MIDI
PROG = [
    (45, [57, 60, 64]),   # Am: A2 / A3 C4 E4
    (41, [53, 57, 60]),   # F : F2 / F3 A3 C4
    (48, [48, 52, 55]),   # C : C3 / C3 E3 G3 -> 用 55,60,64 更亮
    (43, [55, 59, 62]),   # G : G2 / G3 B3 D4
]
PROG[2] = (48, [55, 60, 64])

# ---------------- 编排 ----------------

def bar_chord(bar):
    return PROG[bar % 4]


# pad：整首都有，drop 段轻一点
for bar in range(BARS):
    root, triad = bar_chord(bar)
    g = 0.30 if 8 <= bar < 16 or bar >= 22 else 0.42
    mix('music', bar * BAR, pad([hz(m) for m in triad] + [hz(triad[0] - 12)], BAR * 1.02), g, 0.0)

for bar in range(BARS):
    root, triad = bar_chord(bar)
    full = (8 <= bar < 16) or (bar >= 22)
    build = (4 <= bar < 8) or (18 <= bar < 22)
    intro = bar < 4
    brk = 16 <= bar < 18

    # ---- 鼓 ----
    if not brk:
        for b in range(4):
            t = bar * BAR + b * BEAT
            if intro and bar < 2 and b % 2 == 1:
                continue
            mix('drums', t, kick(), 0.95)
    if full or build:
        for b in range(8):
            mix('drums', bar * BAR + b * BEAT / 2,
                hat(0.05, 0.75 if b % 2 else 1.0), 0.62, 0.45 if b % 2 else -0.42)
    if full:
        for b in (1, 3):
            mix('drums', bar * BAR + b * BEAT, snare(), 0.52, 0.08)
        for b in range(16):
            mix('drums', bar * BAR + b * BEAT / 4, hat(0.032, 0.85), 0.34, 0.65)
        # 反拍开镲：高频那一排不能是空的
        for b in (1, 3, 5, 7):
            mix('drums', bar * BAR + b * BEAT / 2 + BEAT / 4, hat(0.10, 1.0), 0.30, -0.55)
    # 高潮前的上升音
    if (build and bar % 4 == 3):
        mix('music', bar * BAR, riser(BAR), 0.85, 0.0)
    # 军鼓滚奏：build 段最后两小节
    if build and bar % 4 >= 2:
        steps = 8 if bar % 4 == 2 else 16
        for s in range(steps):
            mix('drums', bar * BAR + s * BAR / steps, snare(0.12), 0.16 + 0.24 * s / steps, 0.0)

    # ---- 贝斯 ----
    if full:
        for b in range(8):
            f = hz(root + (12 if b % 4 == 3 else 0))
            mix('bass', bar * BAR + b * BEAT / 2, bass(f, BEAT * 0.46), 0.62, 0.0)
    elif build:
        for b in range(4):
            mix('bass', bar * BAR + b * BEAT, bass(hz(root), BEAT * 0.7), 0.4, 0.0)

    # ---- 琶音 ----
    arp_on = full or brk or (build and bar % 4 >= 1)
    if arp_on:
        seq = [triad[0] + 12, triad[1] + 12, triad[2] + 12, triad[1] + 12,
               triad[0] + 24, triad[2] + 12, triad[1] + 24, triad[2] + 24]
        steps = 16 if full else 8
        for s in range(steps):
            m = seq[s % len(seq)]
            g = 0.30 if full else 0.24
            pan = -0.45 if s % 2 else 0.45
            mix('music', bar * BAR + s * BAR / steps, pluck(hz(m)), g, pan)
            if full and s % 2 == 0:
                mix('music', bar * BAR + s * BAR / steps, pluck(hz(m + 12), 0.11, 4), 0.20, -pan)

# ---------------- 总线处理 ----------------

# sidechain：每一下 kick 把 bass / music 压下去
duck = [1.0] * N
for bar in range(BARS):
    brk = 16 <= bar < 18
    if brk:
        continue
    for b in range(4):
        if bar < 2 and b % 2 == 1:
            continue
        i0 = int((bar * BAR + b * BEAT) * SR)
        for k in range(int(0.30 * SR)):
            i = i0 + k
            if i < N:
                v = 1.0 - 0.72 * math.exp(-k / SR * 8.5)
                if v < duck[i]:
                    duck[i] = v

L = [0.0] * N
R = [0.0] * N
d, bs, mu = buses['drums'], buses['bass'], buses['music']
for i in range(N):
    dv = duck[i]
    L[i] = d[i] + bs[i] * dv + mu[i] * (0.35 + 0.65 * dv)
    R[i] = L[i]

# 简易空间感：右声道延迟 11ms 并混回去（Haas）
dl = int(0.011 * SR)
for i in range(dl, N):
    R[i] = R[i] * 0.86 + L[i - dl] * 0.28
    L[i] = L[i] * 0.94 + R[i - dl] * 0.05

# 尾巴淡出 + 整体软限幅
fade = int(1.2 * SR)
for i in range(N - fade, N):
    k = (N - i) / fade
    L[i] *= k
    R[i] *= k
for i in range(int(0.03 * SR)):
    k = i / (0.03 * SR)
    L[i] *= k
    R[i] *= k

# 一阶差分 = 高频提升，给踩镲和齿音一点“空气”，不然频谱右半边是黑的
for i in range(N - 1, 0, -1):
    dL = L[i] - L[i - 1]
    dR = R[i] - R[i - 1]
    L[i] += dL * 0.09
    R[i] += dR * 0.09

# 按 RMS 定响度（按峰值归一会被底鼓那一下拖低 10 dB），再用 tanh 压瞬态
rms = math.sqrt(sum(x * x for x in L) / max(1, N)) or 1.0
g = 0.17 / rms
tmp = [(math.tanh(L[i] * g), math.tanh(R[i] * g)) for i in range(N)]
peak = max(max(abs(a) for a, _ in tmp), max(abs(b) for _, b in tmp)) or 1.0
k = 0.89 / peak
flat = [(a * k, b * k) for a, b in tmp]
flat = [(int(max(-1.0, min(1.0, a)) * 32767), int(max(-1.0, min(1.0, b)) * 32767)) for a, b in flat]

out = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'spectrum-ring-demo.wav')
with wave.open(out, 'wb') as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes(b''.join(struct.pack('<hh', a, b) for a, b in flat))
print('wrote', out, round(os.path.getsize(out) / 1024 / 1024, 2), 'MB', round(DUR, 1), 's')
