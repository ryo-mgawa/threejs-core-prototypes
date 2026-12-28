// 穴のあいたゴムの板。1 枚のメッシュの頂点を毎コマ動かして、本当に伸び縮みさせる。
//
// 変形は 2 つの足し算：
//   板の波  粗い格子の上で波の式を解く。引っぱった所がテントのように持ち上がり、放すと波が広がって縁で返る
//   ふち    穴ごとのばね。鋭く持ち上がる・広がる・下から玉に押されてふくらむ・傾く。抜けた後はぷるぷる震えて閉じる

import { type Color, type Material, Mesh, Vector3 } from "three";
import { config } from "./config";
import { LiveGeometry, subdivide } from "./geometry";
import { palette } from "./look";
import { clamp, Spring } from "./math";

// 穴のまわりの頂点は、同心円の輪 × 角度。角度の数は、半分ずれた隣の行とも頂点が合うように 8 の倍数
const SEGMENTS = 32;
const SIDE = SEGMENTS / 4;
/** 穴の半径（止まっている時）と、ふちの変形が届く半径 */
const HOLE = 0.56;
const REACH = 2.1;
/** 板の真ん中のふくらみ */
const DOME = 0.8;

/** 穴のまわりの輪（外から内へ）：半径、円からマスの四角い縁へ寄せる割合、高さ、明るさ */
const RINGS = subdivide([
  [1.72, 0.6, 0, 1],
  [1.62, 0.26, 0.005, 1],
  [1.4, 0.05, 0.025, 0.98],
  [1.18, 0, 0.07, 0.95],
  [1, 0, 0.155, 0.98],
  [0.86, 0, 0.215, 1],
  [0.74, 0, 0.215, 0.95],
  [0.62, 0, 0.12, 0.72],
  [HOLE, 0, -0.14, 0.32],
  [0.55, 0, -0.75, 0.1],
  [0.46, 0, -1.5, 0.03],
]);
const BOTTOM = -1.8;
/** 板の外側の丸み。外へ out、下へ drop。FIRM 番目から外は、波が届かない */
const EDGE = [
  { out: 0.5, drop: 0 },
  { out: 0.95, drop: 0 },
  { out: 1.4, drop: 0.06 },
  { out: 1.83, drop: 0.23 },
  { out: 2.19, drop: 0.51 },
  { out: 2.47, drop: 0.87 },
  { out: 2.64, drop: 1.3 },
  { out: 2.75, drop: 1.8 },
  { out: 2.72, drop: 2.45 },
  { out: 2.55, drop: 3 },
];
const FIRM = 5;
const CORNER = 9;
const MARGIN = 2.75;
export const THICKNESS = 3;
/** 強くへこんでも、穴の底はこれより下へ行かない */
const LOWEST = -2.8;

// 波の格子
const GRID = 0.85;
const STEP = 1 / 120;
const WAVE_SPEED = 31;
const STIFF = 60;
const DAMP = 3.4;
const SMOOTH = 1.6;
/** 引っぱった高さのうち、板全体の波が受け持つ割合 */
const SHEET_SHARE = 0.58;
/** 空になった穴は、少し閉じる */
const EMPTY_SPREAD = -0.12;
/** 抜けた勢いで穴が縮む、半径に対する割合の上限 */
const TIGHTEST = 0.48;
/** へこむのは、この深さまで。深くなるほど進みにくい */
const DEEPEST = 2.1;
/** 刺さっている栓の色が、まわりのゴムに映る強さと、玉に押されて薄くなった所に透ける強さ */
const TINT_NEAR = 0.3;
const TINT_THIN = 0.7;
/** 刺さっている栓の頭の下にできる、やわらかい陰の濃さ */
const COVERED = 0.3;

function sink(height: number): number {
  return height < 0 ? height / (1 - height / DEEPEST) : height;
}

/** 穴 1 つの、今の形 */
export class Pore {
  readonly lift = new Spring(0, 8.5, 0.13);
  readonly spread = new Spring(0, 11, 0.17);
  readonly bulge = new Spring(0, 9, 0.3);
  readonly leanX = new Spring(0, 7, 0.16);
  readonly leanZ = new Spring(0, 7, 0.16);
  held = false;
  /** 引っぱっている間の目標 */
  readonly want = { lift: 0, spread: 0, bulge: 0, x: 0, z: 0 };
  /** 放した後に落ち着く広がり */
  rest = 0;
  /** 刺さっている栓の色。空なら null */
  color: Color | null = null;

