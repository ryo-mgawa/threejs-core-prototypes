// ガラスの割れ方。「どこに・どれだけの勢いで・どんなガラスに」当たったかから、破片の形と並びを決める。
//
// 普通の板ガラス
//   1. 当たった所に、弾の大きさの穴があく（この部分は粉になって飛ぶ）
//   2. そこから放射状のヒビが縁まで走る。勢いが強いほど本数が増える
//   3. 放射状のヒビの間に、当たった所を囲む向きのヒビが入る。近いほど細かく、遠いほど間が空く
//   4. 縁で切り落とす。端や角に当たると、近い縁の側は小さな欠けになり、反対側は長く大きな破片で残る
// 強化ガラス
//   内側に力が閉じ込められているので、どこに当たっても全面が一度に小さな粒へ砕ける

import { config } from "./config";
import type { Hit } from "./flight";
import { between, clamp } from "./math";

const { PANE_HALF_W: HALF_W, PANE_HALF_H: HALF_H, BALL_RADIUS } = config;
/** これより小さい破片は作らず、粉として扱う */
const SMALLEST_AREA = 0.04;
/** 強化ガラスの粒の段数と、粒の間の隙間 */
const ROWS = 9;
const GRAIN = 0.94;

export interface Shard {
  /** 重心（ガラスの中心から） */
  x: number;
  y: number;
  area: number;
  /** 当たった点からの距離と、外への向き */
  distance: number;
  outX: number;
  outY: number;
  /** 重心から見た輪郭（x, y の組。左回り） */
  outline: number[];
}

/** 多角形（x, y の組）を、axis（0 が x、1 が y）の片側の縁で切り落とす */
function clip(points: number[], axis: 0 | 1, side: 1 | -1, limit: number): number[] {
  const out: number[] = [];
  const count = points.length;
  if (count === 0) return out;
  let lastX = points[count - 2];
  let lastY = points[count - 1];
  let lastOver = (axis === 0 ? lastX : lastY) * side - limit;
  for (let i = 0; i < count; i += 2) {
    const x = points[i];
    const y = points[i + 1];
    const over = (axis === 0 ? x : y) * side - limit;
    if (over <= 0 !== lastOver <= 0) {
      const ratio = lastOver / (lastOver - over);
      out.push(lastX + (x - lastX) * ratio, lastY + (y - lastY) * ratio);
    }
    if (over <= 0) out.push(x, y);
    lastX = x;
    lastY = y;
    lastOver = over;
  }
  return out;
}

function shard(points: number[], hitX: number, hitY: number): Shard | null {
  const count = points.length;
  if (count < 6) return null;
  let doubled = 0;
  let x = 0;
  let y = 0;
  for (let i = 0; i < count; i += 2) {
    const j = (i + 2) % count;
    const cross = points[i] * points[j + 1] - points[j] * points[i + 1];
    doubled += cross;
    x += (points[i] + points[j]) * cross;
    y += (points[i + 1] + points[j + 1]) * cross;
  }
  const area = Math.abs(doubled) / 2;
  if (area < SMALLEST_AREA) return null;
  x /= 3 * doubled;
  y /= 3 * doubled;
  const outline: number[] = [];
  for (let i = 0; i < count; i += 2) {
    const k = doubled > 0 ? i : count - 2 - i;
    outline.push(points[k] - x, points[k + 1] - y);
  }
  const distance = Math.max(Math.hypot(x - hitX, y - hitY), 1e-3);
  return {
    x,
    y,
    area,
    distance,
    outX: (x - hitX) / distance,
    outY: (y - hitY) / distance,
    outline,
  };
}

/** 当たった点から (dirX, dirY) の向きに進んで、縁に着くまでの長さ */
function reach(hitX: number, hitY: number, dirX: number, dirY: number): number {
  const toX = dirX === 0 ? Number.POSITIVE_INFINITY : (Math.sign(dirX) * HALF_W - hitX) / dirX;
  const toY = dirY === 0 ? Number.POSITIVE_INFINITY : (Math.sign(dirY) * HALF_H - hitY) / dirY;
  return Math.min(toX, toY);
}

