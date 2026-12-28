// 穴に詰まった栓。丸い頭・細い軸・先の玉を、1 本の芯のまわりに回した形のメッシュ。
// 伸ばすと細い所ほどよく伸びて細くなり、色が白っぽく抜ける。
//
// 止まっている栓と、ちぎれて穴に残った切れ端は、形ごとに 1 つ作って使い回す（stillGeometry・stubGeometry）。
// つまんでいる栓・飛んでいる栓だけが、毎コマ頂点を動かす（Plug）。Plug は数本を使い回す。
//
// 材料の場所は「頭の付け根からの長さ」で数える。負が頭、0 から body が軸、body が玉の一番太い所。

import { Color, type Material, Mesh, type Vector3 } from "three";
import { config, type Kind } from "./config";
import { LiveGeometry, subdivide } from "./geometry";
import { clamp } from "./math";

const SEGMENTS = 28;
const STEM = 0.4;
const STEM_RINGS = 18;
/** 描く順番。板 → 波紋（Fx）→ 栓 と重ねると、波紋が板の上だけに広がって見える */
export const PLUG_ORDER = 2;
/** ちぎれる場所（見えている長さのうち、頭からの割合） */
export const NECK_AT = 0.45;

/** 頭：付け根からの高さと太さ（倍率 1 の時） */
const HEAD = subdivide([
  [0.9, 0],
  [0.86, 0.36],
  [0.78, 0.6],
  [0.62, 0.83],
  [0.42, 0.97],
  [0.24, 1],
  [0.09, 0.93],
  [0, 0.74],
]);
/** 玉：一番太い所からの長さと太さ（どちらも玉の半径に対する割合）。しずくの形 */
const BULB = subdivide([
  [-1.45, 0.3],
  [-1.15, 0.46],
  [-0.86, 0.62],
  [-0.58, 0.79],
  [-0.3, 0.93],
  [0, 1],
  [0.27, 0.95],
  [0.5, 0.81],
  [0.68, 0.6],
  [0.8, 0.34],
  [0.85, 0],
]);
const TIP = BULB[BULB.length - 1][0];

const COSINES = Array.from({ length: SEGMENTS }, (_, s) => Math.cos((2 * Math.PI * s) / SEGMENTS));
const SINES = Array.from({ length: SEGMENTS }, (_, s) => Math.sin((2 * Math.PI * s) / SEGMENTS));

/** 頭の付け根から、玉の先まで */
export function plugLength(kind: Kind): number {
  return kind.body + TIP * kind.bulb;
}

/** 輪ごとの、材料の場所と太さ。輪の数は、どの形でも同じ */
function profile({ body, thick, bulb }: Kind): number[][] {
  const from = 0.16;
  const to = body + BULB[0][0] * bulb;
  return [
    ...HEAD.map(([height, width]) => [-height * thick, width * thick]),
    ...Array.from({ length: STEM_RINGS }, (_, ring) => {
      const t = ring / STEM_RINGS;
      // 軸は真ん中が少し細い
      return [from + (to - from) * t, (STEM - 0.05 * Math.sin(t * Math.PI)) * thick];
    }),
    // 軸につながる側は、軸より細くしない
    ...BULB.map(([along, width]) => [
      body + along * bulb,
      along < 0 ? Math.max(width * bulb, STEM * thick) : width * bulb,
    ]),
  ];
}

/** 両端が 1 点に閉じた、輪を重ねた筒 */
function tube(rings: number): LiveGeometry {
  const triangles: number[] = [];
  const last = 1 + (rings - 2) * SEGMENTS;
  for (let s = 0; s < SEGMENTS; s++) {
    const after = (s + 1) % SEGMENTS;
    triangles.push(0, 1 + after, 1 + s);
    for (let ring = 0; ring < rings - 3; ring++) {
      const a = 1 + ring * SEGMENTS;
      const b = a + SEGMENTS;
      triangles.push(a + s, a + after, b + after, a + s, b + after, b + s);
    }
    triangles.push(last - SEGMENTS + s, last - SEGMENTS + after, last);
  }
  return new LiveGeometry(last + 1, triangles);
}

/** 伸びていない形。頭の付け根が原点、+Y が頭の向き。rough は上の端のでこぼこ */
function still(rings: number[][], rough: number): LiveGeometry {
  const geometry = tube(rings.length);
  let o = 0;
  rings.forEach(([along, radius], i) => {
    const pole = i === 0 || i === rings.length - 1;
    for (let s = 0; s < (pole ? 1 : SEGMENTS); s++) {
      const bump = i > 0 && i < 6 ? rough * Math.sin(s * 1.6) * Math.cos(s * 3.3) : 0;
      geometry.positions[o] = COSINES[s] * radius;
      geometry.positions[o + 1] = bump - along;
      geometry.positions[o + 2] = SINES[s] * radius;
      o += 3;
    }
  });
  geometry.refresh();
  return geometry;
}

