/** 柱高映射的可调参数（分析脚本可直接改这里做参数扫描） */
export const TUNE = {
  knee: 0.84,         // 软拐点：超过这个高度后收益递减，永远压不满
  contrast: 2.2,      // 相邻频段对比增强的指数，越大越"锯齿"
  contrastLo: 0.42,   // 单根柱相对邻居的最小增益
  contrastHi: 2.3,    // 最大增益
  punch: 0.55,        // 瞬态（白化比值）附加高度
  tiltLow: 1.0,       // 第 0 段（低频）的绝对电平权重
  tiltHigh: 1.0,      // 第 63 段（高频）的绝对电平权重（<1 是向下倾斜，压低高频）
  gamma: 1.0,         // 电平曲线，<1 会把中小电平整体抬起来
  auto: 0.72,         // 自动增益的目标峰值
};

export class SpectrumProcessor {
  constructor(n = 64) {
    this.n = n;
    this.value = new Float32Array(n);
    this.hold = new Float32Array(n);
    this.holdAt = new Float32Array(n);
    this.bandAvg = new Float32Array(n);
    this.prevBands = new Float32Array(n);
    this.absBuf = new Float32Array(n);
    this.blurBuf = new Float32Array(n);
    this.factorBuf = new Float32Array(n);
    this.ratioBuf = new Float32Array(n);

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
    this.peakAt = 0;
    this.startedAt = 0;

    this.drop = 0;
    this.dropPower = 0;
    this.dropFired = false;
    this.lastDropAt = -100;
    // 22 秒太长：一首歌只能等到几次，感觉像「从来不触发」
    this.cooldown = 11;
    this.nextCooldown = 11;
    this.fireGate = 0.52;

    this.build = 0;
    this.shortHigh = 0;
    this.longHigh = 0;

    this.beat = 0;
    this.beatFired = false;
    this.lastBeatAt = -10;
    this.bassAvg = 0;
    this.rawBass = 0;        // 未加软拐点的原始低频
    this.rawBassAvg = 0;
    this.beatRatio = 1;
    this.onset = 0;          // 冲击强度（低频通量 + 全频通量）
    this.onsetHot = false;   // 上一帧是否已经在阈值之上（用来抓「上升沿」）
    this.beatMode = 'flux';   // 'flux' 通量（默认） / 'energy' 能量
    this.beatSens = 1;        // 0 低 / 1 中 / 2 高
    this.energyHist = new Float32Array(48);
    this.bassSlow = 0;        // 低频慢包络（能量法用）
    this.energyHot = false;   // 能量法的上升沿标记
    this.energyIdx = 0;
    this.energyFill = 0;
    this.prevRawBass = 0;
    this.onsetHist = new Float32Array(48);
    this.onsetIdx = 0;
    this.onsetFill = 0;
    this.beatInterval = 0.5;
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

  /** 节拍判定：'flux' 通量（看瞬态） / 'energy' 能量（看低频块头） */
  setBeatMode(mode) {
    this.beatMode = mode === 'energy' ? 'energy' : 'flux';
    this.energyHot = false;
    this.bassSlow = 0;
    this.onsetHot = false;
    this.onsetFill = 0;
    this.onsetIdx = 0;
    this.energyFill = 0;
    this.energyIdx = 0;
    this.lastBeatAt = this.time - 1;
  }

  /** 节拍灵敏度：0 低 / 1 中 / 2 高 */
  setBeatSense(level) {
    this.beatSens = Math.max(0, Math.min(2, Math.round(Number(level) || 0)));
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
    this.peakAt = this.time;
    this.onset = 0;
    this.onsetHot = false;
    this.onsetFill = 0;
    this.onsetIdx = 0;
    this.energyFill = 0;
    this.energyIdx = 0;
    this.bassSlow = 0;
    this.energyHot = false;
    this.prevRawBass = 0;
    this.rawBass = 0;
    this.rawBassAvg = 0;
    this.bassAvg = 0;
  }

  /**
   * 暂停时调用：不推进时间轴，只把画面余量收掉。
   * 关键是不让 `time - lastDropAt` 在暂停期间继续变大 ——
   * 否则「兜底 18 秒」会在恢复播放的第一帧立刻兑现，听起来就是「一暂停一播放就高潮」。
   */
  pauseIdle(dt) {
    const k = Math.exp(-dt * 3.2);
    for (let i = 0; i < this.n; i++) {
      this.value[i] *= k;
      this.hold[i] *= k;
    }
    this.drop *= k;
    this.beat *= k;
    this.build *= k;
    this.energy *= k;
    this.bass *= k;
    this.mid *= k;
    this.high *= k;
    this.dropFired = false;
    this.beatFired = false;
    this.onsetHot = false;
  }

  /**
   * 恢复播放 / 换曲后重新挂计时。
   * restFor 是暂停了多久（秒）：短于 2 秒当没停过，长的当刚开播，
   * 冷却从头算，恢复后不会立刻炸一下。
   */
  rearm(restFor = 0) {
    this.peakScore = 0;
    this.peakAt = this.time;
    this.lastBeatAt = this.time - 1;
    this.rawBass = 0;
    this.rawBassAvg = 0;
    this.bassAvg = 0;
    this.onset = 0;
    this.onsetHot = false;
    this.onsetFill = 0;
    this.onsetIdx = 0;
    this.energyFill = 0;
    this.energyIdx = 0;
    this.prevRawBass = 0;
    this.startedAt = this.time;
    const keep = restFor > 2 ? 0.12 : 0.85;
    this.lastDropAt = this.time - this.cooldown * keep;
    this.nextCooldown = this.cooldown;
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
      // 起播时把上一次当成「半个冷却之前」，这样第一个高潮几秒内就能来
      this.lastDropAt = this.time - this.cooldown * 0.55;
      this.startedAt = this.time;
      this.peakScore = 0;
      this.peakAt = this.time;
      this.seeded = true;
    }

    const maxTau = maxV > this.smoothMax ? 0.85 : 6.0;
    this.smoothMax += (maxV - this.smoothMax) * (1 - Math.exp(-dt / maxTau));
    this.auto = Math.min(2.3, Math.max(0.9, TUNE.auto / Math.max(0.2, this.smoothMax)));

    const avgK = 1 - Math.exp(-dt / 2.0);
    const attack = 1 - Math.exp(-dt / 0.03);
    const release = 1 - Math.exp(-dt / 0.11);
    const knee = TUNE.knee;

    // 第一遍：绝对电平（带频谱倾斜，让高频不至于贴着地面）+ 相对自身基线的瞬态比值
    for (let i = 0; i < n; i++) {
      const raw = bands[i];
      const baseline = this.bandAvg[i];
      this.bandAvg[i] = baseline + (raw - baseline) * avgK;

      const t = i / (n - 1);
      const tilt = TUNE.tiltLow + (TUNE.tiltHigh - TUNE.tiltLow) * Math.pow(t, 1.15);
      let lvl = Math.min(1, raw * gain * this.auto * tilt);
      if (TUNE.gamma !== 1) lvl = Math.pow(lvl, TUNE.gamma);
      this.absBuf[i] = lvl;
      this.ratioBuf[i] = Math.min(3.4, raw / (baseline + 0.05));
    }

    // 第二遍：沿频率轴做三点平滑，得到"邻居的平均高度"
    // 环是首尾相接的，所以用环绕索引
    for (let i = 0; i < n; i++) {
      const a1 = this.absBuf[(i + n - 1) % n];
      const a0 = this.absBuf[i];
      const b1 = this.absBuf[(i + 1) % n];
      this.blurBuf[i] = (a1 + a0 * 2 + b1) * 0.25;
    }

    // 第三遍：以邻居均值为参照算对比增益。增益会归一化到均值 1，
    // 这样"加对比"只是把峰谷拉开，不会顺带把整圈压矮或顶满。
    let factorSum = 0;
    for (let i = 0; i < n; i++) {
      const abs = this.absBuf[i];
      const local = this.blurBuf[i];
      // 用同一个 eps 做比值，保证"等于邻居"时恒为 1，不受绝对高度影响
      const ratio = Math.min(TUNE.contrastHi, Math.max(TUNE.contrastLo, (abs + 0.02) / (local + 0.02)));
      const f = Math.min(2.8, Math.max(0.34, Math.pow(ratio, TUNE.contrast)));
      this.factorBuf[i] = f;
      factorSum += f;
    }
    const factorNorm = n / Math.max(0.2, factorSum);

    // 第四遍：合成高度
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const abs = this.absBuf[i];
      const factor = this.factorBuf[i] * factorNorm;

      const punch = Math.min(1, Math.max(0, (this.ratioBuf[i] - 1.04) * 0.95));
      let target = abs * factor * (0.88 + punch * TUNE.punch);

      // 软拐点：越接近顶端收益越小，永远不会整片压在天花板上
      if (target > knee) target = knee + (1 - knee) * (1 - Math.exp(-(target - knee) / (1 - knee)));
      if (target > 0.995) target = 0.995;
      if (target < 0) target = 0;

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
    /* —— 节拍（冲击）检测 ——
     * 原来只看「原始低频比自己的均值高多少」：低频一糊就整段越过阈值，
     * 军鼓和切分完全抓不到，四踩又容易连着报两次。现在换成：
     *   1) 强度 = 低频上升量 × 2.2 + 全频上升量 × 1.4（低频主、全频辅）
     *   2) 阈值 = 最近约 0.8 秒的均值 + 1.1 倍标准差，跟着响度自己走
     *   3) 只在「从阈值下穿到阈值上」的那一帧记一次，一次瞬态不会被拆成几拍
     *   4) 不应期按当前 BPM 折半算，鼓点和反拍贝斯不会各算一次
     */
    let iFlux = 0;
    let iBass = 0;
    for (let i = 0; i < n; i++) {
      const d = bands[i] - this.prevBands[i];
      if (d > 0) {
        iFlux += d;
        if (i < 12) iBass += d;
      }
      this.prevBands[i] = bands[i];
    }
    iFlux /= n;
    iBass /= 12;

    let rawBass = 0;
    for (let i = 0; i < 8; i++) rawBass += bands[i];
    rawBass /= 8;
    this.rawBass = rawBass;
    this.rawBassAvg += (rawBass - this.rawBassAvg) * (1 - Math.exp(-dt / 0.9));

    /* —— 两套节拍判定，面板里可切 ——
     * flux  ：看「瞬态」——低频通量为主、全频通量为辅，阈值跟着最近 0.8 秒的均值/标准差走。
     *         鼓点清晰、编曲密的歌好用，也是默认。
     * energy：看「块头」——低频能量超过最近 1 秒的基线 + 标准差、而且还在往上走才算一拍。
     *         低频糊、鼓点软的歌更稳，不会被高频碎响带跑。
     * 灵敏度（低/中/高）只改阈值和不应期，两套都能用。
     */
    const sens = Math.max(0, Math.min(2, this.beatSens | 0));
    const gap = this.time - this.lastBeatAt;
    const beatInterval = Math.max(0.32, Math.min(1.1, 60 / Math.max(55, Math.min(190, this.bpm))));
    const minGap = Math.max(0.15, beatInterval * [0.52, 0.48, 0.42][sens]);
    this.beatRatio = rawBass / (this.rawBassAvg + 0.02);

    let fired = false;
    if (this.beatMode === 'energy') {
      /* 能量法：不看「变化多快」，只看「低频现在比它自己的平均水平高多少」。
       * 慢包络 ≈ 1.2 秒，比值过阈值、并且还在往上走，才算一拍。
       * 对鼓点糊、瞬态弱的歌更宽容，也不会被镲片/人声的碎瞬态骗到。 */
      /* 基线做成「下跟快、上爬慢」的不对称包络：
       * 普通均值会把鼓点本身也算进基线，连续四踩时比值只有 1.1，永远过不了阈值。
       * 贴着谷底走，峰值/谷底才有稳定的落差可以判。 */
      if (this.bassSlow < 1e-4) this.bassSlow = rawBass;   // 起播第一帧直接对齐，别从 0 爬
      const tau = rawBass < this.bassSlow ? 0.3 : 1.6;
      this.bassSlow += (rawBass - this.bassSlow) * (1 - Math.exp(-dt / tau));
      const ratio = rawBass / (this.bassSlow + 0.02);
      this.beatRatio = ratio;
      const kRatio = [1.28, 1.14, 1.04][sens];
      const floor = [0.1, 0.08, 0.06][sens];
      /* 不应期用固定值，不跟 BPM 估计走：
       * 慢歌/软鼓的 BPM 容易估低，按 BPM 折半会把半拍整段吃掉（实测 120BPM 只出 4 拍）。 */
      const minGapE = [0.24, 0.2, 0.16][sens];
      // 用「比值穿阈值」的上升沿，而不是逐帧比较原始值：软鼓的峰上会抖，逐帧比会漏
      if (ratio > kRatio && !this.energyHot && rawBass > floor && gap > minGapE) {
        fired = true;
      }
      this.energyHot = ratio > kRatio;
      this.onset = rawBass;
    } else {
      const onset = iBass * 2.2 + iFlux * 1.4;
      this.onset = onset;
      this.onsetHist[this.onsetIdx] = onset;
      this.onsetIdx = (this.onsetIdx + 1) % this.onsetHist.length;
      if (this.onsetFill < this.onsetHist.length) this.onsetFill += 1;
      let oMean = 0;
      for (let k = 0; k < this.onsetFill; k++) oMean += this.onsetHist[k];
      oMean /= Math.max(1, this.onsetFill);
      let oVar = 0;
      for (let k = 0; k < this.onsetFill; k++) {
        const dv = this.onsetHist[k] - oMean;
        oVar += dv * dv;
      }
      const oStd = Math.sqrt(oVar / Math.max(1, this.onsetFill));
      const onThreshold = oMean * [1.45, 1.25, 1.05][sens]
        + oStd * [1.35, 1.1, 0.85][sens]
        + [0.012, 0.008, 0.005][sens];
      const rising = onset > onThreshold && !this.onsetHot;
      this.onsetHot = onset > onThreshold;
      if (rising && rawBass > [0.11, 0.09, 0.07][sens] && gap > minGap) fired = true;
    }
    this.prevRawBass = rawBass;

    if (fired) {
      this.lastBeatAt = this.time;
      this.beat = 1;
      this.beatFired = true;
      this.beatInterval = beatInterval;
    }
    this.beat *= Math.exp(-dt * 5.2);
    if (this.beat < 0.001) this.beat = 0;

    const flux = iFlux;
    const bassFlux = iBass;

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

    /* —— 被动（自动）高潮 ——
     * 老逻辑是「分数一离开峰值就炸」，只要有一帧抖动就触发，
     * 于是高潮经常落在小节中间、甚至一句人声里，听着像随机闪光。
     * 现在要求三件事同时成立：
     *   1) 这个峰本身够高（fireGate）
     *   2) 峰之后确实掉下来了（回落 > 0.05）或者在高位撑满 0.22 秒
     *   3) 离上一次高潮超过冷却，且开播/恢复播放已经过了 4 秒
     * rearm() 会把 lastDropAt 重新挂上，暂停久了再播不会立刻炸。
     */
    this.dropFired = false;
    const sinceDrop = this.time - this.lastDropAt;
    const warmed = this.time - this.startedAt > 4;
    if (this.score >= this.peakScore) {
      this.peakScore = this.score;
      this.peakAt = this.time;
    } else if (this.peakScore > this.fireGate && sinceDrop > this.nextCooldown && warmed) {
      const dropped = this.peakScore - this.score;
      const held = this.time - this.peakAt;
      if (dropped > 0.05 || held > 0.22) {
        const power = 0.45 + 0.55 * Math.max(0, Math.min(1, (this.peakScore - 0.45) / 0.4));
        this.drop = power;
        this.dropPower = power;
        this.dropFired = true;
        this.lastDropAt = this.time;
        this.nextCooldown = this.cooldown * (0.82 + Math.random() * 0.42);
        this.peakScore = this.score;
        this.peakAt = this.time;
      } else {
        this.peakScore += (this.score - this.peakScore) * (1 - Math.exp(-dt / 2.5));
      }
    } else {
      // 冷却没到就慢慢「忘掉」这个峰，而不是一帧清成当前值：
      // 原来那样一抖就归零，等冷却结束时峰值早就没了，所以显得几乎不触发
      this.peakScore += (this.score - this.peakScore) * (1 - Math.exp(-dt / 2.5));
    }

    // 兜底：峰值检测靠音乐结构，安静段落可能很久不触发。
    // 只要一直在放、且不是完全没声音，就保证最多 18 秒给一次高潮。
    if (!this.dropFired && sinceDrop > 18 && warmed && this.score > 0.42 && this.energy > 0.12) {
      const power = 0.52;
      this.drop = Math.max(this.drop, power);
      this.dropPower = power;
      this.dropFired = true;
      this.lastDropAt = this.time;
      this.nextCooldown = this.cooldown * (0.82 + Math.random() * 0.42);
      this.peakScore = this.score;
      this.peakAt = this.time;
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
