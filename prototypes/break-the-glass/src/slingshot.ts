// 手前に構える Y 字のパチンコ。二股の間の真ん中（原点）を、画面の中心＝弾の通り道に合わせる。
// ゴムと弾を挟む革は、引いた長さに向かうばねで動かす。放すと勢いで行き過ぎて、ぶるぶる震えて止まる。

import {
  BoxGeometry,
  type BufferGeometry,
  type Curve,
  CylinderGeometry,
  Group,
  LineCurve3,
  type Material,
  Mesh,
  MeshStandardMaterial,
  PointLight,
  QuadraticBezierCurve3,
  type Scene,
  SphereGeometry,
  TubeGeometry,
  Vector3,
} from "three";
import { config } from "./config";
import { leatherTexture, palette, woodTexture } from "./look";
import { approach, clamp, wobble } from "./math";

const TIP = new Vector3(1.32, 0.5, 0);
const CROTCH = new Vector3(0, -1.75, 0);
const BEND = new Vector3(1.75, -1.35, 0);
const GRIP = new Vector3(0, -6, 0.5);
/** 引いていない時と、いっぱいに引いた時の、革の場所 */
const REST = new Vector3(0, -1.15, 1.2);
const DRAWN = new Vector3(0, -1.75, 3.5);
const HANDLE_RADIUS = 0.36;
const TIP_RADIUS = 0.24;
const WRAPS = 6;

const Y = new Vector3(0, 1, 0);
const from = new Vector3();
const to = new Vector3();
const along = new Vector3();

/** 曲線に沿った丸い棒。太さは start から end へ変わる */
function rod(curve: Curve<Vector3>, start: number, end: number): BufferGeometry {
  const segments = 24;
  const sides = 20;
  const geometry = new TubeGeometry(curve, segments, start, sides);
  const { position } = geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    const t = Math.floor(i / (sides + 1)) / segments;
    curve.getPointAt(t, from);
    to.fromBufferAttribute(position, i).sub(from);
    to.multiplyScalar((start + (end - start) * t) / start).add(from);
    position.setXYZ(i, to.x, to.y, to.z);
  }
  return geometry;
}

/** 弾を後ろから包む、曲がった革 */
function pouchGeometry(): BufferGeometry {
  const geometry = new BoxGeometry(1.1, 0.56, 0.1, 14, 1, 1);
  const { position } = geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i) / 0.55;
    position.setY(i, position.getY(i) * (1 - 0.42 * x * x));
    position.setZ(i, position.getZ(i) - 0.34 * x * x);
  }
  geometry.computeVertexNormals();
  return geometry;
}

export class Slingshot {
  private readonly body = new Group();
  private readonly bands: Mesh[];
  private readonly pouch: Mesh;
  private readonly ball: Mesh;
  private clock = 0;
  /** 引いた量（0 から 1）と、反動で起き上がる量 */
  private pull = 0;
  private pullSpeed = 0;
  private kick = 0;
  private kickSpeed = 0;
  private readonly tilt = { x: 0, y: 0 };
  private readonly last = new Vector3();

