// 音。Freesound の CC0 の録音（出典は README）と、計算で作る低音・グラスの音・風を重ねる。
//
// ガラスが 1 枚割れるごとに、重ねる音を当たり方から決める：
//   ヒビ    鋭い録音 6 種。連打の粒をはっきりさせる。端に当たるほど高く、枚数が進むほど少しずつ高くなる
//   破片    厚みのある録音 5 種。これが無いと、速い連打がガラスではなくドリルやラチェットに聞こえる
//   当たり  弾が板を打つ短く低い音。真ん中ほど大きく低い（板全体が鳴る）。端ではほとんど鳴らない
//   音階    グラスを叩いた音を、割れるたびに上の音へ進める。大きくすると鉄琴に聞こえるので、隠し味にとどめる
//   強化ガラスは、腹に響く低音と、粒が崩れ落ちる音を足す
//
// 割れる時刻は撃った瞬間に全部決まるので、画面のコマではなく、音の時計に先に予約する。

import { config } from "./config";
import type { Hit } from "./flight";
import { between, clamp } from "./math";
import chips from "./sounds/chips.wav";
import cracks from "./sounds/cracks.wav";
import creak from "./sounds/creak.wav";
import crumble from "./sounds/crumble.wav";
import knock from "./sounds/knock.wav";
import shatters from "./sounds/shatters.wav";
import snap from "./sounds/snap.wav";
import stretch from "./sounds/stretch.wav";

const SOURCES = { chips, cracks, creak, crumble, knock, shatters, snap, stretch };
export type Clips = Record<keyof typeof SOURCES, AudioBuffer>;

/** 同じ長さの録音を並べたファイルの、数と 1 つの長さ */
const CRACKS = { count: 6, seconds: 0.5 };
const SHATTERS = { count: 5, seconds: 0.9 };
const CHIPS = { count: 4, seconds: 0.12 };
/** 連打の間に「破片」を鳴らす長さ。次の 1 枚まで間が空く時は、録音の終わりまで鳴らす */
const SHATTER_SHORT = 0.4;
/** グラスを叩いた音の倍音：高さ・大きさ・余韻の秒数 */
const GLASS = [
  [1, 0.23, 0.3],
  [2.505, 0.11, 0.16],
  [4.72, 0.03, 0.07],
];
const GLASS_HERTZ = 949;
/** 明るい 5 音の音階（半音の数） */
const SCALE = [0, 2, 4, 7, 9];
/** 描いた絵が画面に出るまでの時間。音をこの分だけ遅らせて、絵にそろえる */
const DISPLAY_SECONDS = 0.02;
/** 破片が床に落ちる音は、これより短い間隔では鳴らさない */
const CHIP_GAP = 0.045;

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

/** 半音 count 個分の、速さの倍率 */
function semitones(count: number): number {
  return 2 ** (count / 12);
}

/** 音階を step 段のぼった高さ */
function scale(step: number): number {
  return SCALE[step % SCALE.length] + 12 * Math.floor(step / SCALE.length);
}

export class Sfx {
  private readonly glass: GainNode;
  private readonly bell: GainNode;
  private readonly hand: GainNode;
  private readonly noise: AudioBuffer;
  private readonly bags = new Map<object, number[]>();
  private drawing: AudioBufferSourceNode[] = [];
  private lastChip = 0;
  /** 画面の時計（秒）に足すと、その時に耳へ届いている音の時刻になる */
  private lead = Number.NaN;
  private frameAt = 0;

  constructor(
    private readonly context: BaseAudioContext,
    private readonly clips: Clips,
  ) {
    // 何枚も重なって大きくなった時だけ、角を丸めて割れないようにする。曲線は、入る音の 4 倍までを受ける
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

    // 広い夜の中に散る、長めの響き。高い音ほど先に消える
    const room = context.createConvolver();
    const tail = context.createBuffer(2, context.sampleRate * 1.9, context.sampleRate);
    for (const channel of [0, 1]) {
      const data = tail.getChannelData(channel);
      let smooth = 0;
      for (let i = 0; i < data.length; i++) {
        const t = i / data.length;
        smooth += (between(-1, 1) - smooth) * (0.7 - 0.55 * t);
        data[i] = smooth * Math.exp(-6.9 * t);
      }
    }
    room.buffer = tail;
    const wet = context.createGain();
    wet.gain.value = 0.16;
    room.connect(wet).connect(limiter);

    // 割れる音を主役にする。合図と結果の音は、それより 6 dB 以上小さくする
    const bus = (echo: boolean) => {
      const gain = context.createGain();
      gain.connect(limiter);
      if (echo) gain.connect(room);
      return gain;
    };
    this.glass = bus(true);
    this.bell = bus(true);
    this.hand = bus(false);
  }

