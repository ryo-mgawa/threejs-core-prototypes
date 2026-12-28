import { BufferAttribute, BufferGeometry, DynamicDrawUsage } from "three";

/** 毎コマ頂点を動かす形。positions と colors を書き込んだら、refresh で法線を作って送る */
export class LiveGeometry extends BufferGeometry {
  readonly positions: Float32Array;
  readonly colors: Float32Array;
  private readonly normals: Float32Array;
  private readonly triangles: Uint32Array;

  constructor(vertices: number, triangles: number[]) {
    super();
    this.positions = new Float32Array(vertices * 3);
    this.colors = new Float32Array(vertices * 3).fill(1);
    this.normals = new Float32Array(vertices * 3);
    this.triangles = new Uint32Array(triangles);
    this.setIndex(new BufferAttribute(this.triangles, 1));
    this.setAttribute(
      "position",
      new BufferAttribute(this.positions, 3).setUsage(DynamicDrawUsage),
    );
    this.setAttribute("color", new BufferAttribute(this.colors, 3).setUsage(DynamicDrawUsage));
    this.setAttribute("normal", new BufferAttribute(this.normals, 3).setUsage(DynamicDrawUsage));
  }

  /** 長さはそろえない。シェーダーが 1 にそろえるので、大きい三角形ほど向きに効く重みになる */
  refresh() {
    const { positions: p, normals: n, triangles } = this;
    n.fill(0);
    for (let t = 0; t < triangles.length; t += 3) {
      const a = triangles[t] * 3;
      const b = triangles[t + 1] * 3;
      const c = triangles[t + 2] * 3;
      const abx = p[b] - p[a];
      const aby = p[b + 1] - p[a + 1];
      const abz = p[b + 2] - p[a + 2];
      const acx = p[c] - p[a];
      const acy = p[c + 1] - p[a + 1];
      const acz = p[c + 2] - p[a + 2];
      const x = aby * acz - abz * acy;
      const y = abz * acx - abx * acz;
      const z = abx * acy - aby * acx;
      n[a] += x;
      n[a + 1] += y;
      n[a + 2] += z;
      n[b] += x;
      n[b + 1] += y;
      n[b + 2] += z;
      n[c] += x;
      n[c + 1] += y;
      n[c + 2] += z;
    }
    this.attributes.position.needsUpdate = true;
    this.attributes.color.needsUpdate = true;
    this.attributes.normal.needsUpdate = true;
  }
}

/** 点と点の間に、なめらかにつながる点を 1 つずつ足す */
export function subdivide(points: number[][]): number[][] {
  return points.flatMap((point, i) => {
    const next = points[i + 1];
    if (next === undefined) return [point];
    const before = points[i - 1] ?? point;
    const after = points[i + 2] ?? next;
    return [point, point.map((value, k) => (9 * (value + next[k]) - before[k] - after[k]) / 16)];
  });
}
