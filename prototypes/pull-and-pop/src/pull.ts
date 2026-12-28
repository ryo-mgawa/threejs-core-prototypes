// 1 本の栓を引っぱる手応え。見た目も音も、ここで決まる張り（tension）から作る。
//
// 手（reach）が先に進み、栓（out）は摩擦に負けながら遅れて付いてくる。その差が張りになる。
//   軸      細かい段があり、越えるたびに 1 回「ぬっ」と滑る。ゆっくり引くほど 1 段ずつ分かれて感じる
//   先の玉  ふちに掛かると、要る張りが上がって重くなる。一番太い所を越えた瞬間に抜ける
//   張りが 1 に届くと、ちぎれる

import { config, type Kind } from "./config";
import { smooth } from "./math";

const STEP = 1 / 240;
/** 引っぱられた分のうち、まだ滑っていない材料が引き出されて見える割合 */
const DRAWN = 0.45;

export type Outcome = "hold" | "pop" | "tear";

export class Pull {
  /** 手と穴の距離 */
  reach = 0;
  /** 滑り出た材料の長さ */
  out = 0;
  /** 0 でゆるみ、1 でちぎれる */
  tension = 0;
  /** ゴムの板が持ち上がる高さ */
  lift = 0;
  /** 穴の外に見えている材料の長さ（伸びて引き出された分も入る） */
  shown = 0;
  /** 先の玉がふちをどこまで押し広げたか（0 から 1） */
  bulb = 0;
  /** 滑っている速さ */
  slip = 0;
  /** 越えた段の数 */
  ridges = 0;

  constructor(readonly kind: Kind) {}

  private measure() {
    this.tension = Math.max((this.reach - this.out) / config.TEAR_STRETCH, 0);
    const length = config.BULB_LENGTH * this.kind.bulb;
    this.bulb = smooth((this.shown - this.kind.body + length) / length);
    this.lift = config.LIFT * this.tension ** 0.9 * (1 + 0.35 * this.bulb);
    this.shown = this.out + DRAWN * Math.max(this.reach - this.lift - this.out, 0);
  }

  /** 手が reach まで動いた。段を越えたことは、ridges の増え方で分かる */
  step(reach: number, dt: number): Outcome {
    const count = Math.max(Math.ceil(dt / STEP), 1);
    const h = dt / count;
    const from = this.reach;
    const start = this.out;
    for (let i = 1; i <= count; i++) {
      this.reach = from + ((reach - from) * i) / count;
      // 押し戻すと、栓も穴へ戻る（少しだけたるむ）
      this.out = Math.max(Math.min(this.out, this.reach + 0.4), 0);
      this.measure();
      if (this.tension >= 1) return "tear";
      if (this.shown >= this.kind.body) return "pop";
      const ridge = 0.5 - 0.5 * Math.cos((2 * Math.PI * this.out) / config.RIDGE_LENGTH);
      const grip = config.GRIP_TENSION + config.RIDGE_TENSION * ridge;
      const need = grip + (config.BULB_TENSION - grip) * this.bulb;
      this.out += config.SLIP_SPEED * Math.max((this.tension - need) / (1 - need), 0) * h;
      this.ridges = Math.max(this.ridges, Math.floor(this.out / config.RIDGE_LENGTH));
    }
    this.slip = dt > 0 ? (this.out - start) / dt : 0;
    return "hold";
  }

  /** 途中で放した。ゴムに吸い戻される。戻り切ったら true */
  retract(dt: number): boolean {
    this.out *= Math.exp(-config.RETRACT_RATE * dt);
    this.reach *= Math.exp(-config.RETRACT_RATE * 1.6 * dt);
    this.ridges = Math.floor(this.out / config.RIDGE_LENGTH);
    this.measure();
    return this.out < 0.03 && this.reach < 0.03;
  }
}
