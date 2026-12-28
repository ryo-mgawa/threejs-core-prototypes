// 音。Freesound の CC0 の録音（出典は README）と、計算で作る低音・鈴・風を重ねる。
//
// 引っぱっている間（張りと滑りの速さで、毎コマ音量と高さを変える）：
//   きしみ  コルクを引く録音の輪。滑るほど大きく、張るほど高く明るい
//   危ない  風船をこする録音の輪。張りが半分を越えると混ざり、ちぎれる寸前に一番高くなる
//   段      軸の段を 1 つ越えるごとの「ぬっ」。進むほど高くなり、抜けるのが近いと耳で分かる
// 抜ける「スポッ」（全部を同じ瞬間に予約する）：
//   間      玉がふちを越えたら、きしみを切って一瞬だけ静かにする。空気の「ス」だけが入る
//   芯・打撃  コルクが抜ける録音と、出だしの鋭さ。音程がすばやく上へ滑るのが「ポッ」の正体。
//           間を空けずに続けて抜くと 1 段ずつ高くなる。上がったことが分かるように、ほかの理由では高さを変えない
//   低音    おなかに来る重さ。太い栓ほど厚い。高さは変えないので、上がっても軽くならない
//   鈴などの飾りは重ねない。重ねると「ポッ」に聞こえにくくなる
// ちぎれた時は、布が裂ける録音を低くした「ビリッ」。抜けた音と聞き間違えないように、「ポッ」と鳴る素材は使わない

import { config } from "./config";
import { between, clamp } from "./math";
import click from "./sounds/click.wav";
import creak from "./sounds/creak.wav";
import grains from "./sounds/grains.wav";
import pop from "./sounds/pop.wav";
import rip from "./sounds/rip.wav";
import shred from "./sounds/shred.wav";
import squeal from "./sounds/squeal.wav";

const SOURCES = { click, creak, grains, pop, rip, shred, squeal };
export type Clips = Record<keyof typeof SOURCES, AudioBuffer>;

/** 芯の録音を、続けていない時の高さ（出だしの平均 560 Hz）で鳴らす速さ */
const CORE_RATE = 0.68;
/** 芯の音程が上へ滑る幅（真ん中から上下に何倍か）と、滑り切るまでの時間 */
const CORE_GLIDE = 1.19;
const CORE_GLIDE_SECONDS = 0.028;
/** 栓の種類（太い・普通・細い）ごとの、つまんだ音の高さと、抜けた時の低音の大きさ */
const KINDS = [
  { grip: 1.1, low: 0.36 },
  { grip: 1.35, low: 0.24 },
  { grip: 1.65, low: 0.14 },
];
/** grains.wav には、短い粒が同じ間隔で並んでいる */
const GRAINS = 6;
const GRAIN_SECONDS = 0.04;
/** 鈴の一番低い音（C5）と、重ねる倍音：高さ・大きさ・余韻の秒数 */
const BELL_HERTZ = 523.25;
const BELL = [
  [1, 1, 0.24],
  [2.76, 0.3, 0.09],
  [5.4, 0.12, 0.04],
];
/** 結果で数え上げる時の、明るい 5 音の音階（半音の数） */
const SCALE = [0, 2, 4, 7, 9];
/** 描いた絵が画面に出るまでの時間。音をこの分だけ遅らせて、絵にそろえる */
const DISPLAY_SECONDS = 0.02;

/** 素材を読む。音を出す許可が要らないので、START の前に済ませられる */
export async function loadClips(): Promise<Clips> {
  const reader = new OfflineAudioContext(1, 1, 44100);
  const clips = Object.entries(SOURCES).map(async ([name, url]) => {
    const bytes = Uint8Array.from(atob(url.slice(url.indexOf(",") + 1)), (c) => c.charCodeAt(0));
    return [name, await reader.decodeAudioData(bytes.buffer)] as const;
  });
  return Object.fromEntries(await Promise.all(clips)) as Clips;
}

/** 音を出す許可は、押された時にしか下りない。START のクリックの中で呼ぶ */
export function openAudio(): AudioContext {
  // iPhone の消音スイッチが入っていても鳴らす
  const session = (navigator as { audioSession?: { type: string } }).audioSession;
  if (session !== undefined) session.type = "playback";
  return new AudioContext({ latencyHint: "interactive" });
}

