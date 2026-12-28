// 穴から離れた栓の動き。
//   hand  抜けたばかり。つまんだ頭は手に付いたままで、体が縮んで、先の玉がぶらぶら揺れる
//   fly   放した。画面の上の数字へ飛んで、小さくなって消える
//   torn  ちぎれた上側。はじけ飛んで落ちる

import { Matrix4, Quaternion, Vector3 } from "three";
import { approach, between, clamp, Spring } from "./math";
import type { Plug } from "./plug";

const FLY_SECONDS = 0.4;
const TORN_SECONDS = 0.75;
const GRAVITY = 95;
const STEP = 1 / 240;

const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);
const right = new Vector3();
const back = new Vector3();
const basis = new Matrix4();
const roll = new Quaternion();

export class Loose {
  mode: "hand" | "fly" | "torn" = "hand";
  /** 頭の付け根の場所と速さ */
  readonly at: Vector3;
  private readonly speed = new Vector3();
  /** 頭の向き */
  private readonly up: Vector3;
  private age = 0;
  /** 体の伸びと、先の玉の振れ */
  private readonly stretch: Spring;
  private readonly bendX = new Spring(0, 4.6, 0.11);
  private readonly bendZ = new Spring(0, 4.6, 0.11);
  /** 張りが消えて、手が上へ跳ねる分 */
  private readonly hop = new Spring(0, 4, 0.42);
  private cut = Number.POSITIVE_INFINITY;
  private spin = 0;
  private turned = 0;
  private readonly from = new Vector3();
  private readonly target = new Vector3();

  constructor(
    readonly plug: Plug,
    at: Vector3,
    up: Vector3,
    stretch: number,
  ) {
    this.at = at.clone();
    this.up = up.clone();
    this.stretch = new Spring(stretch, 7.5, 0.13);
  }

  /** 抜けた。power は抜けた時の張り */
  static pop(plug: Plug, at: Vector3, up: Vector3, stretch: number, power: number): Loose {
    const loose = new Loose(plug, at, up, stretch);
    loose.hop.speed = 34 + 26 * power;
    loose.bendX.speed = between(42, 62) * (Math.random() < 0.5 ? -1 : 1) - up.x * 30;
    loose.bendZ.speed = between(-14, 14) - up.z * 30;
    return loose;
  }

  /** ちぎれた。cut は切れた材料の場所 */
  static tear(plug: Plug, at: Vector3, up: Vector3, stretch: number, cut: number): Loose {
    const loose = new Loose(plug, at, up, stretch);
    loose.mode = "torn";
    loose.cut = cut;
    loose.speed.copy(up).multiplyScalar(20);
    loose.speed.x += between(-9, 9);
    loose.speed.y += 6;
    loose.speed.z += between(2, 8);
    loose.spin = between(7, 12) * (Math.random() < 0.5 ? -1 : 1);
    return loose;
  }

  /** 手に付いている間、毎コマ、手の場所を渡す */
  follow(hand: Vector3, dt: number) {
    if (dt > 0) {
      // 手が動いた向きと逆へ、先の玉が置いていかれる
      const x = (hand.x - this.at.x) / dt;
      const z = (hand.z - this.at.z) / dt;
      this.bendX.speed -= (x - this.speed.x) * 0.55;
      this.bendZ.speed -= (z - this.speed.z) * 0.55;
      this.speed.set(x, 0, z);
    }
    this.at.copy(hand);
  }

  /** 画面の上の数字へ飛ばす */
  send(target: Vector3) {
    this.mode = "fly";
    this.age = 0;
    this.from.copy(this.at).addScaledVector(this.up, this.hop.value);
    this.at.copy(this.from);
    this.hop.value = 0;
    this.hop.speed = 0;
    this.target.copy(target);
    this.spin = between(3, 6) * (Math.random() < 0.5 ? -1 : 1);
  }

  /** 動き終わったら true */
  step(dt: number): boolean {
    this.age += dt;
    const count = Math.ceil(dt / STEP - 1e-6);
    for (let i = 0; i < count; i++) {
      const h = dt / count;
      this.stretch.step(1, h);
      this.bendX.step(0, h);
      this.bendZ.step(0, h);
      this.hop.step(0, h);
    }
    this.stretch.value = clamp(this.stretch.value, 0.62, 2.4);
    const swing = Math.hypot(this.bendX.value, this.bendZ.value);
    const limit = this.plug.kind.body * 0.45;
    if (swing > limit) {
      this.bendX.value *= limit / swing;
      this.bendZ.value *= limit / swing;
    }

    let size = 1;
    let done = false;
    if (this.mode === "hand") {
      this.up.lerp(Y, approach(9, dt)).normalize();
    } else if (this.mode === "fly") {
      const t = Math.min(this.age / FLY_SECONDS, 1);
      // 少し沈んでから、吸い込まれるように速くなる
      this.at.lerpVectors(this.from, this.target, t * t * (1.6 * t - 0.6));
      size = 1 - 0.72 * t * t;
      done = t >= 1;
    } else {
      this.speed.y -= GRAVITY * dt;
      this.at.addScaledVector(this.speed, dt);
      size = clamp((TORN_SECONDS - this.age) / 0.2, 0.05, 1);
      done = this.age >= TORN_SECONDS;
    }
    this.turned += this.spin * dt;

    const { mesh } = this.plug;
    this.plug.loose(this.stretch.value, this.bendX.value, this.bendZ.value, this.cut);
    right.crossVectors(this.up, Z).normalize();
    back.crossVectors(right, this.up);
    mesh.quaternion.setFromRotationMatrix(basis.makeBasis(right, this.up, back));
    mesh.quaternion.multiply(roll.setFromAxisAngle(Z, this.turned));
    mesh.position.copy(this.at).addScaledVector(this.up, this.hop.value);
    mesh.scale.setScalar(size);
    return done;
  }
}
