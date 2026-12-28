// 操作。押して引き、放して撃つ。押したままでも、押す前でも、上下左右に動かせる。
//   マウス  動かすだけで狙える。左ボタンで引く
//   指      画面のどこでも、押さえたまま動かす。2 本目の指は無視する
//   キー    WASD か矢印で狙い、Space で引く
//
// マウスを画面に閉じ込める仕組み（Pointer Lock）は使わない。左上の「← 一覧」が押せなくなるため。

import { config } from "./config";
import { approach } from "./math";
import type { Point } from "./round";

const STEER: Record<string, Point> = {
  KeyW: { x: 0, y: 1 },
  KeyS: { x: 0, y: -1 },
  KeyA: { x: -1, y: 0 },
  KeyD: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: 1 },
  ArrowDown: { x: 0, y: -1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
};

export class Controls {
  /** 今、押しているか */
  held = false;
  private pressed = false;
  private pointer = -1;
  /** 最後に見た場所と、まだ使っていない移動量（画素） */
  private last: Point | null = null;
  private readonly slid: Point = { x: 0, y: 0 };
  private readonly keys = new Set<string>();
  private readonly steering: Point = { x: 0, y: 0 };

  constructor(canvas: HTMLCanvasElement) {
    canvas.addEventListener("pointerdown", (event) => {
      if (this.held || event.button !== 0) return;
      this.pointer = event.pointerId;
      this.last = { x: event.clientX, y: event.clientY };
      canvas.setPointerCapture(this.pointer);
      this.press();
    });
    canvas.addEventListener("pointermove", (event) => {
      // 指は、押さえている 1 本だけを見る。マウスは、押していなくても狙いを動かす
      if (event.pointerType !== "mouse" && event.pointerId !== this.pointer) return;
      if (this.last !== null) {
        this.slid.x += event.clientX - this.last.x;
        this.slid.y += event.clientY - this.last.y;
      }
      this.last = { x: event.clientX, y: event.clientY };
    });
    // 外へ出て別の所から戻った時に、狙いが跳ばないようにする
    canvas.addEventListener("pointerleave", () => {
      this.last = null;
    });
    // 放した時も、割り込みで途切れた時も、ここに来る
    canvas.addEventListener("lostpointercapture", (event) => {
      if (event.pointerId !== this.pointer) return;
      this.pointer = -1;
      this.held = false;
    });
    canvas.addEventListener("contextmenu", (event) => event.preventDefault());

    window.addEventListener("keydown", (event) => {
      if (event.code in STEER) this.keys.add(event.code);
      if (event.code === "Space" && !event.repeat && !this.held) this.press();
    });
    window.addEventListener("keyup", (event) => {
      this.keys.delete(event.code);
      if (event.code === "Space" && this.pointer < 0) this.held = false;
    });
    window.addEventListener("blur", () => {
      this.keys.clear();
      if (this.pointer < 0) this.held = false;
    });
  }

  private press() {
    this.held = true;
    this.pressed = true;
  }

  /** 前に聞いた時から今までに、新しく押されたか */
  takePress(): boolean {
    const { pressed } = this;
    this.pressed = false;
    return pressed;
  }

  /** このコマで動かす長さ。x は右、y は上 */
  motion(dt: number): Point {
    const wanted = { x: 0, y: 0 };
    for (const key of this.keys) {
      wanted.x += STEER[key].x;
      wanted.y += STEER[key].y;
    }
    const long = Math.max(Math.hypot(wanted.x, wanted.y), 1);
    const blend = approach(16, dt);
    const { steering, slid } = this;
    steering.x += (wanted.x / long - steering.x) * blend;
    steering.y += (wanted.y / long - steering.y) * blend;
    const unit = config.STUDS_PER_SCREEN / Math.min(window.innerWidth, window.innerHeight);
    const moved = {
      x: steering.x * config.STEER_SPEED * dt + slid.x * unit,
      y: steering.y * config.STEER_SPEED * dt - slid.y * unit,
    };
    slid.x = slid.y = 0;
    return moved;
  }
}
