// カメラ。狙っている間は弾の通り道の真後ろに固定する（画面の中心に見えている物へ、そのまま当たる）。
// 撃った後は弾を少し横の上から追い、割れるたびに短く揺れる。

import { MathUtils, PerspectiveCamera, Vector3 } from "three";
import { approach, mix, wobble } from "./math";

const AIM_BACK = 8;
const AIM_FOV = 62;
const DRAWN_FOV = 55;
/** START の画面では上を向いて、題名の下にガラスとパチンコを下げる */
const TITLE_RAISE = 7.5;
const CHASE = new Vector3(2.1, 1.5, 11);
const CHASE_FOV = 66;
const RUSH_FOV = 84;
const LINGER = new Vector3(3.2, 2.2, 13);
const LINGER_FOV = 58;

const goal = new Vector3();

export class Rig {
  readonly camera = new PerspectiveCamera(AIM_FOV, 1, 0.3, 1200);
  private readonly look = new Vector3();
  private readonly position = new Vector3();
  private fov = AIM_FOV;
  /** 縦長の画面でも、パチンコと輪が横に収まるように、縦の画角を広げる倍率 */
  private tall = 1;
  private raise = TITLE_RAISE;
  private shake = 0;
  private clock = 0;

  resize(width: number, height: number, tall: number) {
    this.camera.aspect = width / height;
    this.tall = tall;
  }

  /** 狙い。draw は引いた量（0 から 1）。blend は 1 で即座に、小さいほど前の場所からゆっくり戻る */
  aim(dt: number, aim: Vector3, draw: number, blend: number, title: boolean) {
    this.raise += ((title ? TITLE_RAISE : 0) - this.raise) * approach(7, dt);
    this.position.lerp(goal.copy(aim).setZ(AIM_BACK), blend);
    goal.copy(aim).setZ(-60).y += this.raise;
    this.look.lerp(goal, blend);
    this.fov += (mix(AIM_FOV, DRAWN_FOV, draw) - this.fov) * approach(9, dt);
    this.apply(dt);
  }

  /** 弾を追う。rush は 0（撃った直後）から 1（最後の 1 枚） */
  chase(dt: number, ball: Vector3, rush: number) {
    this.position.lerp(goal.copy(ball).add(CHASE), approach(13, dt));
    goal.copy(ball).z -= 14;
    this.look.lerp(goal, approach(18, dt));
    this.fov += (mix(CHASE_FOV, RUSH_FOV, rush) - this.fov) * approach(6, dt);
    this.apply(dt);
  }

  /** 最後に割れた所の手前で止まり、ゆっくり寄る */
  linger(dt: number, focus: Vector3) {
    const blend = approach(4, dt);
    this.position.lerp(goal.copy(focus).add(LINGER), blend);
    goal.copy(focus).y -= 0.5;
    this.look.lerp(goal, blend);
    this.fov += (LINGER_FOV - this.fov) * approach(3, dt);
    this.apply(dt);
  }

  kick(amount: number) {
    this.shake = Math.min(this.shake + amount, 1);
  }

  private apply(dt: number) {
    const { camera } = this;
    camera.fov = MathUtils.radToDeg(
      2 * Math.atan(Math.tan(MathUtils.degToRad(this.fov) / 2) * this.tall),
    );
    camera.updateProjectionMatrix();
    camera.position.copy(this.position);
    camera.lookAt(this.look);

    this.shake = Math.max(this.shake - 3.2 * dt, 0);
    this.clock += dt * 55;
    const amount = this.shake * this.shake;
    camera.translateX(wobble(this.clock, 3) * amount * 0.4);
    camera.translateY(wobble(this.clock, 9) * amount * 0.4);
    camera.rotateX(wobble(this.clock, 15) * amount * 0.017);
    camera.rotateY(wobble(this.clock, 21) * amount * 0.017);
    camera.rotateZ(wobble(this.clock, 27) * amount * 0.028);
    camera.updateMatrixWorld();
  }
}