export class Sfx {
  private readonly main: GainNode;
  private readonly hand: GainNode;
  private readonly chime: GainNode;
  private readonly noise: AudioBuffer;
  private readonly strained: {
    creak: AudioBufferSourceNode;
    creakGain: GainNode;
    tone: BiquadFilterNode;
    squeal: AudioBufferSourceNode;
    squealGain: GainNode;
  };
  private readonly grainBag: number[] = [];
  /** 画面の時計（秒）に足すと、その時に耳へ届いている音の時刻になる */
  private lead = Number.NaN;
  private frameAt = 0;

  constructor(
    private readonly context: BaseAudioContext,
    private readonly clips: Clips,
  ) {
    // 重なって大きくなった時だけ、角を丸めて割れないようにする。曲線は、入る音の 4 倍までを受ける
    const limiter = context.createGain();
    limiter.gain.value = 1 / 4;
    const shaper = context.createWaveShaper();
    shaper.curve = Float32Array.from({ length: 4097 }, (_, i) => {
      const x = (i / 2048 - 1) * 4;
      const over = Math.max(Math.abs(x) - 0.6, 0);
      return Math.sign(x) * (Math.min(Math.abs(x), 0.6) + 0.35 * Math.tanh(over / 0.35));
    });
    limiter.connect(shaper).connect(context.destination);

    this.noise = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const hiss = this.noise.getChannelData(0);
    for (let i = 0; i < hiss.length; i++) hiss[i] = between(-1, 1);

    // 「ッ」で止まる乾いた感じを残すため、響きはごく短く小さく
    const room = context.createConvolver();
    const tail = context.createBuffer(2, context.sampleRate * 0.45, context.sampleRate);
    for (const channel of [0, 1]) {
      const data = tail.getChannelData(channel);
      for (let i = 0; i < data.length; i++) {
        data[i] = between(-1, 1) * Math.exp((-6.9 * i) / data.length);
      }
    }
    room.buffer = tail;
    const wet = context.createGain();
    wet.gain.value = 0.1;
    room.connect(wet).connect(limiter);

    const bus = (echo: boolean) => {
      const gain = context.createGain();
      gain.connect(limiter);
      if (echo) gain.connect(room);
      return gain;
    };
    // 抜ける音が主役。引っぱる音はその 10 dB 以上下、合図は 6 dB 以上下にする
    this.main = bus(true);
    this.hand = bus(false);
    this.chime = bus(true);

    const loop = (buffer: AudioBuffer) => {
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const gain = context.createGain();
      gain.gain.value = 0;
      source.start();
      return { source, gain };
    };
    const rub = loop(clips.creak);
    const danger = loop(clips.squeal);
    const tone = context.createBiquadFilter();
    tone.type = "lowpass";
    rub.source.connect(tone).connect(rub.gain).connect(this.hand);
    danger.source.connect(danger.gain).connect(this.hand);
    this.strained = {
      creak: rub.source,
      creakGain: rub.gain,
      tone,
      squeal: danger.source,
      squealGain: danger.gain,
    };
  }

  /** 画面が隠れて、コマが止まる。引いている途中の音が鳴り続けないようにする。次の sync でまた鳴り出す */
  pause() {
    if (this.context instanceof AudioContext) void this.context.suspend();
  }

  /** 毎コマ呼ぶ。frameAt は、そのコマの時刻（performance.now と同じ時計のミリ秒） */
  sync(frameAt: number) {
    this.frameAt = frameAt / 1000;
    if (!(this.context instanceof AudioContext)) return;
    if (this.context.state !== "running") {
      // pause の後も、電話や画面ロックで止められた後も、また鳴らす
      void this.context.resume();
      return;
    }
    const { contextTime = 0, performanceTime = 0 } = this.context.getOutputTimestamp();
    const heard =
      performanceTime > 0
        ? contextTime - performanceTime / 1000
        : this.context.currentTime - performance.now() / 1000 - this.context.baseLatency;
    // 測るたびに数 ms ぶれるので、ならす
    const same = Math.abs(heard - this.lead) < 0.03;
    this.lead = same ? this.lead + (heard - this.lead) * 0.1 : heard;
  }

  /** 今のコマから delay 秒後に描かれる絵と、同じ瞬間に聞こえる時刻 */
  private when(delay: number): number {
    const at = this.lead + this.frameAt + delay + DISPLAY_SECONDS;
    return Number.isNaN(at)
      ? this.context.currentTime + delay
      : Math.max(at, this.context.currentTime);
  }

  private get now(): number {
    return this.context.currentTime;
  }

