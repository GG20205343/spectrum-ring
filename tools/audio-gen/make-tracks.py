# -*- coding: utf-8 -*-
"""生成 Spectrum Ring 的内置试听曲目：慢速、鼓点间隔长的循环。

全部波形由代码合成，没有采样、没有第三方素材，版权 100% 自有。
用法：python make-tracks.py   ->  在同目录生成 wav，再由 ffmpeg 压成 ogg。
"""
import math
import os
import random
import struct
import sys
import wave

SR = 44100
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'wav')
os.makedirs(OUT, exist_ok=True)


def hz(m):
    return 440.0 * 2 ** ((m - 69) / 12.0)


# ---------------- 乐器 ----------------

def kick(dur=0.42, f0=118, f1=42, decay=7.0, click=0.45):
    n = int(dur * SR)
    out = []
    for i in range(n):
        t = i / SR
        ph = 2 * math.pi * (f1 * t + (f0 - f1) * (1 - math.exp(-t * 34)) / 34)
        env = math.exp(-t * decay)
        c = random.uniform(-1, 1) * math.exp(-t * 380) * click
        out.append((math.sin(ph) * env + c) * 0.95)
    return out


def snare(dur=0.26, tone=190, decay=16.0, body=0.5):
    n = int(dur * SR)
    out, prev = [], 0.0
    for i in range(n):
        t = i / SR
        nz = random.uniform(-1, 1)
        hp = nz - prev * 0.62
        prev = nz
        s = math.sin(2 * math.pi * tone * t) * math.exp(-t * 28) * body
        out.append((hp * math.exp(-t * decay) + s) * 0.85)
    return out


def rim(dur=0.09, tone=780):
    n = int(dur * SR)
    out = []
    for i in range(n):
        t = i / SR
        nz = random.uniform(-1, 1) * math.exp(-t * 95)
        s = math.sin(2 * math.pi * tone * t) * math.exp(-t * 55)
        out.append((nz * 0.5 + s * 0.7) * 0.7)
    return out


def hat(dur=0.07, decay=62.0):
    n = int(dur * SR)
    out, p1, p2 = [], 0.0, 0.0
    for i in range(n):
        t = i / SR
        nz = random.uniform(-1, 1)
        p1 = nz - p1 * 0.86
        p2 = p1 - p2 * 0.86
        out.append(p2 * math.exp(-t * decay) * 0.5)
    return out


def sub(freq, dur, glide=None):
    n = int(dur * SR)
    out = []
    for i in range(n):
        t = i / SR
        f = freq * (glide if glide else 1.0) if (glide and t > dur * 0.6) else freq
        env = min(1.0, t / 0.06) * min(1.0, (dur - t) / 0.18)
        out.append(math.sin(2 * math.pi * f * t) * env * 0.9)
    return out


def bass(freq, dur, cut=6):
    n = int(dur * SR)
    out = []
    for i in range(n):
        t = i / SR
        s = 0.0
        for h in range(1, cut + 1):
            s += math.sin(2 * math.pi * freq * h * t) / h
        env = min(1.0, t * 120) * math.exp(-t * 2.4) * min(1.0, (dur - t) / 0.12)
        out.append((s * 0.5 + math.sin(2 * math.pi * freq * t) * 0.6) * env * 0.7)
    return out


def pluck(freq, dur=0.5, cut=6, decay=5.0):
    n = int(dur * SR)
    out = []
    for i in range(n):
        t = i / SR
        s = 0.0
        for h in range(1, cut + 1):
            s += math.sin(2 * math.pi * freq * h * t + h * 0.9) / (h ** 1.5)
        out.append(s * min(1.0, t * 150) * math.exp(-t * decay) * 0.5)
    return out


