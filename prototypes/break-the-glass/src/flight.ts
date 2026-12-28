// 撃った弾の時刻表。どのガラスに・いつ・どこへ・どれだけの勢いで当たるかを、撃った瞬間に全部決める。
// 先に全部決まるので、割れる音を、画面のコマに縛られずに正しい時刻へ予約できる。
//
// 間隔は SLOW_STEP から FAST_STEP へだんだん縮む（バ、バ、バ、ババババババ）。
// 当たらないガラスの所は音が抜けるので、短めに通り過ぎる。

import { Vector3 } from "three";
import { config } from "./config";
import { clamp, mix } from "./math";
import type { Point, Round } from "./round";

const START_Z = 4;
/** 列を抜けた後に飛び続ける秒数 */
const BEYOND_SECONDS = 1.6;

export interface Hit {
  /** 何枚目に割れたか（1 から）と、奥行きの番号（0 から） */
  order: number;
  index: number;
  at: number;
  /** ガラスの中心から見た、当たった場所 */
  x: number;
  y: number;
  center: Vector3;
  /** 弾の勢い（1 が発射した時） */
  energy: number;
  tempered: boolean;
}

export class Flight {
  readonly hits: Hit[] = [];
  /** 当たるガラスの奥行きの番号 */
  readonly struck: Set<number>;
  /** 最後の 1 枚が割れる時刻（1 枚も当たらなければ、列を抜ける時刻） */
  readonly lastAt: number;
  /** 列の一番奥 */
  readonly end: number;
  /** 弾は times[i] 秒に depths[i] にいる。間はまっすぐ動く */
  private readonly times = [0];
  private readonly depths = [START_Z];

  constructor(round: Round, t: number, aim: Point) {
    const struck = new Set(round.shoot(t, aim));
    this.struck = struck;
    let at = config.LAUNCH_SECONDS;
    let speed = 1;
    round.panes.forEach((pane, index) => {
      if (index > 0) {
        const progress = index / (round.panes.length - 1);
        const step = mix(config.SLOW_STEP, config.FAST_STEP, progress ** 0.7);
        at += step * (struck.has(index) ? 1 : config.MISS_STEP_SCALE);
      }
      this.pass(at, pane.z);
      if (!struck.has(index)) return;
      const { x, y } = round.position(index, t);
      this.hits.push({
        order: this.hits.length + 1,
        index,
        at,
        x: aim.x - x,
        y: aim.y - y,
        center: new Vector3(x, config.CENTER_Y + y, pane.z),
        energy: speed * speed,
        tempered: pane.tempered,
      });
      speed *= config.SPEED_KEPT_PER_BREAK;
      // 最初の 1 枚と強化ガラスでは、ほんの一瞬だけ弾を止めて重さを出す
      if (this.hits.length === struck.size) return;
      const hold =
        this.hits.length === 1 ? config.FIRST_HOLD : pane.tempered ? config.TEMPERED_HOLD : 0;
      if (hold === 0) return;
      at += hold;
      this.pass(at, pane.z);
    });
    this.lastAt = this.hits.at(-1)?.at ?? at;
    this.end = this.depths[this.depths.length - 1];
    // 列を抜けた後も、同じ速さで飛び続ける
    const speedOut = config.PANE_SPACING / config.FAST_STEP;
    this.pass(at + BEYOND_SECONDS, this.end - speedOut * BEYOND_SECONDS);
  }

  private pass(at: number, z: number) {
    this.times.push(at);
    this.depths.push(z);
  }

  /** 撃ってから t 秒後の、弾の奥行き */
  depth(t: number): number {
    const { times, depths } = this;
    for (let slot = 1; slot < times.length; slot++) {
      if (t >= times[slot]) continue;
      const from = times[slot - 1];
      const ratio = clamp((t - from) / (times[slot] - from), 0, 1);
      return mix(depths[slot - 1], depths[slot], ratio);
    }
    return depths[depths.length - 1];
  }
}
