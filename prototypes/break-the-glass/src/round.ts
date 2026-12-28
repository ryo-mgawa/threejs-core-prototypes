// 1 回の勝負のガラスの動き。
//
// 動きは 2 つの足し算で、どちらも t = perfectAt の瞬間だけ全枚で同じ値になり、列が 1 本の直線に揃う。
//   振り子波  全枚が同じ位相を持ち、奥行きごとに少しずつ違う速さで振れる。揃う前後は蛇のように波打つ
//   らせん    列のまわりに開いて回る。揃う瞬間に向けて一気に閉じ、過ぎるとまた開く
// 振り子波だけだとほどけるのが遅く、「最大の瞬間」が 1 秒以上続いてしまう。

import { config } from "./config";
import { between, sign } from "./math";

const { PANES, PANE_HALF_W, PANE_HALF_H, BALL_RADIUS } = config;

/** 揃う場所は、振れ幅のこの割合まで。端に寄りすぎると、ガラスがほとんど止まって見える */
const REACH = 0.85;

/** 奥行きの番号（0 から）が index のガラスは、強化ガラスか */
export function isTempered(index: number): boolean {
  return (index + 1) % config.TEMPERED_EVERY === 0;
}

export interface Point {
  x: number;
  y: number;
}

interface Pane {
  z: number;
  tempered: boolean;
  speedX: number;
  speedY: number;
  /** らせんの中での角度 */
  turn: number;
  offsetX: number;
  offsetY: number;
}

/** 揃う場所（-1 から 1）と、そこを通る位相。同じ場所でも、右向きに通る時と左向きに通る時がある */
function swing(): { reach: number; phase: number } {
  const reach = between(-REACH, REACH);
  const phase = Math.asin(reach);
  return { reach, phase: sign() < 0 ? phase : Math.PI - phase };
}

export class Round {
  readonly panes: Pane[] = [];
  /** 全枚が揃う時刻と、その時に狙う場所（動く範囲の中心から） */
  readonly perfectAt = between(config.PERFECT_EARLIEST, config.PERFECT_LATEST);
  readonly perfect: Point;
  private readonly phase: Point;
  /** らせんが回る速さ */
  private readonly twist = between(0.7, 1.5) * sign();
  private readonly xs: number[] = Array(PANES).fill(0);
  private readonly ys: number[] = Array(PANES).fill(0);
  private readonly column: number[] = Array(PANES).fill(0);

  constructor() {
    const across = swing();
    const updown = swing();
    this.perfect = { x: config.SWING_X * across.reach, y: config.SWING_Y * updown.reach };
    this.phase = { x: across.phase, y: updown.phase };
    const baseX = between(1.35, 1.7);
    const baseY = between(1.15, 1.5);
    // 手前が速い回と、奥が速い回がある
    const spreadX = between(1.6, 2.1) * sign();
    const spreadY = between(1.4, 1.9) * sign();
    const turns = between(1.6, 3.6);
    for (let index = 0; index < PANES; index++) {
      const depth = index / (PANES - 1) - 0.5;
      this.panes.push({
        z: config.FIRST_PANE_Z - index * config.PANE_SPACING,
        tempered: isTempered(index),
        speedX: baseX + spreadX * depth,
        speedY: baseY + spreadY * depth,
        turn: 2 * Math.PI * turns * depth,
        offsetX: between(-config.JITTER_X, config.JITTER_X),
        offsetY: between(-config.JITTER_Y, config.JITTER_Y),
      });
    }
  }

  /** t 秒の時の、index 枚目の中心（動く範囲の中心から） */
  position(index: number, t: number): Point {
    const pane = this.panes[index];
    const elapsed = t - this.perfectAt;
    const open = 1 - Math.exp(-((elapsed / config.GATHER_SECONDS) ** 2));
    const turn = pane.turn + this.twist * elapsed;
    return {
      x:
        config.SWING_X * Math.sin(pane.speedX * elapsed + this.phase.x) +
        config.SPIRAL_X * open * Math.cos(turn) +
        pane.offsetX,
      y:
        config.SWING_Y * Math.sin(pane.speedY * elapsed + this.phase.y) +
        config.SPIRAL_Y * open * Math.sin(turn) +
        pane.offsetY,
    };
  }

  /** t 秒に aim からまっすぐ撃った時に割れるガラスの番号（手前から）。縁をかすめただけでも割れる */
  shoot(t: number, aim: Point): number[] {
    const hits: number[] = [];
    for (let index = 0; index < PANES; index++) {
      const { x, y } = this.position(index, t);
      const outX = Math.max(Math.abs(aim.x - x) - PANE_HALF_W, 0);
      const outY = Math.max(Math.abs(aim.y - y) - PANE_HALF_H, 0);
      if (outX * outX + outY * outY <= BALL_RADIUS * BALL_RADIUS) hits.push(index);
    }
    return hits;
  }

  /**
   * t 秒の瞬間に、一番いい場所へ撃てば割れる枚数。狙いのゲージに出す「今の理論上の最大」。
   * 弾の中心がガラスに入る物だけを数えるので、ゲージが実際より多く約束することはない
   */
  best(t: number): number {
    const { xs, ys, column } = this;
    for (let index = 0; index < PANES; index++) {
      const { x, y } = this.position(index, t);
      xs[index] = x;
      ys[index] = y;
    }
    let best = 0;
    // 重なりが一番多い所は、必ずどれか 1 枚の左の縁の上にある。その縦の線に重なる枚を集め、縦の重なりを数える
    for (let index = 0; index < PANES; index++) {
      let size = 0;
      for (let other = 0; other < PANES; other++) {
        const gap = xs[index] - xs[other];
        if (gap < 0 || gap > PANE_HALF_W * 2) continue;
        let slot = size++;
        while (slot > 0 && column[slot - 1] > ys[other]) {
          column[slot] = column[slot - 1];
          slot--;
        }
        column[slot] = ys[other];
      }
      for (let low = 0, high = 0; high < size; high++) {
        while (column[high] - column[low] > PANE_HALF_H * 2) low++;
        best = Math.max(best, high - low + 1);
      }
    }
    return best;
  }
}
