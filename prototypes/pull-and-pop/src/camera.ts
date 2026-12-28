// カメラ。板を斜め上から近くで見る。引っぱっている間は、張りに合わせてその穴へ少し寄る。
// 抜けた瞬間は、短く跳ね返るだけにする（大きく揺らすと、次の栓を狙いにくい）。
//
// 画面の点と世界の点の対応は、跳ね返りを入れる前の向き（steady）で計算する。揺れがつまんだ手に伝わらない。

import { MathUtils, PerspectiveCamera, Vector3 } from "three";
import type { Layout, Pose } from "./config";
import { approach, Spring } from "./math";

const back = new Vector3();
const ray = new Vector3();

export class Rig {
  /** 画面に映すカメラ */
  readonly camera = new PerspectiveCamera();
  private readonly steady = new PerspectiveCamera();
  private goal: Pose;
  private settle = 5;
  private readonly target = new Vector3();
  private pitch = 0;
  private width = 0;
  private height = 0;
  /** 寄る場所と強さ */
  private readonly focus = new Vector3();
  private lean = 0;
  private wantLean = 0;
  /** 跳ね返り（正で後ろへ下がる）と、左右の揺れ */
  private readonly recoil = new Spring(0, 4.77, 0.57);
  private readonly twist = new Spring(0, 4.77, 0.5);
  private readonly view = { width: 1, height: 1 };

  constructor(layout: Layout) {
    this.goal = layout.title;
    this.use(layout);
  }

  /** 並びが変わった。その並びの、始める前の構えへ切り替える */
  use(layout: Layout) {
    this.goal = layout.title;
    this.target.set(...layout.title.target);
    this.pitch = layout.title.pitch;
    this.width = layout.title.width;
    this.height = layout.title.height;
    this.steady.fov = this.camera.fov = layout.fov;
  }

  resize(width: number, height: number) {
    this.steady.aspect = this.camera.aspect = width / height;
    this.view.width = width;
    this.view.height = height;
  }

  go(pose: Pose, speed: number) {
    this.goal = pose;
    this.settle = speed;
  }

  /** at へ amount の強さで寄る。at を省くと、場所は変えない */
  leanTo(amount: number, at?: Vector3) {
    if (at !== undefined) this.focus.copy(at);
    this.wantLean = amount;
  }

  kick(away: number, side: number) {
    this.recoil.speed += away * 40;
    this.twist.speed += side * 40;
  }

  step(dt: number) {
    const { goal, steady, camera, target } = this;
    const blend = approach(this.settle, dt);
    target.x += (goal.target[0] - target.x) * blend;
    target.y += (goal.target[1] - target.y) * blend;
    target.z += (goal.target[2] - target.z) * blend;
    this.pitch += (goal.pitch - this.pitch) * blend;
    this.width += (goal.width - this.width) * blend;
    this.height += (goal.height - this.height) * blend;
    this.lean += (this.wantLean - this.lean) * approach(7, dt);

    const half = Math.tan(MathUtils.degToRad(steady.fov / 2));
    const distance =
      (Math.max(this.height, this.width / steady.aspect) / (2 * half)) * (1 - 0.1 * this.lean);
    const pitch = MathUtils.degToRad(this.pitch);
    back.set(0, Math.sin(pitch), Math.cos(pitch));
    ray.copy(target).lerp(this.focus, 0.12 * this.lean);
    steady.position.copy(ray).addScaledVector(back, distance);
    steady.lookAt(ray);
    steady.near = distance * 0.2;
    steady.far = distance * 4;
    steady.updateProjectionMatrix();
    steady.updateMatrixWorld();

    // 跳ね返りは、1 回大きく動いてすぐ止まるばね
    const count = Math.ceil(dt * 240);
    for (let i = 0; i < count; i++) {
      this.recoil.step(0, dt / count);
      this.twist.step(0, dt / count);
    }
    camera.near = steady.near;
    camera.far = steady.far;
    camera.updateProjectionMatrix();
    camera.position.copy(steady.position);
    camera.quaternion.copy(steady.quaternion);
    camera.translateY(this.recoil.value * 0.25);
    camera.translateZ(this.recoil.value);
    camera.rotateZ(this.twist.value * 0.03);
  }

  /** 画面の点から、z の縦の面の上の場所へ */
  onPlane(x: number, y: number, z: number, out: Vector3): Vector3 {
    this.aim(x, y);
    const { position } = this.steady;
    return out.copy(position).addScaledVector(ray, (z - position.z) / ray.z);
  }

  /** 画面の点の先。share は、カメラから見ている所までの距離に対する割合 */
  into(x: number, y: number, share: number, out: Vector3): Vector3 {
    this.aim(x, y);
    const { position } = this.steady;
    return out.copy(position).addScaledVector(ray, position.distanceTo(this.target) * share);
  }

  private aim(x: number, y: number) {
    ray.set((x / this.view.width) * 2 - 1, 1 - (y / this.view.height) * 2, 0.5);
    ray.unproject(this.steady).sub(this.steady.position).normalize();
  }

  /** 世界の点が、画面のどこに見えるか */
  toScreen(point: Vector3): { x: number; y: number } {
    ray.copy(point).project(this.steady);
    return { x: ((ray.x + 1) / 2) * this.view.width, y: ((1 - ray.y) / 2) * this.view.height };
  }
}