  /** 画面が隠れて、コマが止まる。次の sync でまた鳴り出す */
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
      gain,
      rate = 1,
      from = 0,
      length = clip.duration,
    }: { at: number; gain: number; rate?: number; from?: number; length?: number },
  ): AudioBufferSourceNode {
    const source = this.context.createBufferSource();
    source.buffer = clip;
    source.playbackRate.value = rate;
    const level = this.context.createGain();
    // 途中で切る時は、プチッと言わないように最後を細くする
    const end = at + length / rate;
    level.gain.setValueAtTime(gain, at);
    level.gain.setValueAtTime(gain, Math.max(end - 0.03, at));
    level.gain.linearRampToValueAtTime(0, end);
    source.connect(level).connect(to);
    source.start(at, from);
    source.stop(end);
    return source;
  }

  /** 並べた録音から 1 つ選ぶ。同じ物が続かないように、全部を 1 回ずつ使ってから混ぜ直す */
  private pick(bank: { count: number; seconds: number }): number {
    let bag = this.bags.get(bank);
    if (bag === undefined || bag.length === 0) {
      bag = [...Array(bank.count).keys()];
      this.bags.set(bank, bag);
    }
    const [slot] = bag.splice(Math.floor(Math.random() * bag.length), 1);
    return slot * bank.seconds;
  }

  /** グラスを叩いた音。note は基準からの半音の数。long は余韻の倍率 */
  private ting(at: number, note: number, gain: number, long = 1) {
    for (const [ratio, size, seconds] of GLASS) {
      const voice = this.context.createOscillator();
      voice.frequency.value = GLASS_HERTZ * semitones(note) * ratio;
      const level = this.context.createGain();
      level.gain.setValueAtTime(0, at);
      level.gain.linearRampToValueAtTime(gain * size, at + 0.002);
      level.gain.setTargetAtTime(0, at + 0.002, seconds * long);
      voice.connect(level).connect(this.bell);
      voice.start(at);
      voice.stop(at + seconds * long * 6);
    }
  }

  /** 腹に響く低音。from Hz から to Hz へ落ちる */
  private boom(at: number, from: number, to: number, seconds: number, gain: number) {
    const voice = this.context.createOscillator();
    voice.frequency.setValueAtTime(from, at);
    voice.frequency.setTargetAtTime(to, at, 0.03);
    const level = this.context.createGain();
    level.gain.setValueAtTime(0, at);
    level.gain.linearRampToValueAtTime(gain, at + 0.004);
    level.gain.setTargetAtTime(0, at + 0.004, seconds);
    voice.connect(level).connect(this.glass);
    voice.start(at);
    voice.stop(at + seconds * 6);
  }

  /** 風を切る音。from Hz から to Hz へ動く */
  private whiz(at: number, seconds: number, from: number, to: number, gain: number) {
    const source = this.context.createBufferSource();
    source.buffer = this.noise;
    const band = this.context.createBiquadFilter();
    band.type = "bandpass";
    band.Q.value = 1.4;
    band.frequency.setValueAtTime(from, at);
    band.frequency.exponentialRampToValueAtTime(to, at + seconds);
    const level = this.context.createGain();
    level.gain.setValueAtTime(0, at);
    level.gain.linearRampToValueAtTime(gain, at + seconds * 0.3);
    level.gain.linearRampToValueAtTime(0, at + seconds);
    source.connect(band).connect(level).connect(this.hand);
    source.start(at, between(0, 0.5));
    source.stop(at + seconds);
  }

  /** きらきらした小さな音を、seconds 秒の間に散らす */
  private shimmer(at: number, seconds: number, gain: number) {
    for (let i = 0; i < 12; i++) {
      const t = i / 12;
      const note = 12 + scale(Math.floor(between(0, 9)));
      this.ting(at + t * seconds + between(0, 0.03), note, gain * (1 - 0.6 * t), 0.7);
    }
  }

  /** ガラスが、今のコマから delay 秒後に割れる。gap は次の 1 枚が割れるまでの秒数（最後の 1 枚では null） */
  hit(hit: Hit, delay: number, gap: number | null) {
    const at = this.when(delay);
    const { glass, clips } = this;
    const edge = clamp(
      Math.max(Math.abs(hit.x) / config.PANE_HALF_W, Math.abs(hit.y) / config.PANE_HALF_H),
      0,
      1,
    );
    const climb = (hit.order - 1) / (config.PANES - 1);
    this.play(clips.cracks, glass, {
      at,
      from: this.pick(CRACKS),
      length: CRACKS.seconds,
      rate: semitones(-1 + 6 * climb + 3.5 * edge * edge + between(-0.5, 0.5)),
      gain: 0.45 * (0.8 + 0.2 * hit.energy),
    });
    // 端に当たった時は細かい欠けが少ないので、破片の音も薄くする
    this.play(clips.shatters, glass, {
      at,
      from: this.pick(SHATTERS),
      length: gap !== null && gap < 0.15 ? SHATTER_SHORT : SHATTERS.seconds,
      rate: semitones(-1 + 3 * climb),
      gain: 1 - 0.35 * edge,
    });
    this.play(clips.knock, glass, {
      at,
      rate: semitones(5 * climb + 6 * edge),
      gain: 0.34 * (1 - 0.75 * edge),
    });
    this.ting(at, scale(Math.floor(hit.order / 2)) - 12, 0.035 + 0.012 * climb);
    if (hit.tempered) {
      this.boom(at, 104, 58, 0.24, 0.3);
      this.play(clips.crumble, glass, { at, rate: semitones(between(-1, 2)), gain: 0.3 });
    }
    if (gap === null && hit.order > 1) {
      this.boom(at, 96, 46, 0.34, 0.5);
      this.play(clips.crumble, glass, { at: at + 0.05, rate: 0.9, gain: 0.55 });
      this.shimmer(at + 0.1, 1.1, 0.1 + 0.16 * climb);
    }
  }

  /** パチンコを引く */
  pull() {
    const at = this.now;
    this.drawing = [
      this.play(this.clips.stretch, this.hand, { at, gain: 0.5 }),
      this.play(this.clips.creak, this.hand, { at, rate: 0.9, gain: 0.26 }),
    ];
  }

  /** 引くのをやめた */
  unpull() {
    for (const source of this.drawing) source.stop();
    this.drawing = [];
  }

  release() {
    this.unpull();
    const at = this.when(0);
    this.play(this.clips.snap, this.hand, { at, gain: 0.6 });
    this.whiz(at + 0.01, 0.26, 900, 3400, 0.4);
  }

  /** ゲージが上がった。level は 0 から 1 */
  rise(level: number) {
    this.ting(this.when(0), scale(Math.round(level * 12)) - 24, 0.16 + 0.2 * level, 0.5);
  }

  /** 全枚が揃った */
  maxed() {
    const at = this.when(0);
    [0, 7, 12].forEach((note, i) => {
      this.ting(at + i * 0.035, note - 12, 0.42, 1.8);
    });
    this.shimmer(at + 0.05, 0.5, 0.12);
  }

  /** 残り時間が少ない */
  countdown() {
    this.play(this.clips.knock, this.hand, { at: this.now, rate: 2.4, gain: 0.3 });
  }

  /** 破片が床に落ちた */
  chip(area: number) {
    if (this.now - this.lastChip < CHIP_GAP) return;
    this.lastChip = this.now;
    const size = Math.min(area, 6);
    this.play(this.clips.chips, this.glass, {
      at: this.now,
      from: this.pick(CHIPS),
      length: CHIPS.seconds,
      rate: semitones(between(1, 8) - size),
      gain: 0.16 + size * 0.03,
    });
  }

  /** share は割れた割合 */
  result(share: number) {
    const at = this.now;
    if (share <= 0) {
      this.boom(at, 170, 62, 0.13, 0.32);
      return;
    }
    const notes =
      share >= 1 ? [0, 4, 7, 12, 16] : share >= 0.6 ? [0, 4, 7] : share >= 0.3 ? [0, 4] : [0];
    notes.forEach((note, i) => {
      this.ting(at + i * 0.09, note - 12, 0.45, 1.8);
    });
    if (share >= 1) this.shimmer(at + notes.length * 0.09, 0.7, 0.14);
  }
}