  constructor(
    /** 止まっている時の、ふちの真ん中 */
    readonly center: Vector3,
    /** 真ん中の高さを読む場所 */
    readonly cell: number,
    readonly weights: number[],
    /** 近くの格子の点と、その重み */
    readonly nodes: number[],
    readonly pulls: number[],
  ) {}

  get moving(): boolean {
    return (
      this.held ||
      Math.abs(this.lift.value) +
        Math.abs(this.spread.value - this.rest) +
        Math.abs(this.bulge.value) +
        Math.abs(this.leanX.value) +
        Math.abs(this.leanZ.value) >
        0.003 ||
      Math.abs(this.lift.speed) + Math.abs(this.spread.speed) + Math.abs(this.bulge.speed) > 0.05
    );
  }

  step(dt: number) {
    if (this.held) {
      this.lift.chase(this.want.lift * (1 - SHEET_SHARE), dt);
      this.spread.chase(this.want.spread, dt);
      this.bulge.chase(this.want.bulge, dt);
      this.leanX.chase(this.want.x, dt);
      this.leanZ.chase(this.want.z, dt);
      return;
    }
    this.lift.step(0, dt);
    this.spread.step(this.rest, dt);
    this.bulge.step(0, dt);
    this.leanX.step(0, dt);
    this.leanZ.step(0, dt);
    // 勢いで縮んでも、穴は見えなくなるほどは閉じない
    if (this.spread.value < -HOLE * TIGHTEST) {
      this.spread.value = -HOLE * TIGHTEST;
      this.spread.speed = Math.max(this.spread.speed, 0);
    }
  }
}

/** 頂点ごとの、止まっている時の位置と、変形の効き具合 */
class Sheet {
  readonly x: number[] = [];
  readonly y: number[] = [];
  readonly z: number[] = [];
  readonly shade: number[] = [];
  /** 動きを決める穴の番号 + 1。どの穴にも属さなければ 0 */
  readonly owner: number[] = [];
  /** 波を読む格子の左上と、重み（1 頂点に横 4・縦 4） */
  readonly cell: number[] = [];
  readonly weights: number[] = [];
  readonly follow: number[] = [];
  /** ふちの変形の効き具合と、外向きの向き */
  readonly lift: number[] = [];
  readonly spread: number[] = [];
  readonly bulge: number[] = [];
  readonly ux: number[] = [];
  readonly uz: number[] = [];
  /** 栓の色が映る割合と、玉に押された時に透ける割合 */
  readonly near: number[] = [];
  readonly thin: number[] = [];
}

// 頂点を動かす時に、穴の形を読む並び
const LIFT = 0;
const SPREAD = 1;
const BULGE = 2;
const LEAN_X = 3;
const LEAN_Z = 4;
const NEAR = 5;
const THIN = 6;
const COVER = 7;
const RED = 8;
const STRIDE = 11;

export class Rubber {
  readonly mesh: Mesh;
  readonly pores: Pore[] = [];
  /** 丸みまで入れた半分の大きさ */
  readonly outerX: number;
  readonly outerZ: number;

  private readonly halfX: number;
  private readonly halfZ: number;
  private readonly columns: number;
  private readonly lines: number;
  private readonly originX: number;
  private readonly originZ: number;
  private readonly height: Float64Array;
  private readonly speed: Float64Array;
  private readonly bend: Float64Array;
  private readonly sheet = new Sheet();
  private readonly geometry: LiveGeometry;
  private readonly shape: Float64Array;
  private waving = false;
  private settled = false;

