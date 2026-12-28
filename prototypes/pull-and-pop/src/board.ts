// 板と、穴に詰まった栓の並び。

import { type Material, Mesh, type Scene, Vector3 } from "three";
import type { Rig } from "./camera";
import { config, type Layout } from "./config";
import type { Point } from "./controls";
import type { LiveGeometry } from "./geometry";
import { palette } from "./look";
import { between, Spring } from "./math";
import { PLUG_ORDER, type Plug } from "./plug";
import type { Pull } from "./pull";
import { type Pore, Rubber } from "./rubber";

/** 形と質感。並びが変わっても使い回す */
export interface Kit {
  /** 栓の種類ごとの、止まっている形 */
  stills: LiveGeometry[];
  stub: LiveGeometry;
  /** 栓の色ごとの質感 */
  gummies: Material[];
  rubber: Material;
}

export interface Slot {
  readonly pore: Pore;
  /** 頭の付け根の、止まっている時の場所 */
  readonly home: Vector3;
  readonly still: Mesh;
  /** ちぎれて残った切れ端 */
  readonly stub: Mesh;
  state: "full" | "held" | "popping" | "back" | "empty" | "torn";
  /** 栓の種類と色の番号 */
  kind: number;
  color: number;
  /** つまんでいる間の、伸びる形と手応え */
  plug: Plug | null;
  pull: Pull | null;
  /** つまんだ頭の付け根 */
  readonly grip: Vector3;
  /** 生えてくる時刻と、今の大きさ */
  growAt: number;
  readonly size: Spring;
  /** 抜ける時刻と、その時の張り */
  popAt: number;
  power: number;
}

/** 頭が乗る高さ */
const SEAT = 0.02;
const mouth = new Vector3();
const spot = new Vector3();

export class Board {
  readonly rubber: Rubber;
  readonly slots: Slot[];

  constructor(
    private readonly scene: Scene,
    readonly layout: Layout,
    private readonly kit: Kit,
  ) {
    this.rubber = new Rubber(layout.rows, kit.rubber);
    scene.add(this.rubber.mesh);
    const hidden = (geometry: LiveGeometry) => {
      const mesh = new Mesh(geometry, kit.gummies[0]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.renderOrder = PLUG_ORDER;
      mesh.visible = false;
      scene.add(mesh);
      return mesh;
    };
    this.slots = this.rubber.pores.map((pore) => {
      const home = pore.center.clone().setY(pore.center.y + SEAT);
      return {
        pore,
        home,
        still: hidden(kit.stills[0]),
        stub: hidden(kit.stub),
        state: "empty",
        kind: 0,
        color: 0,
        plug: null,
        pull: null,
        grip: home.clone(),
        growAt: 0,
        size: new Spring(0, 4.77, 0.37),
        popAt: 0,
        power: 0,
      };
    });
  }

  /** 空いた穴に、新しい栓を順番に生やす */
  refill(now: number) {
    // 色の数がそろうように、全部の色を順に入れてから混ぜる
    const bag = this.slots.map((_, i) => ({
      color: i % palette.plugs.length,
      order: Math.random(),
    }));
    bag.sort((a, b) => a.order - b.order);
    this.slots.forEach((slot, i) => {
      if (slot.state === "full") return;
      slot.state = "full";
      slot.kind = Math.floor(between(0, config.PLUGS.length));
      slot.color = bag[i].color;
      slot.growAt = now + 0.15 + i * 0.035;
      slot.size.value = 0;
      slot.size.speed = 0;
      slot.stub.visible = false;
      slot.still.geometry = this.kit.stills[slot.kind];
      slot.still.material = slot.stub.material = this.kit.gummies[slot.color];
      this.rubber.fill(slot.pore, palette.plugs[slot.color]);
    });
  }

  /** 画面の点に一番近い、つまめる栓。隣の栓との間隔の reach 倍より遠ければ null */
  pick(at: Point, reach: number, rig: Rig): Slot | null {
    let nearest: Slot | null = null;
    let closest = Number.POSITIVE_INFINITY;
    for (const slot of this.slots) {
      if (!(slot.state === "full" && slot.size.value > 0.5) && slot.state !== "back") continue;
      spot.copy(slot.state === "back" ? slot.grip : slot.home);
      spot.y += 0.3;
      const middle = rig.toScreen(spot);
      spot.x += config.CELL_X;
      const beside = rig.toScreen(spot);
      const gap = Math.hypot(middle.x - at.x, middle.y - at.y);
      if (gap < closest && gap < Math.hypot(beside.x - middle.x, beside.y - middle.y) * reach) {
        nearest = slot;
        closest = gap;
      }
    }
    return nearest;
  }

  /** 止まっている栓と切れ端を、揺れるゴムに乗せる。hot は、マウスが乗っている栓 */
  settle(now: number, dt: number, hot: Slot | null) {
    for (const slot of this.slots) {
      const grown = slot.state === "full" && now >= slot.growAt;
      slot.still.visible = grown;
      slot.stub.visible = slot.state === "torn";
      if (!grown && slot.state !== "torn") continue;
      this.rubber.mouth(slot.pore, mouth);
      if (slot.state === "torn") {
        slot.stub.position.copy(mouth);
        continue;
      }
      slot.size.step(slot === hot ? 1.1 : 1, dt);
      slot.still.position.copy(mouth);
      slot.still.position.y += SEAT;
      slot.still.scale.setScalar(Math.max(slot.size.value, 0.02));
    }
  }

  dispose() {
    this.scene.remove(this.rubber.mesh);
    for (const slot of this.slots) this.scene.remove(slot.still, slot.stub);
    this.rubber.dispose();
  }
}