function annealed(hitX: number, hitY: number, energy: number): (Shard | null)[] {
  const shards: (Shard | null)[] = [];
  const rays = Math.round(7 + 5 * energy + between(0, 2));
  const hole = BALL_RADIUS * (0.95 + 0.35 * energy);
  const step = (2 * Math.PI) / rays;
  const turn = between(0, step);
  const angles = Array.from({ length: rays }, (_, ray) => turn + (ray + between(-0.3, 0.3)) * step);
  // 縁の外まで十分に届く長さ。2 本のヒビの間を直線で結んでも角を切り落とさない
  const beyond = (HALF_W + HALF_H) * 3;

  for (let ray = 0; ray < rays; ray++) {
    const next = angles[(ray + 1) % rays];
    const [cosA, sinA] = [Math.cos(angles[ray]), Math.sin(angles[ray])];
    const [cosB, sinB] = [Math.cos(next), Math.sin(next)];
    const edge = Math.max(reach(hitX, hitY, cosA, sinA), reach(hitX, hitY, cosB, sinB));
    let innerA = hole;
    let innerB = hole;
    let radius = hole * between(2, 3);
    for (let first = true, last = false; !last; first = false) {
      // 囲む向きのヒビは、遠いほど入りにくい。入らなければ縁までの長い破片になる
      last = radius > edge * 0.8 || Math.random() < 0.15 + 0.35 * (radius / edge);
      const outerA = last ? beyond : radius * between(0.85, 1.15);
      const outerB = last ? beyond : radius * between(0.85, 1.15);
      const a = [hitX + cosA * innerA, hitY + sinA * innerA];
      const b = [hitX + cosB * innerB, hitY + sinB * innerB];
      const c = [hitX + cosB * outerB, hitY + sinB * outerB];
      const d = [hitX + cosA * outerA, hitY + sinA * outerA];
      // 当たった所のすぐ周りは、勢いが強いほどさらに 2 つに割れる
      const cells =
        first && Math.random() < 0.6 * energy
          ? [
              [...a, ...b, ...c],
              [...a, ...c, ...d],
            ]
          : [[...a, ...b, ...c, ...d]];
      for (const cell of cells) {
        const wide = clip(clip(cell, 0, 1, HALF_W), 0, -1, HALF_W);
        shards.push(shard(clip(clip(wide, 1, 1, HALF_H), 1, -1, HALF_H), hitX, hitY));
      }
      innerA = outerA;
      innerB = outerB;
      radius *= between(1.7, 2.4);
    }
  }
  return shards;
}

function tempered(hitX: number, hitY: number): (Shard | null)[] {
  const shards: (Shard | null)[] = [];
  let bottom = -HALF_H;
  for (let row = 0; row < ROWS; row++) {
    const share = (HALF_H - bottom) / (ROWS - row);
    const top = row === ROWS - 1 ? HALF_H : bottom + share * between(0.8, 1.2);
    for (let left = -HALF_W; left < HALF_W - 0.01; ) {
      let right = left + between(0.6, 1.2);
      if (right > HALF_W - 0.4) right = HALF_W;
      const x = (left + right) / 2;
      const y = (bottom + top) / 2;
      const w = ((right - left) / 2) * GRAIN;
      const h = ((top - bottom) / 2) * GRAIN;
      shards.push(shard([x - w, y - h, x + w, y - h, x + w, y + h, x - w, y + h], hitX, hitY));
      left = right;
    }
    bottom = top;
  }
  return shards;
}

/** 縁をかすめた時は、一番近い縁の上から割れ始める */
export function shatter({ tempered: isTempered, x, y, energy }: Hit): Shard[] {
  const hitX = clamp(x, -HALF_W, HALF_W);
  const hitY = clamp(y, -HALF_H, HALF_H);
  const shards = isTempered ? tempered(hitX, hitY) : annealed(hitX, hitY, energy);
  return shards.filter((made) => made !== null);
}