export function stillGeometry(kind: Kind): LiveGeometry {
  return still(profile(kind), 0);
}

/** ちぎれて穴に残った切れ端。ふちの真ん中が原点 */
export function stubGeometry(): LiveGeometry {
  const rings = [
    [-0.16, 0],
    [-0.24, 0.2],
    [-0.3, 0.4],
    [-0.2, 0.5],
    [0, 0.52],
    [0.8, 0.5],
    [1, 0],
  ];
  return still(subdivide(rings), 0.16);
}

const WHITE = new Color(1, 1, 1);
const BLACK = new Color(0, 0, 0);

export class Plug {
  readonly mesh: Mesh<LiveGeometry>;
  kind = config.PLUGS[0];
  private readonly color = new Color();
  /** 輪ごとの、材料の場所・太さ・伸びやすさ */
  private along: number[] = [];
  private radius: number[] = [];
  private soft: number[] = [];
  /** 今の芯・太さ・色 */
  private readonly centers: Float64Array;
  private readonly widths: Float64Array;
  private readonly tones: Float64Array;
  private readonly tone = new Color();

  constructor(material: Material) {
    const rings = profile(this.kind).length;
    this.centers = new Float64Array(rings * 3);
    this.widths = new Float64Array(rings);
    this.tones = new Float64Array(rings * 3);
    this.mesh = new Mesh(tube(rings), material);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.renderOrder = PLUG_ORDER;
    this.mesh.visible = false;
  }

  /** 別の栓になる */
  wear(kind: Kind, color: Color) {
    this.kind = kind;
    this.color.copy(color);
    const rings = profile(kind);
    const stem = STEM * kind.thick;
    this.along = rings.map(([along]) => along);
    this.radius = rings.map(([, radius]) => radius);
    this.soft = this.radius.map((radius) => (stem / Math.max(radius, stem * 0.8)) ** 2);
    this.mesh.position.set(0, 0, 0);
    this.mesh.quaternion.identity();
    this.mesh.scale.setScalar(1);
    this.mesh.visible = true;
  }

  /** 材料の場所 at の太さ */
  widthAt(at: number): number {
    const { along, radius } = this;
    for (let i = 1; i < along.length; i++) {
      if (along[i] < at) continue;
      const t = clamp((at - along[i - 1]) / (along[i] - along[i - 1]), 0, 1);
      return radius[i - 1] + (radius[i] - radius[i - 1]) * t;
    }
    return 0;
  }

  /**
   * つままれて、穴から伸びている形。mouth はふちの真ん中、hole は穴の半径、grip は頭の付け根、
   * shown は穴の外に出ている材料の長さ、slack はたるんで横へふくらむ量、neck はちぎれる寸前のくびれ（0 から 1）
   */
  hold(mouth: Vector3, hole: number, grip: Vector3, shown: number, slack: number, neck: number) {
    const { along, radius, soft, centers, widths, tones, tone } = this;
    const count = along.length;
    const out = Math.max(shown, 0.02);
    let ux = grip.x - mouth.x;
    let uy = grip.y - mouth.y;
    let uz = grip.z - mouth.z;
    const distance = Math.max(Math.hypot(ux, uy, uz), 0.02);
    ux /= distance;
    uy /= distance;
    uz /= distance;

    // 細い所ほどよく伸びるように、伸びを材料へ配る
    let weight = 0;
    let from = 0;
    for (let i = 0; i < count; i++) {
      const at = clamp(along[i], 0, out);
      weight += (at - from) * soft[i];
      from = at;
    }
    weight += (out - from) * soft[count - 1];
    const pull = Math.max((distance - out) / Math.max(weight, 0.02), -0.35);

    const bendX = mouth.x + ux * distance * 0.38 + slack * 0.9;
    const bendY = mouth.y + uy * distance * 0.5;
    const bendZ = mouth.z + uz * distance * 0.38 + slack * 0.3;
    // 穴の中での芯の向き。引かれている方へ少しだけ傾く
    const tilt = Math.hypot(ux * 0.6, 1 + uy * 0.6, uz * 0.6);
    let passed = 0;
    from = 0;
    for (let i = 0, o = 0; i < count; i++, o += 3) {
      const at = along[i];
      let width = radius[i];
      tone.copy(this.color);
      if (at <= 0) {
        centers[o] = grip.x - ux * at;
        centers[o + 1] = grip.y - uy * at;
        centers[o + 2] = grip.z - uz * at;
      } else if (at <= out) {
        const stretch = 1 + pull * soft[i];
        passed += (at - from) * stretch;
        from = at;
        const t = clamp(1 - passed / distance, 0, 1);
        const a = (1 - t) ** 2;
        const b = 2 * t * (1 - t);
        const c = t ** 2;
        centers[o] = mouth.x * a + bendX * b + grip.x * c;
        centers[o + 1] = mouth.y * a + bendY * b + grip.y * c;
        centers[o + 2] = mouth.z * a + bendZ * b + grip.z * c;
        const pinch = neck * Math.exp(-(((at - out * NECK_AT) / 0.34) ** 2));
        width *= (1 - 0.66 * pinch) / Math.sqrt(stretch);
        // 薄く伸びた所は明るく、ちぎれそうな所は白く抜ける
        tone.lerp(WHITE, clamp((stretch - 1.2) * 0.07, 0, 0.14) + pinch * 0.45);
      } else {
        // 穴の中。ゴムの下に収まる太さまでしか太くしない
        const depth = at - out;
        centers[o] = mouth.x - ((ux * 0.6) / tilt) * depth * 0.92;
        centers[o + 1] = mouth.y - ((1 + uy * 0.6) / tilt) * depth * 0.92;
        centers[o + 2] = mouth.z - ((uz * 0.6) / tilt) * depth * 0.92;
        width = Math.min(width, hole * 0.97 + 1.15 * Math.max(depth - 0.06, 0));
        tone.lerp(BLACK, clamp(depth * 0.6, 0, 0.7));
      }
      widths[i] = width;
      tone.toArray(tones, o);
    }
    this.skin();
  }

