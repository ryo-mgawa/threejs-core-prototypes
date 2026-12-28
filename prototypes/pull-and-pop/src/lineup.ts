// 結果。抜いた栓が 1 本ずつ落ちてきて、横 1 列に並ぶ。

import { Mesh, type Scene } from "three";
import type { Kit } from "./board";
import { config } from "./config";
import { PLUG_ORDER, plugLength } from "./plug";
import { FLOOR } from "./stage";

const SPACING = 2.7;
const INTERVAL = 0.1;
const DROP_SECONDS = 0.16;

/** 抜いた栓の、種類と色の番号 */
export interface Popped {
  kind: number;
  color: number;
}

export class Lineup {
  private readonly meshes: Mesh[];
  private landed = 0;

  constructor(
    private readonly scene: Scene,
    private readonly items: Popped[],
    kit: Kit,
    private readonly z: number,
    /** 使ってよい横幅。多い時は、小さくして収める */
    private readonly width: number,
    private readonly startAt: number,
    private readonly onLand: (count: number, item: Popped) => void,
  ) {
    this.meshes = items.map(({ kind, color }) => {
      const mesh = new Mesh(kit.stills[kind], kit.gummies[color]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.renderOrder = PLUG_ORDER;
      mesh.visible = false;
      scene.add(mesh);
      return mesh;
    });
  }

  /** 全部並んだら true */
  step(now: number): boolean {
    const count = this.items.length;
    const size = Math.min(1, this.width / (count * SPACING));
    this.meshes.forEach((mesh, i) => {
      const after = now - this.startAt - (i + 1) * INTERVAL;
      if (after < -DROP_SECONDS) return;
      const height = plugLength(config.PLUGS[this.items[i].kind]) * size;
      mesh.visible = true;
      mesh.position.set((i - (count - 1) / 2) * SPACING * size, FLOOR + height, this.z);
      if (after < 0) {
        const t = 1 + after / DROP_SECONDS;
        mesh.position.y += 9 * (1 - t * t);
        mesh.scale.setScalar(size);
        return;
      }
      if (i === this.landed) {
        this.landed++;
        this.onLand(this.landed, this.items[i]);
      }
      // 着地でつぶれて、ぷるんと戻る
      const squash = 1 - 0.34 * Math.exp(-7 * after) * Math.cos(after * 38);
      const wide = size / Math.sqrt(squash);
      mesh.scale.set(wide, size * squash, wide);
      mesh.position.y -= height * (1 - squash);
    });
    return this.landed === count;
  }

  dispose() {
    this.scene.remove(...this.meshes);
  }
}