  constructor(scene: Scene) {
    const { body } = this;
    const wood = new MeshStandardMaterial({ map: woodTexture(), roughness: 0.72 });
    const skin = leatherTexture();
    skin.repeat.set(1, 0.5);
    const leather = new MeshStandardMaterial({
      map: skin,
      bumpMap: skin,
      bumpScale: 2,
      roughness: 0.75,
    });
    const rubber = new MeshStandardMaterial({ color: palette.band, roughness: 0.7 });
    const add = (geometry: BufferGeometry, material: Material, at?: Vector3) => {
      const mesh = new Mesh(geometry, material);
      if (at !== undefined) mesh.position.copy(at);
      body.add(mesh);
      return mesh;
    };

    add(rod(new LineCurve3(CROTCH, GRIP), HANDLE_RADIUS, HANDLE_RADIUS), wood);
    add(new SphereGeometry(0.43, 24, 16), wood, CROTCH);
    for (let wrap = 0; wrap < WRAPS; wrap++) {
      const ring = new CylinderGeometry(0.41, 0.41, 0.28, 24);
      const mesh = add(ring, leather, from.lerpVectors(CROTCH, GRIP, 0.23 + wrap * 0.071));
      mesh.quaternion.setFromUnitVectors(Y, to.subVectors(CROTCH, GRIP).normalize());
    }
    for (const side of [-1, 1]) {
      const mirror = new Vector3(side, 1, 1);
      const bend = BEND.clone().multiply(mirror);
      const tip = TIP.clone().multiply(mirror);
      add(rod(new QuadraticBezierCurve3(CROTCH, bend, tip), HANDLE_RADIUS, TIP_RADIUS), wood);
      add(new SphereGeometry(TIP_RADIUS, 20, 14), wood, tip);
      add(new CylinderGeometry(0.29, 0.3, 0.3, 24), leather, tip.setY(tip.y - 0.27));
    }
    this.bands = [0, 1].map(() => add(new CylinderGeometry(0.5, 0.5, 1, 12), rubber));
    this.pouch = add(pouchGeometry(), leather);
    this.ball = add(
      new SphereGeometry(config.BALL_RADIUS, 40, 28),
      new MeshStandardMaterial({ color: palette.gold, metalness: 0.8, roughness: 0.36 }),
    );
    // 手元の灯り。月の逆光でつぶれる木と革を、カメラの側から照らす
    const lamp = new PointLight(0xffdcb4, 84);
    lamp.position.set(1.5, 2.5, 6);
    body.add(lamp);
    scene.add(body);
  }

  /** 弾が今いる場所（パチンコの原点から） */
  muzzle(out: Vector3): Vector3 {
    out.lerpVectors(REST, DRAWN, this.pull);
    out.z -= config.BALL_RADIUS;
    return out;
  }

  load() {
    this.ball.visible = true;
  }

  /** 放した瞬間。革は前へはじけ、本体は反動で起き上がる */
  fire() {
    this.ball.visible = false;
    this.kickSpeed = 9;
  }

  /** draw は 0（引いていない）から 1（いっぱい）。strain は腕の震え（時間切れが近いほど大きい） */
  step(dt: number, aim: Vector3, draw: number, strain: number) {
    // 引く時は重く、放した時は一気に戻って震える
    const drawing = draw > this.pull;
    const stiffness = drawing ? 190 : 2600;
    const damping = drawing ? 26 : 22;
    const count = Math.ceil(dt * 240);
    for (let i = 0; i < count; i++) {
      const slice = dt / count;
      this.pullSpeed += ((draw - this.pull) * stiffness - this.pullSpeed * damping) * slice;
      this.pull += this.pullSpeed * slice;
      this.kickSpeed += (-this.kick * 260 - this.kickSpeed * 20) * slice;
      this.kick += this.kickSpeed * slice;
    }

    // 動かした向きに少し傾く
    const { body, tilt, last, pouch } = this;
    const pace = 1 / Math.max(dt, 1 / 240);
    const blend = approach(14, dt);
    tilt.x += (clamp((aim.x - last.x) * pace, -40, 40) - tilt.x) * blend;
    tilt.y += (clamp((aim.y - last.y) * pace, -40, 40) - tilt.y) * blend;
    last.copy(aim);
    this.clock += dt;
    const shakeX = wobble(this.clock * 17, 1) * strain;
    const shakeY = wobble(this.clock * 17, 7) * strain;
    body.position.set(aim.x + shakeX * 0.07, aim.y + shakeY * 0.07, aim.z);
    body.rotation.set(
      -0.052 * this.pull + this.kick * 0.5 - tilt.y * 0.004,
      0,
      -tilt.x * 0.006 + shakeX * 0.03,
    );

    pouch.position.lerpVectors(REST, DRAWN, this.pull);
    this.bands.forEach((band, i) => {
      const side = i === 0 ? -1 : 1;
      from.set(TIP.x * side, TIP.y - 0.27, 0);
      to.copy(pouch.position);
      to.x += side * 0.52;
      to.z -= 0.3;
      along.subVectors(to, from);
      const length = along.length();
      // 伸びるほど細くなる
      const thickness = 0.26 / Math.sqrt(Math.max(length, 1));
      band.scale.set(thickness, length, thickness);
      band.position.lerpVectors(from, to, 0.5);
      band.quaternion.setFromUnitVectors(Y, along.divideScalar(length));
    });
    this.muzzle(this.ball.position);
  }
}