  constructor(rows: number[], material: Material) {
    const widest = Math.max(...rows);
    this.halfX = (widest * config.CELL_X) / 2;
    this.halfZ = (rows.length * config.CELL_Z) / 2;
    this.outerX = this.halfX + MARGIN;
    this.outerZ = this.halfZ + MARGIN;
    this.columns = Math.ceil((2 * this.outerX) / GRID) + 5;
    this.lines = Math.ceil((2 * this.outerZ) / GRID) + 5;
    this.originX = (-(this.columns - 1) * GRID) / 2;
    this.originZ = (-(this.lines - 1) * GRID) / 2;
    this.height = new Float64Array(this.columns * this.lines);
    this.speed = new Float64Array(this.columns * this.lines);
    this.bend = new Float64Array(this.columns * this.lines);

    const index = this.build(rows, widest);
    this.shape = new Float64Array((this.pores.length + 1) * STRIDE);
    this.geometry = new LiveGeometry(this.sheet.x.length, index);
    this.mesh = new Mesh(this.geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.write();
  }

  private dome(x: number, z: number): number {
    return DOME * (1 - (x / this.outerX) ** 2) * (1 - (z / this.outerZ) ** 2);
  }

  /** 格子の値を滑らかに読むための重み 8 個を out に足し、左上の番号を返す */
  private sampler(x: number, z: number, out: number[]): number {
    const fx = (x - this.originX) / GRID;
    const fz = (z - this.originZ) / GRID;
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    for (const t of [fx - i, fz - j]) {
      out.push(
        (1 - t) ** 3 / 6,
        (3 * t ** 3 - 6 * t ** 2 + 4) / 6,
        (-3 * t ** 3 + 3 * t ** 2 + 3 * t + 1) / 6,
        t ** 3 / 6,
      );
    }
    return (j - 1) * this.columns + i - 1;
  }

  /** 板の形を組み立てて、三角形の並びを返す */
  private build(rows: number[], widest: number): number[] {
    const { sheet, halfX, halfZ, outerX, outerZ } = this;
    const { CELL_X, CELL_Z } = config;
    const index: number[] = [];
    const quad = (a: number, b: number, c: number, d: number) => index.push(a, b, c, a, c, d);

    const vertex = (x: number, y: number, z: number, shade: number, follow: number): number => {
      sheet.cell.push(this.sampler(x, z, sheet.weights));
      sheet.owner.push(0);
      sheet.lift.push(0);
      sheet.spread.push(0);
      sheet.bulge.push(0);
      sheet.ux.push(0);
      sheet.uz.push(0);
      sheet.near.push(0);
      sheet.thin.push(0);
      sheet.x.push(x);
      sheet.y.push(y);
      sheet.z.push(z);
      sheet.shade.push(shade);
      sheet.follow.push(follow);
      return sheet.x.length - 1;
    };

    // マスの縁・穴の無い所・外側の丸みは、波だけで動く。縁の頂点は隣のマスと共有する
    const welded = new Map<string, number>();
    const top = (x: number, z: number): number => {
      const key = `${Math.round(x * 50)},${Math.round(z * 50)}`;
      let made = welded.get(key);
      if (made === undefined) {
        made = vertex(x, this.dome(x, z), z, 1, 1);
        welded.set(key, made);
      }
      return made;
    };

    const pore = (cx: number, cz: number) => {
      const owner = this.pores.length + 1;
      const base = this.dome(cx, cz);
      const weights: number[] = [];
      const cell = this.sampler(cx, cz, weights);
      let before: number[] = [];
      const edge: { x: number; z: number }[] = [];
      // 上から見て左回り
      for (let s = 0; s < SEGMENTS; s++) {
        const along = (s % SIDE) / SIDE;
        const [x, z] = [
          [1 - 2 * along, -1],
          [-1, 2 * along - 1],
          [2 * along - 1, 1],
          [1, 1 - 2 * along],
        ][Math.floor(s / SIDE)];
        edge.push({ x: (x * CELL_X) / 2, z: (z * CELL_Z) / 2 });
        before.push(top(cx + edge[s].x, cz + edge[s].z));
      }
      // 穴の内側は狭いので、波は真ん中の高さをそのまま使う
      const inside = (v: number) => {
        sheet.cell[v] = cell;
        for (let k = 0; k < 8; k++) sheet.weights[v * 8 + k] = weights[k];
      };
      for (const [radius, square, height, shade] of RINGS) {
        const around: number[] = [];
        for (const { x: ex, z: ez } of edge) {
          const length = Math.hypot(ex, ez);
          const ux = ex / length;
          const uz = ez / length;
          const dx = ux * radius * (1 - square) + ex * square;
          const dz = uz * radius * (1 - square) + ez * square;
          const far = Math.hypot(dx, dz);
          // 穴の近くは平らに、外側は板の丸みに合わせる
          const ground =
            base + (this.dome(cx + dx, cz + dz) - base) * clamp((far - 0.9) / 0.8, 0, 1);
          const v = vertex(cx + dx, ground + height, cz + dz, shade, 1);
          const out = clamp((far - 0.86) / (REACH - 0.86), 0, 1);
          const wall = Math.max(-height, 0);
          sheet.owner[v] = owner;
          sheet.lift[v] = (1 - out) ** 2 * (1 + 0.35 * out);
          sheet.spread[v] =
            far <= 0.76 ? 1 - 0.4 * Math.min(wall / 1.5, 1) : (0.76 / far) * (1 - out);
          sheet.bulge[v] = (1 - out ** 2) ** 2 * (1 - 0.3 * Math.min(wall / 0.7, 1));
          sheet.ux[v] = ux;
          sheet.uz[v] = uz;
          sheet.near[v] = Math.exp(-((Math.max(far - 0.72, 0) / 0.5) ** 2));
          sheet.thin[v] = Math.exp(-((Math.max(far - 0.72, 0) / 0.95) ** 2));
          if (radius <= HOLE) inside(v);
          around.push(v);
        }
        for (let s = 0; s < SEGMENTS; s++) {
          const after = (s + 1) % SEGMENTS;
          quad(before[s], before[after], around[after], around[s]);
        }
        before = around;
      }
      const bottom = vertex(cx, base + BOTTOM, cz, 0.05, 1);
      sheet.owner[bottom] = owner;
      sheet.lift[bottom] = 1;
      sheet.bulge[bottom] = 0.7;
      inside(bottom);
      for (let s = 0; s < SEGMENTS; s++) {
        index.push(before[s], before[(s + 1) % SEGMENTS], bottom);
      }

      const nodes: number[] = [];
      const pulls: number[] = [];
      for (let j = 1; j < this.lines - 1; j++) {
        for (let i = 1; i < this.columns - 1; i++) {
          const far2 = (this.originX + i * GRID - cx) ** 2 + (this.originZ + j * GRID - cz) ** 2;
          if (far2 < 5) {
            nodes.push(j * this.columns + i);
            pulls.push(Math.exp(-far2 / 1.1));
          }
        }
      }
      this.pores.push(new Pore(new Vector3(cx, base + 0.16, cz), cell, weights, nodes, pulls));
    };

    // 穴の無い所を、縁の頂点に合わせて埋める
    const plain = (fromX: number, toX: number, cz: number) => {
      const count = Math.round((toX - fromX) / (CELL_X / SIDE));
      for (let a = 0; a < count; a++) {
        for (let b = 0; b < SIDE; b++) {
          const x0 = fromX + (a * CELL_X) / SIDE;
          const x1 = fromX + ((a + 1) * CELL_X) / SIDE;
          const z0 = cz - CELL_Z / 2 + (b * CELL_Z) / SIDE;
          const z1 = cz - CELL_Z / 2 + ((b + 1) * CELL_Z) / SIDE;
          quad(top(x1, z0), top(x0, z0), top(x0, z1), top(x1, z1));
        }
      }
    };

    rows.forEach((count, row) => {
      const cz = -halfZ + (row + 0.5) * CELL_Z;
      const reach = (count * CELL_X) / 2;
      for (let column = 0; column < count; column++) pore(-reach + (column + 0.5) * CELL_X, cz);
      if (reach < halfX) {
        plain(-halfX, -reach, cz);
        plain(reach, halfX, cz);
      }
    });

    // 外側の丸み。縁を左回りにたどり、角では向きを少しずつ回す
    const inner: number[] = [];
    const outward: { x: number; z: number }[] = [];
    const corners = [
      { x: halfX, z: -halfZ },
      { x: -halfX, z: -halfZ },
      { x: -halfX, z: halfZ },
      { x: halfX, z: halfZ },
    ];
    const normals = [
      { x: 0, z: -1 },
      { x: -1, z: 0 },
      { x: 0, z: 1 },
      { x: 1, z: 0 },
    ];
    for (let side = 0; side < 4; side++) {
      const from = corners[side];
      const to = corners[(side + 1) % 4];
      const normal = normals[side];
      const previous = normals[(side + 3) % 4];
      for (let turn = 1; turn < CORNER; turn++) {
        const angle = ((turn / CORNER) * Math.PI) / 2;
        inner.push(top(from.x, from.z));
        outward.push({
          x: previous.x * Math.cos(angle) + normal.x * Math.sin(angle),
          z: previous.z * Math.cos(angle) + normal.z * Math.sin(angle),
        });
      }
      const count = (side % 2 === 0 ? widest : rows.length) * SIDE;
      for (let step = 0; step <= count; step++) {
        const t = step / count;
        inner.push(top(from.x + (to.x - from.x) * t, from.z + (to.z - from.z) * t));
        outward.push(normal);
      }
    }
    let before = inner;
    EDGE.forEach(({ out, drop }, level) => {
      const around = outward.map((normal, k) => {
        const x = sheet.x[inner[k]] + normal.x * out;
        const z = sheet.z[inner[k]] + normal.z * out;
        const y = this.dome(clamp(x, -outerX, outerX), clamp(z, -outerZ, outerZ)) - drop;
        const fade = Math.max(1 - (level + 1) / FIRM, 0);
        return vertex(x, y, z, 1 - 0.25 * ((level + 1) / EDGE.length) ** 2, fade);
      });
      for (let k = 0; k < outward.length; k++) {
        const after = (k + 1) % outward.length;
        if (before[k] === before[after]) index.push(around[k], around[after], before[k]);
        else quad(around[k], around[after], before[after], before[k]);
      }
      before = around;
    });
    return index;
  }

  /** 穴の真ん中の、波の高さ */
  private rise(pore: Pore): number {
    const { cell, weights: w } = pore;
    const { height: h, columns } = this;
    let total = 0;
    for (let j = 0; j < 4; j++) {
      const r = cell + j * columns;
      total += w[4 + j] * (w[0] * h[r] + w[1] * h[r + 1] + w[2] * h[r + 2] + w[3] * h[r + 3]);
    }
    return total;
  }

  /** 今の、ふちの真ん中を out に入れて、穴の半径を返す */
  mouth(pore: Pore, out: Vector3): number {
    const lift = sink(this.rise(pore) + pore.lift.value) + pore.bulge.value * 0.7;
    out.set(
      pore.center.x + pore.leanX.value,
      pore.center.y + lift,
      pore.center.z + pore.leanZ.value,
    );
    return HOLE + pore.spread.value;
  }

  /** 引っぱっている間、毎コマ呼ぶ。lift は持ち上がる高さ、radius は通っている物の太さ、bulge は下から押される強さ */
  pull(pore: Pore, lift: number, leanX: number, leanZ: number, radius: number, bulge: number) {
    pore.held = true;
    pore.want.lift = lift;
    pore.want.x = leanX;
    pore.want.z = leanZ;
    pore.want.spread = radius - HOLE;
    pore.want.bulge = bulge;
    this.waving = true;
  }

  /** 放した・抜けた・ちぎれた。kick は下へ弾む強さ。穴が空になったなら empty */
  release(pore: Pore, kick: number, empty: boolean) {
    pore.held = false;
    pore.lift.speed = -kick * 7;
    pore.rest = empty ? EMPTY_SPREAD : 0;
    if (empty) pore.color = null;
    this.shove(pore, kick * 95);
  }

  /** 栓が刺さった */
  fill(pore: Pore, color: Color) {
    pore.rest = 0;
    pore.color = color;
    this.settled = false;
  }

  /** 指で触れた時などに、軽く押す */
  poke(pore: Pore, push: number) {
    pore.lift.speed -= push * 8;
    this.shove(pore, push * 5);
  }

  private shove(pore: Pore, push: number) {
    pore.nodes.forEach((node, slot) => {
      this.speed[node] -= push * pore.pulls[slot];
    });
    this.waving = true;
  }

  private wave(dt: number) {
    const { height, speed, bend, columns, lines } = this;
    const spread2 = (WAVE_SPEED / GRID) ** 2;
    const thick = SMOOTH / GRID ** 2;
    for (let j = 1; j < lines - 1; j++) {
      for (let i = j * columns + 1; i < (j + 1) * columns - 1; i++) {
        bend[i] =
          speed[i - 1] + speed[i + 1] + speed[i - columns] + speed[i + columns] - 4 * speed[i];
      }
    }
    let biggest = 0;
    for (let j = 1; j < lines - 1; j++) {
      for (let i = j * columns + 1; i < (j + 1) * columns - 1; i++) {
        const h = height[i];
        const pull =
          height[i - 1] + height[i + 1] + height[i - columns] + height[i + columns] - 4 * h;
        const v = speed[i] + (spread2 * pull - STIFF * h - DAMP * speed[i] + thick * bend[i]) * dt;
        speed[i] = v;
        biggest = Math.max(biggest, Math.abs(v), Math.abs(h) * 10);
      }
    }
    let held = false;
    for (const pore of this.pores) {
      if (!pore.held) continue;
      held = true;
      const want = pore.want.lift * SHEET_SHARE;
      pore.nodes.forEach((node, slot) => {
        speed[node] += pore.pulls[slot] * ((want - height[node]) * 1500 - speed[node] * 55) * dt;
      });
    }
    for (let i = 0; i < height.length; i++) height[i] += speed[i] * dt;
    // 見えないほど小さくなった波は、ここで止める
    if (biggest < 0.02 && !held) {
      height.fill(0);
      speed.fill(0);
      this.waving = false;
    }
  }

  step(dt: number) {
    const count = Math.ceil(dt / STEP - 1e-6);
    const h = dt / count;
    for (let i = 0; i < count; i++) {
      for (const pore of this.pores) {
        if (!pore.moving) continue;
        pore.step(h / 2);
        pore.step(h / 2);
      }
      if (this.waving) this.wave(h);
    }
    const active = this.waving || this.pores.some((pore) => pore.moving);
    if (active || !this.settled) this.write();
    this.settled = !active;
  }

  /** 頂点の位置と色を作って送る */
  private write() {
    const { sheet, shape, height: h, columns } = this;
    this.pores.forEach((pore, i) => {
      const p = (i + 1) * STRIDE;
      const moving = pore.moving;
      shape[p + LIFT] = moving ? pore.lift.value : 0;
      shape[p + SPREAD] = moving ? pore.spread.value : pore.rest;
      shape[p + BULGE] = moving ? pore.bulge.value : 0;
      shape[p + LEAN_X] = moving ? pore.leanX.value : 0;
      shape[p + LEAN_Z] = moving ? pore.leanZ.value : 0;
      shape[p + NEAR] = pore.color === null ? 0 : TINT_NEAR;
      shape[p + THIN] = pore.color === null ? 0 : TINT_THIN * Math.max(pore.bulge.value, 0);
      shape[p + COVER] = pore.color === null || pore.held ? 0 : COVERED;
      pore.color?.toArray(shape, p + RED);
    });

    const { x, y, z, shade, owner, cell, weights: w, follow, near, thin } = sheet;
    const { lift, spread, bulge, ux, uz } = sheet;
    const { positions, colors } = this.geometry;
    const { rubber, deep } = palette;
    for (let v = 0, k = 0, o = 0; v < x.length; v++, k += 8, o += 3) {
      const a = w[k];
      const b = w[k + 1];
      const c = w[k + 2];
      const d = w[k + 3];
      const r1 = cell[v];
      const r2 = r1 + columns;
      const r3 = r2 + columns;
      const r4 = r3 + columns;
      const rise =
        w[k + 4] * (a * h[r1] + b * h[r1 + 1] + c * h[r1 + 2] + d * h[r1 + 3]) +
        w[k + 5] * (a * h[r2] + b * h[r2 + 1] + c * h[r2 + 2] + d * h[r2 + 3]) +
        w[k + 6] * (a * h[r3] + b * h[r3 + 1] + c * h[r3 + 2] + d * h[r3 + 3]) +
        w[k + 7] * (a * h[r4] + b * h[r4 + 1] + c * h[r4 + 2] + d * h[r4 + 3]);
      const p = owner[v] * STRIDE;
      const up = lift[v];
      const push = bulge[v] * shape[p + BULGE];
      const out = spread[v] * shape[p + SPREAD] + push * 0.22;
      const rest = y[v] + sink(up * shape[p + LIFT] + follow[v] * rise) + push;
      positions[o] = x[v] + up * shape[p + LEAN_X] + ux[v] * out;
      positions[o + 1] = p > 0 ? Math.max(rest, LOWEST) : rest;
      positions[o + 2] = z[v] + up * shape[p + LEAN_Z] + uz[v] * out;

      const light = shade[v] * (1 - near[v] * shape[p + COVER]);
      const mix = Math.min(near[v] * shape[p + NEAR] + thin[v] * shape[p + THIN], 0.9);
      const keep = (1 - mix) * light;
      const dark = (1 - mix) * (1 - light);
      colors[o] = rubber.r * keep + deep.r * dark + shape[p + RED] * mix;
      colors[o + 1] = rubber.g * keep + deep.g * dark + shape[p + RED + 1] * mix;
      colors[o + 2] = rubber.b * keep + deep.b * dark + shape[p + RED + 2] * mix;
    }
    this.geometry.refresh();
  }

  dispose() {
    this.geometry.dispose();
  }
}