  private play(
    clip: AudioBuffer,
    to: AudioNode,
    {
      at,
      rate,
      gain,
      from = 0,
      length = clip.duration,
    }: {
      at: number;
      rate: number;
      gain: number;
      from?: number;
      length?: number;
    },
  ): AudioBufferSourceNode {
    const source = this.context.createBufferSource();
    source.buffer = clip;
    source.playbackRate.value = rate;
    const level = this.context.createGain();
    // 途中で切る時は、プチッと言わないように最後を細くする
    const end = at + length / rate;
    level.gain.setValueAtTime(gain, at);
    level.gain.setValueAtTime(gain, Math.max(end - 0.012, at));
    level.gain.linearRampToValueAtTime(0, end);
    source.connect(level).connect(to);
    source.start(at, from);
    source.stop(end);
    return source;
  }

  /** 芯。up は続けていない時の高さに対する倍率 */
  private core(at: number, up: number, gain: number) {
    const rate = CORE_RATE * up;
    // 速く鳴らすほど、出だしに詰まる分が減って小さく聞こえるのを補う
    const source = this.play(this.clips.pop, this.main, { at, rate, gain: gain * up ** 0.35 });
    source.playbackRate.setValueAtTime(rate / CORE_GLIDE, at);
    source.playbackRate.setTargetAtTime(rate * CORE_GLIDE, at, CORE_GLIDE_SECONDS);
  }

  /** 芯の頭だけを使った、小さな「ぷ」 */
  private blip(at: number, up: number, gain: number) {
    this.play(this.clips.pop, this.hand, { at, rate: up, gain, length: 0.05 });
  }

  /** ゴムがずれる短い粒。同じ粒が続かないように、全部を 1 回ずつ使う */
  private grain(at: number, rate: number, gain: number) {
    if (this.grainBag.length === 0) this.grainBag.push(...Array(GRAINS).keys());
    const [index] = this.grainBag.splice(Math.floor(Math.random() * this.grainBag.length), 1);
    this.play(this.clips.grains, this.hand, {
      at,
      rate,
      gain,
      from: index * GRAIN_SECONDS,
      length: GRAIN_SECONDS - 0.002,
    });
  }

  private low(at: number, gain: number) {
    const voice = this.context.createOscillator();
    voice.frequency.setValueAtTime(240, at);
    voice.frequency.setTargetAtTime(150, at, 0.036);
    const level = this.context.createGain();
    level.gain.setValueAtTime(gain, at);
    level.gain.setTargetAtTime(0, at, 0.045);
    voice.connect(level).connect(this.main);
    voice.start(at);
    voice.stop(at + 0.35);
  }

  private bell(at: number, note: number, gain: number) {
    for (const [ratio, size, seconds] of BELL) {
      const voice = this.context.createOscillator();
      voice.frequency.value = BELL_HERTZ * 2 ** (note / 12) * ratio;
      const level = this.context.createGain();
      level.gain.setValueAtTime(0, at);
      level.gain.linearRampToValueAtTime(gain * size, at + 0.003);
      level.gain.setTargetAtTime(0, at + 0.003, seconds);
      voice.connect(level).connect(this.chime);
      voice.start(at);
      voice.stop(at + seconds * 7);
    }
  }

  /** 風。from Hz から to Hz へ動く「ス」「シュッ」。最後にいちばん強くなり、すぐ止まる */
  private wind(at: number, seconds: number, from: number, to: number, gain: number) {
    const source = this.context.createBufferSource();
    source.buffer = this.noise;
    const band = this.context.createBiquadFilter();
    band.type = "bandpass";
    band.Q.value = 1.1;
    band.frequency.setValueAtTime(from, at);
    band.frequency.exponentialRampToValueAtTime(to, at + seconds);
    const level = this.context.createGain();
    level.gain.setValueAtTime(0, at);
    level.gain.linearRampToValueAtTime(gain, at + seconds * 0.75);
    level.gain.linearRampToValueAtTime(0, at + seconds);
    source.connect(band).connect(level).connect(this.main);
    source.start(at, between(0, 0.6));
    source.stop(at + seconds);
  }

  /** つまんだ */
  grab(kind: number) {
    this.grain(this.now, 1.25, 0.14);
    this.blip(this.now, KINDS[kind].grip, 0.1);
  }

