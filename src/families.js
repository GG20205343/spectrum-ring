const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

export class FamilySplitter {
  constructor(n = 64) {
    this.n = n;
    this.slow = new Float32Array(n);
    this.kick = new Float32Array(n);
    this.harm = new Float32Array(n);
    this.perc = new Float32Array(n);

    this.rawK = new Float32Array(n);
    this.rawP = new Float32Array(n);
    this.rawH = new Float32Array(n);

    this.wKick = new Float32Array(n);
    this.wPerc = new Float32Array(n);

    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      this.wKick[i] = Math.exp(-Math.pow(t / 0.17, 2));
      this.wPerc[i] = t < 0.4 ? 0 : Math.min(1, Math.pow((t - 0.4) / 0.28, 1.1));
    }

    this.kickPeak = 0.05;
    this.percPeak = 0.05;
    this.harmPeak = 0.2;

    this.kickLevel = 0;
    this.harmLevel = 0;
    this.percLevel = 0;
    this.kickPeak = 0;
    this.seeded = false;
  }

  reset() {
    this.slow.fill(0);
    this.kick.fill(0);
    this.harm.fill(0);
    this.perc.fill(0);
    this.kickPeak = 0.05;
    this.percPeak = 0.05;
    this.harmPeak = 0.2;
    this.kickLevel = 0;
    this.harmLevel = 0;
    this.percLevel = 0;
    this.kickPeak = 0;
    this.seeded = false;
  }

  process(bands, dt) {
    const n = this.n;

    if (!this.seeded) {
      for (let i = 0; i < n; i++) {
        this.slow[i] = bands[i];
        this.kick[i] = 0;
        this.perc[i] = 0;
        this.harm[i] = bands[i] * 0.6;
      }
      this.seeded = true;
      return this;
    }

    const kSlow = 1 - Math.exp(-dt / 0.45);

    let peakK = 0;
    let peakP = 0;
    let peakH = 0;

    for (let i = 0; i < n; i++) {
      const b = bands[i];
      this.slow[i] += (b - this.slow[i]) * kSlow;

      const over = b - this.slow[i];
      const transient = over > 0 ? over : 0;

      const kRaw = transient * this.wKick[i];
      const pRaw = transient * this.wPerc[i];
      const hRaw = (this.slow[i] * 0.78 + b * 0.22) * (0.4 + 0.6 * (1 - this.wPerc[i]));

      this.rawK[i] = kRaw;
      this.rawP[i] = pRaw;
      this.rawH[i] = hRaw;

      if (kRaw > peakK) peakK = kRaw;
      if (pRaw > peakP) peakP = pRaw;
      if (hRaw > peakH) peakH = hRaw;
    }

    this.kickPeak = Math.max(this.kickPeak * Math.exp(-dt / 3.0), peakK, 0.012);
    this.percPeak = Math.max(this.percPeak * Math.exp(-dt / 3.0), peakP, 0.012);
    this.harmPeak = Math.max(this.harmPeak * Math.exp(-dt / 6.0), peakH, 0.08);

    const gainK = 0.95 / this.kickPeak;
    const gainP = 0.95 / this.percPeak;
    const gainH = 0.9 / this.harmPeak;

    const kKA = 1 - Math.exp(-dt / 0.012);
    const kKR = 1 - Math.exp(-dt / 0.1);
    const kHA = 1 - Math.exp(-dt / 0.2);
    const kHR = 1 - Math.exp(-dt / 0.55);
    const kPA = 1 - Math.exp(-dt / 0.006);
    const kPR = 1 - Math.exp(-dt / 0.1);

    let kSum = 0;
    let hSum = 0;
    let pSum = 0;
    let kMax = 0;

    for (let i = 0; i < n; i++) {
      const kv = clamp01(this.rawK[i] * gainK);
      const kPrev = this.kick[i];
      this.kick[i] = kPrev + (kv - kPrev) * (kv > kPrev ? kKA : kKR);
      if (this.kick[i] > kMax) kMax = this.kick[i];

      const pv = clamp01(this.rawP[i] * gainP);
      const pPrev = this.perc[i];
      this.perc[i] = pPrev + (pv - pPrev) * (pv > pPrev ? kPA : kPR);

      const hv = clamp01(this.rawH[i] * gainH);
      const hPrev = this.harm[i];
      this.harm[i] = hPrev + (hv - hPrev) * (hv > hPrev ? kHA : kHR);

      kSum += this.kick[i];
      hSum += this.harm[i];
      pSum += this.perc[i];
    }

    this.kickLevel += (kSum / n - this.kickLevel) * (1 - Math.exp(-dt / 0.12));
    this.kickPeak = kMax;
    this.harmLevel += (hSum / n - this.harmLevel) * (1 - Math.exp(-dt / 0.35));
    this.percLevel += (pSum / n - this.percLevel) * (1 - Math.exp(-dt / 0.1));

    return this;
  }
}
