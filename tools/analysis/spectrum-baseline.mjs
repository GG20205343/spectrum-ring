export class SpectrumProcessor {
  constructor(n = 64) {
    this.n = n;
    this.value = new Float32Array(n);
    this.hold = new Float32Array(n);
    this.holdAt = new Float32Array(n);
    this.bandAvg = new Float32Array(n);
    this.prevBands = new Float32Array(n);

    this.smoothMax = 0.35;
    this.auto = 1;

    this.bass = 0;
    this.mid = 0;
    this.high = 0;
    this.energy = 0;

    this.seeded = false;
    this.flux = 0;
    this.bassFlux = 0;
    this.fluxMax = 0.01;
    this.bassMax = 0.01;
    this.levelMax = 0.08;
    this.shortE = 0;
    this.midE = 0;
    this.score = 0;
    this.peakScore = 0;

    this.drop = 0;
    this.dropPower = 0;
    this.dropFired = false;
    this.lastDropAt = -100;
    this.cooldown = 22;
    this.nextCooldown = 22;
    this.fireGate = 0.52;

    this.build = 0;
    this.shortHigh = 0;
    this.longHigh = 0;

    this.beat = 0;
    this.beatFired = false;
    this.lastBeatAt = -10;
    this.bassAvg = 0;
    this.beats = [];
    this.bpm = 100;
    this.prevKickLevel = 0;
    this.lastKickAt = -10;
    this.time = 0;
  }

  noteKick(level, dt) {
    if (this.time - this.lastKickAt < 0.2) {
      this.prevKickLevel = level;
      return;
    }
    if (level > this.prevKickLevel * 1.4 + 0.03 && level > 0.16) {
      const gap = this.time - this.lastKickAt;
      this.lastKickAt = this.time;
      if (gap > 0.28 && gap < 1.4) {
        this.beats.push(gap);
        if (this.beats.length > 8) this.beats.shift();
        if (this.beats.length >= 4) {
          const sorted = this.beats.slice().sort((a, b) => a - b);
          const median = sorted[sorted.length >> 1];
          const target = Math.min(190, Math.max(55, 60 / median));
          this.bpm += (target - this.bpm) * (1 - Math.exp(-dt / 1.5));
        }
      }
    }
    this.prevKickLevel = level;
  }

  setCooldown(seconds) {
    this.cooldown = Math.max(6, seconds);
    this.nextCooldown = this.cooldown;
  }

  reset() {
    this.value.fill(0);
    this.hold.fill(0);
    this.bandAvg.fill(0);
    this.prevBands.fill(0);
    this.seeded = false;
    this.flux = 0;
    this.bassFlux = 0;
    this.fluxMax = 0.01;
    this.bassMax = 0.01;
    this.levelMax = 0.08;
    this.shortE = 0;
    this.midE = 0;
    this.score = 0;
    this.peakScore = 0;
    this.bass = 0;
    this.mid = 0;
    this.high = 0;
    this.energy = 0;
    this.drop = 0;
    this.beat = 0;
    this.build = 0;
  }

  process(bands, dt, gain = 1) {
    const n = this.n;
    this.time += dt;

    let maxV = 0;
    let rawSum = 0;
    for (let i = 0; i < n; i++) {
      const b = bands[i];
      if (b > maxV) maxV = b;
      rawSum += b;
    }
    const rawEnergy = rawSum / n;

    if (!this.seeded && rawEnergy > 0.015) {
      for (let i = 0; i < n; i++) {
        this.bandAvg[i] = bands[i];
        this.prevBands[i] = bands[i];
      }
      this.shortE = rawEnergy;
      this.midE = rawEnergy;
      this.levelMax = rawEnergy;
      this.lastDropAt = this.time;
      this.seeded = true;
    }

    const maxTau = maxV > this.smoothMax ? 0.85 : 6.0;
    this.smoothMax += (maxV - this.smoothMax) * (1 - Math.exp(-dt / maxTau));
    this.auto = Math.min(2.3, Math.max(0.9, 0.92 / Math.max(0.2, this.smoothMax)));

    const avgK = 1 - Math.exp(-dt / 2.0);
    const attack = 1 - Math.exp(-dt / 0.03);
    const release = 1 - Math.exp(-dt / 0.11);

    let sum = 0;
    for (let i = 0; i < n; i++) {
      const raw = bands[i];
      const baseline = this.bandAvg[i];
      this.bandAvg[i] = baseline + (raw - baseline) * avgK;

      const whiten = Math.min(2.6, raw / (baseline + 0.06));
      const level = Math.min(1, raw * gain * this.auto);
      let target = (whiten / 2.2) * 0.7 + level * 0.3;
      target = target > 1 ? 1 : target < 0 ? 0 : target;

      const prev = this.value[i];
      const next = prev + (target - prev) * (target > prev ? attack : release);
      this.value[i] = next;
      sum += next;

      if (next >= this.hold[i]) {
        this.hold[i] = next;
        this.holdAt[i] = this.time;
      } else if (this.time - this.holdAt[i] > 0.3) {
        this.hold[i] = Math.max(next, this.hold[i] - dt * 1.6);
      }
    }
    this.energy = sum / n;

    let bass = 0;
    for (let i = 0; i < 8; i++) bass += this.value[i];
    bass /= 8;
    let mid = 0;
    for (let i = 8; i < 28; i++) mid += this.value[i];
    mid /= 20;
    let high = 0;
    for (let i = 28; i < n; i++) high += this.value[i];
    high /= n - 28;

    this.bass += (bass - this.bass) * (1 - Math.exp(-dt / 0.05));
    this.mid += (mid - this.mid) * (1 - Math.exp(-dt / 0.08));
    this.high += (high - this.high) * (1 - Math.exp(-dt / 0.08));

    this.bassAvg += (this.bass - this.bassAvg) * (1 - Math.exp(-dt / 0.45));

    this.beatFired = false;
    const gap = this.time - this.lastBeatAt;
    if (
      this.bass > this.bassAvg * 1.4 + 0.035 &&
      this.bass > 0.12 &&
      gap > 0.23
    ) {
      this.lastBeatAt = this.time;
      this.beat = 1;
      this.beatFired = true;
    }
    this.beat *= Math.exp(-dt * 5.2);
    if (this.beat < 0.001) this.beat = 0;

    let flux = 0;
    let bassFlux = 0;
    for (let i = 0; i < n; i++) {
      const d = bands[i] - this.prevBands[i];
      if (d > 0) {
        flux += d;
        if (i < 12) bassFlux += d;
      }
      this.prevBands[i] = bands[i];
    }
    flux /= n;
    bassFlux /= 12;

    const kFlux = 1 - Math.exp(-dt / 0.1);
    this.flux += (flux - this.flux) * kFlux;
    this.bassFlux += (bassFlux - this.bassFlux) * kFlux;

    const maxDecay = Math.exp(-dt / 5);
    this.fluxMax = Math.max(this.fluxMax * maxDecay, this.flux, 0.01);
    this.bassMax = Math.max(this.bassMax * maxDecay, this.bassFlux, 0.01);

    const punch =
      0.6 * Math.min(1, this.bassFlux / this.bassMax) +
      0.4 * Math.min(1, this.flux / this.fluxMax);

    this.shortE += (rawEnergy - this.shortE) * (1 - Math.exp(-dt / 0.6));
    this.midE += (rawEnergy - this.midE) * (1 - Math.exp(-dt / 3.0));
    const lift = Math.max(0, Math.min(1, (this.shortE / (this.midE + 0.02) - 1) * 2.0));

    this.levelMax = Math.max(this.levelMax * Math.exp(-dt / 20), rawEnergy, 0.08);
    const level = Math.min(1, rawEnergy / this.levelMax);

    this.score = 0.45 * punch + 0.2 * lift + 0.35 * level;

    this.dropFired = false;
    if (this.score >= this.peakScore) {
      this.peakScore = this.score;
    } else {
      if (this.peakScore > this.fireGate && this.time - this.lastDropAt > this.nextCooldown) {
        const power = 0.45 + 0.55 * Math.max(0, Math.min(1, (this.peakScore - 0.45) / 0.4));
        this.drop = power;
        this.dropPower = power;
        this.dropFired = true;
        this.lastDropAt = this.time;
        this.nextCooldown = this.cooldown * (0.82 + Math.random() * 0.42);
      }
      this.peakScore = this.score;
    }

    this.drop *= Math.exp(-dt * 2.0);
    if (this.drop < 0.001) this.drop = 0;

    this.shortHigh += (this.high - this.shortHigh) * (1 - Math.exp(-dt / 0.6));
    this.longHigh += (this.high - this.longHigh) * (1 - Math.exp(-dt / 3.0));
    const buildRaw = (this.shortHigh - this.longHigh * 1.05) / 0.18;
    this.build += (Math.max(0, Math.min(1, buildRaw)) - this.build) * (1 - Math.exp(-dt / 0.5));

    return this;
  }
}

export const TAU = Math.PI * 2;