  /**
   * 何にもつながっていない形。頭の付け根が原点、+Y が頭の向き。
   * stretch は縦の伸び、bendX・bendZ は先の玉の振れ、cut はちぎれた場所（ちぎれていなければ Infinity）
   */
  loose(stretch: number, bendX: number, bendZ: number, cut: number) {
    const { along, radius, centers, widths, tones, tone } = this;
    const thin = 1 / Math.sqrt(stretch);
    tone.copy(this.color).lerp(WHITE, clamp((stretch - 1.15) * 0.15, 0, 0.14));
    for (let i = 0, o = 0; i < along.length; i++, o += 3) {
      // ちぎれた所から先の輪は、切り口の 1 点に集める（少しずつずらして、向きが決まるようにする）
      const at = Math.min(along[i], cut + 0.001 * i);
      const t = Math.max(at, 0) / this.kind.body;
      centers[o] = bendX * t * t;
      centers[o + 1] = -at * (at > 0 ? stretch : 1);
      centers[o + 2] = bendZ * t * t;
      widths[i] = along[i] > cut ? 0 : radius[i] * thin * (1 - 0.55 * Math.exp((at - cut) / 0.3));
      tone.toArray(tones, o);
    }
    this.skin();
  }

  /** 芯と太さから、頂点の位置を作って送る */
  private skin() {
    const { centers: c, widths, tones, mesh } = this;
    const { positions, colors } = mesh.geometry;
    const count = widths.length;
    let v = 0;
    for (let i = 0, o = 0; i < count; i++, o += 3) {
      if (i === 0 || i === count - 1) {
        for (let k = 0; k < 3; k++) {
          positions[v + k] = c[o + k];
          colors[v + k] = tones[o + k];
        }
        v += 3;
        continue;
      }
      let ax = c[o - 3] - c[o + 3];
      let ay = c[o - 2] - c[o + 4];
      let az = c[o - 1] - c[o + 5];
      const length = Math.hypot(ax, ay, az);
      if (length > 1e-4) {
        ax /= length;
        ay /= length;
        az /= length;
      } else {
        ax = 0;
        ay = 1;
        az = 0;
      }
      // 芯に垂直な 2 つの向き。right は +X を芯に垂直にした物、front は right × axis
      const scale = widths[i] / Math.max(Math.sqrt(1 - ax * ax), 1e-4);
      const rx = (1 - ax * ax) * scale;
      const ry = -ay * ax * scale;
      const rz = -az * ax * scale;
      const fx = ry * az - rz * ay;
      const fy = rz * ax - rx * az;
      const fz = rx * ay - ry * ax;
      for (let s = 0; s < SEGMENTS; s++) {
        positions[v] = c[o] + rx * COSINES[s] + fx * SINES[s];
        positions[v + 1] = c[o + 1] + ry * COSINES[s] + fy * SINES[s];
        positions[v + 2] = c[o + 2] + rz * COSINES[s] + fz * SINES[s];
        colors[v] = tones[o];
        colors[v + 1] = tones[o + 1];
        colors[v + 2] = tones[o + 2];
        v += 3;
      }
    }
    mesh.geometry.refresh();
  }
}