  /** 引っぱっている間、毎コマ呼ぶ。止める時は 0 を渡す */
  strain(tension: number, slip: number) {
    const { creak, creakGain, tone, squeal, squealGain } = this.strained;
    const sliding = clamp(slip / 4, 0, 1);
    const held = tension >= 0.02;
    const rub = held ? (0.25 + 0.75 * sliding) * (0.25 + 0.95 * tension) * 0.9 : 0;
    const danger = clamp((tension - 0.5) / 0.42, 0, 1) ** 1.5 * (0.45 + 0.55 * sliding) * 0.26;
    // 離した時と抜けた時は、すぐ静かにする
    const speed = held ? 0.018 : 0.005;
    creakGain.gain.setTargetAtTime(rub, this.now, speed);
    squealGain.gain.setTargetAtTime(danger, this.now, speed);
    if (!held) return;
    creak.playbackRate.setTargetAtTime(0.62 + 0.62 * tension, this.now, 0.02);
    tone.frequency.setTargetAtTime(700 + 3600 * tension ** 1.5, this.now, 0.02);
    squeal.playbackRate.setTargetAtTime(0.62 + 0.6 * tension, this.now, 0.02);
  }

  /** 段を 1 つ越えた。progress は抜けるまでの進み（0 から 1） */
  ridge(progress: number, tension: number) {
    this.grain(this.now, 0.85 + 0.4 * progress, 0.17 * (0.7 + 0.5 * tension));
    this.blip(this.now, 1.9 + 1.4 * progress, 0.095 * (0.6 + 0.6 * tension));
  }

  /** スポッ。今から delay 秒後に抜ける。power は抜けた時の張り、chain は間を空けずに続けた数（1 から） */
  pop(kind: number, power: number, chain: number, delay: number) {
    this.strain(0, 0);
    const at = this.when(delay);
    const notes = config.CHAIN_NOTES;
    const rise = notes[Math.min(chain, notes.length) - 1];
    const up = 2 ** (rise / 12);
    // 高くするほど小さく聞こえるので、その分だけ大きくする
    const loud = (0.85 + 0.25 * power) * (1 + 0.018 * rise);
    this.wind(Math.max(at - 0.05, this.now), 0.05, 2600, 4200, 0.045);
    this.core(at, up, loud);
    this.play(this.clips.click, this.main, {
      at,
      rate: 0.9 * up ** 0.5,
      gain: 0.23 * (0.75 + 0.5 * power),
      length: 0.04,
    });
    this.low(at, KINDS[kind].low * (0.7 + 0.6 * power));
  }

  /** 途中で放して、吸い戻された */
  letGo(tension: number) {
    this.grain(this.now + 0.05, 0.7, 0.07 + 0.13 * tension);
    this.blip(this.now + 0.05, 0.8, 0.08 + 0.1 * tension);
  }

  /** 抜いた栓を放した */
  toss() {
    this.wind(this.now, 0.16, 700, 2600, 0.12);
  }

  /** ちぎれた */
  tear() {
    this.strain(0, 0);
    const at = this.when(0);
    this.play(this.clips.rip, this.main, { at, rate: 0.75, gain: 2, length: 0.12 });
    this.play(this.clips.shred, this.main, { at: at + 0.045, rate: 0.65, gain: 4.4, length: 0.1 });
  }

  /** 新しい栓が、index 番目の穴から顔を出した */
  grow(index: number) {
    this.blip(this.now, 1.2 + index * 0.06, 0.11);
  }

  ready() {
    this.core(this.now + 0.02, 1, 0.45);
    this.bell(this.now + 0.04, 12, 0.08);
  }

  go() {
    this.bell(this.now, 19, 0.09);
    this.bell(this.now + 0.07, 24, 0.1);
  }

  /** 残り 3 秒から */
  tick() {
    this.bell(this.now, 7, 0.09);
  }

  timeUp() {
    [24, 19, 16, 12].forEach((note, i) => {
      this.bell(this.now + i * 0.085, note, 0.1);
    });
  }

  /** 結果で、抜いた栓が 1 本並んだ */
  tally(index: number) {
    const step = Math.min(index - 1, 14);
    this.core(this.now, 2 ** (Math.min(step, 12) / 12), 0.4);
    this.bell(
      this.now,
      12 + SCALE[step % SCALE.length] + 12 * Math.floor(step / SCALE.length),
      0.05,
    );
  }

  verdict(count: number, isBest: boolean) {
    const at = this.now + 0.05;
    const notes = count === 0 ? [4, 0] : isBest ? [12, 16, 19, 24, 28, 31] : [12, 16, 19];
    notes.forEach((note, i) => {
      this.bell(at + i * (count === 0 ? 0.16 : 0.075), note, 0.1);
    });
    if (count > 0 && isBest) this.core(at + notes.length * 0.075, 1.5, 0.7);
  }
}