def pad(freqs, dur, detune=0.0035, attack=0.9, release=1.2):
    n = int(dur * SR)
    out = []
    for i in range(n):
        t = i / SR
        s = 0.0
        for f in freqs:
            for d in (-detune, 0.0, detune):
                s += math.sin(2 * math.pi * f * (1 + d) * t + d * 30)
        env = min(1.0, t / attack) * min(1.0, (dur - t) / release)
        out.append(s * env / (len(freqs) * 3) * 0.85)
    return out


def riser(dur):
    """上场前的吸气：正弦扫频 + 噪声，4 拍从暗到亮"""
    n = int(dur * SR)
    out, ph = [], 0.0
    for i in range(n):
        t = i / SR
        k = t / dur
        f = 180 * (1.0 + 8.0 * k * k)
        ph += 2 * math.pi * f / SR
        nz = random.uniform(-1, 1) * (0.3 + 0.55 * k)
        out.append((math.sin(ph) * 0.34 + nz * 0.5) * (k ** 1.7) * 0.6)
    return out


def noisefloor(dur, gain=0.012):
    """一层极轻的底噪：纯数字静音听起来太“假”"""
    n = int(dur * SR)
    out, p = [], 0.0
    for i in range(n):
        nz = random.uniform(-1, 1)
        p = p * 0.92 + nz * 0.08
        out.append(p * gain)
    return out


# ---------------- 渲染 ----------------

class Track:
    def __init__(self, cfg):
        self.cfg = cfg
        self.bpm = cfg['bpm']
        self.beat = 60.0 / cfg['bpm']
        self.bar = self.beat * 4
        self.bars = cfg['bars']
        self.dur = self.bars * self.bar
        self.N = int(self.dur * SR) + SR
        self.drums = [0.0] * self.N
        self.low = [0.0] * self.N
        self.music = [0.0] * self.N

    def add(self, bus, t0, sig, gain=1.0):
        buf = getattr(self, bus)
        i0 = int(t0 * SR)
        for k, s in enumerate(sig):
            i = i0 + k
            if 0 <= i < self.N:
                buf[i] += s * gain

    def step_t(self, bar, step, steps=16):
        return bar * self.bar + step * self.bar / steps

    def section(self, bar):
        b = self.cfg['bars']
        if bar < 4:
            return 'intro'
        if bar < b - 4:
            if self.cfg.get('brk') and bar in self.cfg['brk']:
                return 'break'
            return 'main'
        return 'outro'


def render(cfg):
    tr = Track(cfg)
    prog = cfg['prog']
    random.seed(cfg.get('seed', 11))

    # 底噪 + 长音铺底
    tr.add('music', 0, noisefloor(tr.dur, 0.010))
    for bar in range(tr.bars):
        root, triad = prog[bar % len(prog)]
        sec = tr.section(bar)
        g = 0.85 if sec == 'main' else 0.95
        tr.add('music', bar * tr.bar, pad([hz(m) for m in triad], tr.bar * 1.05), g * cfg.get('pad', 0.5))

    for bar in range(tr.bars):
        root, triad = prog[bar % len(prog)]
        sec = tr.section(bar)
        full = sec == 'main'
        intro = sec == 'intro'
        brk = sec == 'break'

        # 底鼓：间隔由 cfg['kick'] 的步位决定（16 分音符网格）
        if not brk:
            pattern = cfg['kick'] if not intro else cfg['kick'][:1]
            for s in pattern:
                tr.add('drums', tr.step_t(bar, s), kick(decay=cfg.get('kdecay', 7.0)), 0.95)

        # 军鼓 / 边击
        if full:
            for s in cfg.get('snare', []):
                tr.add('drums', tr.step_t(bar, s), snare(), 0.48)
            for s in cfg.get('rim', []):
                tr.add('drums', tr.step_t(bar, s), rim(), 0.30)

        # 踩镲
        if full or intro:
            for s in cfg.get('hat', []):
                tr.add('drums', tr.step_t(bar, s), hat(), 0.26 if intro else 0.34)
        if full and cfg.get('hat16'):
            for s in range(16):
                if s % 2 == 1:
                    tr.add('drums', tr.step_t(bar, s), hat(0.04, 90), 0.12)

        # 低音
        if full or brk:
            for s, oct_ in cfg.get('bass_pat', [(0, 0)]):
                tr.add('low', tr.step_t(bar, s), bass(hz(root + 12 * oct_), tr.beat * cfg.get('bass_len', 2.2)), 0.55)
        elif intro:
            tr.add('low', bar * tr.bar, sub(hz(root), tr.bar * 0.95), 0.5)

        # 乐句末的上升音
        if cfg.get('riser') and bar % 8 == 7 and not intro:
            tr.add('music', bar * tr.bar, riser(tr.bar), 0.8)

        # 琶音 / 旋律
        if full or brk or (intro and bar >= 2):
            seq = cfg.get('arp', [0, 1, 2, 1])
            steps = cfg.get('arp_steps', 8)
            for i in range(steps):
                m = triad[seq[i % len(seq)] % len(triad)] + (12 if cfg.get('arp_oct') else 0)
                g = cfg.get('arp_gain', 0.26)
                tr.add('music', tr.step_t(bar, i * 16 // steps), pluck(hz(m), 0.6, 5, cfg.get('arp_decay', 4.2)), g)

    # 母带：sidechain -> 立体声 -> 轻微空间感 -> 软限幅
    duck = [1.0] * tr.N
    for bar in range(tr.bars):
        if tr.section(bar) == 'break':
            continue
        for s in cfg['kick']:
            i0 = int(tr.step_t(bar, s) * SR)
            for k in range(int(0.42 * SR)):
                i = i0 + k
                if i < tr.N:
                    v = 1.0 - 0.60 * math.exp(-k / SR * 6.0)
                    if v < duck[i]:
                        duck[i] = v

    L = [0.0] * tr.N
    for i in range(tr.N):
        dv = duck[i]
        L[i] = tr.drums[i] + tr.low[i] * dv + tr.music[i] * (0.45 + 0.55 * dv)

    dl = int(0.013 * SR)
    R = [0.0] * tr.N
    for i in range(tr.N):
        R[i] = L[i] * 0.92 + (L[i - dl] * 0.22 if i >= dl else 0.0)

    fade = int(1.6 * SR)
    for i in range(tr.N - fade, tr.N):
        k = (tr.N - i) / fade
        L[i] *= k
        R[i] *= k

    rms = math.sqrt(sum(x * x for x in L) / max(1, tr.N)) or 1.0
    g = 0.17 / rms
    tmp = [(math.tanh(L[i] * g), math.tanh(R[i] * g)) for i in range(tr.N)]
    peak = max(max(abs(a) for a, _ in tmp), max(abs(b) for _, b in tmp)) or 1.0
    k = 0.89 / peak

    path = os.path.join(OUT, cfg['file'])
    with wave.open(path, 'wb') as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(b''.join(
            struct.pack('<hh', int(max(-1.0, min(1.0, a * k)) * 32767),
                        int(max(-1.0, min(1.0, b * k)) * 32767)) for a, b in tmp))
    print('%-22s %5.1fs  %s' % (cfg['file'], tr.dur, path))


# Am - F - Dm - E（暗）
DARK = [(45, [57, 60, 64]), (41, [53, 57, 60]), (38, [50, 53, 57]), (40, [52, 56, 59])]
# Cmaj7 - Am7 - Fmaj7 - G
WARM = [(48, [55, 59, 64]), (45, [55, 60, 64]), (41, [57, 60, 65]), (43, [55, 59, 62])]
# Dm - Bb - F - C（舒缓）
SOFT = [(38, [53, 57, 62]), (34, [53, 58, 62]), (41, [57, 60, 65]), (36, [55, 60, 64])]

TRACKS = [
    # 84 BPM：底鼓落在 1 和 3.5 拍，间隔 1.8s / 1.1s
    dict(file='halftime-84.wav', bpm=84, bars=18, prog=DARK, seed=3, pad=0.62, kdecay=6.0,
         kick=[0, 10], snare=[8], hat=[2, 6, 12, 14], hat16=False,
         bass_pat=[(0, 0)], bass_len=3.4, arp=[0, 1, 2, 1], arp_steps=8, arp_gain=0.22,
         arp_decay=3.2, brk=[12, 13]),
    # 96 BPM：底鼓 1、2.5、3.5 拍，最长的空档 0.94s，中段留一拍半
    dict(file='downtempo-96.wav', bpm=96, bars=22, prog=WARM, seed=9, pad=0.55, kdecay=7.5,
         kick=[0, 6, 10], snare=[8], rim=[4, 14], hat=[0, 2, 4, 6, 8, 10, 12, 14], hat16=True,
         bass_pat=[(0, 0), (6, 0)], bass_len=1.6, arp=[0, 2, 1, 2], arp_steps=8, arp_gain=0.24,
         arp_decay=4.5, brk=[12, 13]),
    # 70 BPM：一小节一下底鼓，间隔 3.4 秒，主打长音和琶音
    dict(file='ambient-70.wav', bpm=70, bars=14, prog=SOFT, seed=17, pad=0.75, kdecay=4.2,
         kick=[0], snare=[], hat=[8], hat16=False,
         bass_pat=[(0, 0)], bass_len=3.8, arp=[0, 1, 2, 3], arp_steps=8, arp_gain=0.20,
         arp_decay=1.9, brk=[10, 11]),
    # 下面三首是「像 Pulse 那样有劲」的：四踩底鼓 + 反拍开镲 + 16 分琶音 + 乐句末 riser
    # 132 BPM：最标准的推进感，底鼓每拍一下
    dict(file='drive-132.wav', bpm=132, bars=20, prog=DARK, seed=31, pad=0.42, kdecay=9.0,
         kick=[0, 4, 8, 12], snare=[4, 12], rim=[], hat=list(range(16)), hat16=False,
         bass_pat=[(0, 0), (4, 0), (8, 0), (10, 0), (12, 0)], bass_len=1.0,
         arp=[0, 1, 2, 1], arp_steps=16, arp_gain=0.24, arp_decay=6.5, riser=True, brk=[12, 13]),
    # 126 BPM：亮一点的和声，琶音走高八度，副歌感更强
    dict(file='neon-126.wav', bpm=126, bars=20, prog=WARM, seed=37, pad=0.40, kdecay=8.0,
         kick=[0, 4, 8, 12], snare=[4, 12], rim=[7, 15], hat=list(range(16)), hat16=False,
         bass_pat=[(0, 0), (3, 0), (6, 0), (8, 0), (11, 0), (14, 0)], bass_len=0.9,
         arp=[0, 2, 1, 2], arp_steps=16, arp_gain=0.23, arp_decay=6.0, arp_oct=True,
         riser=True, brk=[12, 13]),
    # 140 BPM：最凶的一首，低鼓更短更硬，16 分低音推着走
    dict(file='surge-140.wav', bpm=140, bars=24, prog=DARK, seed=43, pad=0.34, kdecay=11.0,
         kick=[0, 4, 8, 12], snare=[4, 12], rim=[2, 6, 10, 14], hat=list(range(16)), hat16=True,
         bass_pat=[(0, 0), (2, 0), (4, 0), (6, 0), (8, 0), (10, 0), (12, 0), (14, 0)], bass_len=0.55,
         arp=[0, 2, 1, 2], arp_steps=16, arp_gain=0.20, arp_decay=7.0, arp_oct=True,
         riser=True, brk=[16, 17]),
]

if __name__ == '__main__':
    only = sys.argv[1] if len(sys.argv) > 1 else None
    for cfg in TRACKS:
        if only and only not in cfg['file']:
            continue
        render(cfg)
