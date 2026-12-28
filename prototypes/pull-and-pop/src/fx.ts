// 抜けた・ちぎれた瞬間の粒と、手に伝わる振動。

import {
  BufferAttribute,
  BufferGeometry,
  type Camera,
  Color,
  CustomBlending,
  DynamicDrawUsage,
  InstancedMesh,
  type Material,
  Matrix4,
  Mesh,
  type Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from "three";
import { between } from "./math";
import { PLUG_ORDER } from "./plug";

const WHITE = new Color(1, 1, 1);
const DROPS = 36;
const SPARKS = 90;
const DROP_GRAVITY = 70;

interface Drop {
  at: Vector3;
  speed: Vector3;
  size: number;
  floor: number;
}

/** 平らな絵の粒。煙・輪・線を、同じ 1 枚のメッシュで描く */
interface Spark {
  kind: "puff" | "ring" | "streak";
  at: Vector3;
  speed: Vector3;
  drag: number;
  age: number;
  life: number;
  /** 大きさの、始めと終わり */
  from: number;
  to: number;
  alpha: number;
  color: Color;
}

const right = new Vector3();
const up = new Vector3();
const look = new Vector3();
const matrix = new Matrix4();
const tint = new Color();

export class Fx {
  private readonly drops: InstancedMesh;
  private readonly falling: Drop[] = [];
  private nextDrop = 0;
  private readonly sparks: Spark[] = [];
  private readonly sheet: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly corners = new Float32Array(SPARKS * 4 * 3);
  private readonly paint = new Float32Array(SPARKS * 4 * 4);
  private readonly shape = new Float32Array(SPARKS * 4 * 3);

  constructor(scene: Scene, gummy: Material) {
    this.drops = new InstancedMesh(new SphereGeometry(0.5, 14, 10), gummy, DROPS);
    this.drops.frustumCulled = false;
    this.drops.renderOrder = PLUG_ORDER;
    this.drops.castShadow = true;
    for (let i = 0; i < DROPS; i++) {
      this.falling.push({ at: new Vector3(), speed: new Vector3(), size: 0, floor: 0 });
      this.drops.setMatrixAt(i, matrix.makeScale(0, 0, 0));
      this.drops.setColorAt(i, WHITE);
    }
    scene.add(this.drops);

    const geometry = new BufferGeometry();
    const index: number[] = [];
    for (let i = 0; i < SPARKS; i++) {
      const v = i * 4;
      index.push(v, v + 1, v + 2, v, v + 2, v + 3);
    }
    geometry.setIndex(index);
    geometry.setAttribute(
      "position",
      new BufferAttribute(this.corners, 3).setUsage(DynamicDrawUsage),
    );
    geometry.setAttribute("paint", new BufferAttribute(this.paint, 4).setUsage(DynamicDrawUsage));
    geometry.setAttribute("shape", new BufferAttribute(this.shape, 3).setUsage(DynamicDrawUsage));
    const material = new ShaderMaterial({
      // 板の後、栓の前に描く。transparent にすると栓の後に回されるので、重ね方だけを指定する
      blending: CustomBlending,
      depthWrite: false,
      // 持ち上がったゴムに埋もれない
      depthTest: false,
      vertexShader: `
        attribute vec4 paint;
        attribute vec3 shape;
        varying vec4 vPaint;
        varying vec3 vShape;
        void main() {
          vPaint = paint;
          vShape = shape;
          gl_Position = projectionMatrix * viewMatrix * vec4( position, 1.0 );
        }
      `,
      // shape.z が 0 なら煙や線のぼんやりした丸、1 なら輪
      fragmentShader: `
        varying vec4 vPaint;
        varying vec3 vShape;
        void main() {
          float far = length( vShape.xy );
          float soft = pow( max( 1.0 - far, 0.0 ), 1.7 );
          float ring = smoothstep( 0.62, 0.9, far ) * smoothstep( 1.0, 0.93, far );
          gl_FragColor = vec4( vPaint.rgb, vPaint.a * mix( soft, ring, vShape.z ) );
          #include <colorspace_fragment>
        }
      `,
    });
    this.sheet = new Mesh(geometry, material);
    this.sheet.frustumCulled = false;
    this.sheet.renderOrder = PLUG_ORDER - 1;
    scene.add(this.sheet);
  }

  private splash(at: Vector3, color: Color, count: number, push: number, spread: number) {
    for (let i = 0; i < count; i++) {
      const drop = this.falling[this.nextDrop];
      const angle = between(0, 2 * Math.PI);
      const out = between(0.25, 1) * spread;
      drop.size = between(0.16, 0.42);
      drop.at.set(at.x + Math.cos(angle) * 0.3, at.y, at.z + Math.sin(angle) * 0.3);
      drop.speed.set(Math.cos(angle) * out, between(0.55, 1) * push, Math.sin(angle) * out);
      drop.floor = at.y - 0.35;
      this.drops.setColorAt(this.nextDrop, color);
      this.nextDrop = (this.nextDrop + 1) % DROPS;
    }
    if (this.drops.instanceColor !== null) this.drops.instanceColor.needsUpdate = true;
  }

  private spark(spark: Omit<Spark, "age">) {
    if (this.sparks.length >= SPARKS) this.sparks.shift();
    this.sparks.push({ ...spark, age: 0 });
  }

  /** スポッと抜けた。at は穴のふち、power は抜けた時の張り、thick は栓の太さ */
  pop(at: Vector3, color: Color, power: number, thick: number) {
    this.spark({
      kind: "ring",
      at: at.clone(),
      speed: new Vector3(0, 0.5, 0),
      drag: 0,
      life: 0.32,
      from: 0.9,
      to: 5,
      alpha: 0.95,
      color: tint.copy(color).lerp(WHITE, 0.25).clone(),
    });
    // 穴から抜ける空気
    for (let i = 0; i < 7; i++) {
      const angle = between(0, 2 * Math.PI);
      const speed = between(3, 11);
      this.spark({
        kind: "puff",
        at: at.clone(),
        speed: new Vector3(Math.cos(angle) * 0.6, 1, Math.sin(angle) * 0.6).multiplyScalar(speed),
        drag: 6,
        life: between(0.22, 0.42),
        from: 0.4,
        to: 1.5,
        alpha: 0.2,
        color: tint.copy(color).lerp(WHITE, 0.55).clone(),
      });
    }
    // 上へはじける短い線
    const streaks = Math.round(9 + 7 * power);
    for (let i = 0; i < streaks; i++) {
      const angle = between(0, 2 * Math.PI);
      const out = between(0.3, 1.4);
      this.spark({
        kind: "streak",
        at: at.clone(),
        speed: new Vector3(Math.cos(angle) * out, 1, Math.sin(angle) * out)
          .normalize()
          .multiplyScalar(between(16, 34)),
        drag: 7,
        life: between(0.16, 0.3),
        from: 0.34,
        to: 0,
        alpha: 1,
        color: tint.copy(color).lerp(WHITE, 0.45).clone(),
      });
    }
    this.splash(at, color, Math.round((5 + 5 * power) * thick), 24 + 10 * power, 9);
    navigator.vibrate?.([30, 16, 14]);
  }

  /** ちぎれた */
  tear(at: Vector3, color: Color) {
    this.splash(at, tint.copy(color).lerp(WHITE, 0.2), 7, 13, 13);
    navigator.vibrate?.([12, 14, 16]);
  }

  /** 段を 1 つ越えた */
  ridge(tension: number) {
    navigator.vibrate?.(tension > 0.7 ? 9 : tension > 0.45 ? 7 : 5);
  }

  step(dt: number, camera: Camera) {
    this.falling.forEach((drop, i) => {
      if (drop.size === 0) return;
      drop.speed.y -= DROP_GRAVITY * dt;
      drop.at.addScaledVector(drop.speed, dt);
      if (drop.speed.y < 0 && drop.at.y < drop.floor) {
        // 板に落ちたら小さく弾んで、消える
        drop.speed.set(drop.speed.x * 0.4, -drop.speed.y * 0.32, drop.speed.z * 0.4);
        drop.at.y = drop.floor;
        drop.size = drop.size * 0.6 < 0.1 ? 0 : drop.size * 0.6;
      }
      this.drops.setMatrixAt(
        i,
        matrix.makeScale(drop.size, drop.size, drop.size).setPosition(drop.at),
      );
    });
    this.drops.instanceMatrix.needsUpdate = true;

    const { sparks, corners, paint, shape } = this;
    let count = 0;
    for (let i = sparks.length - 1; i >= 0; i--) {
      sparks[i].age += dt;
      if (sparks[i].age >= sparks[i].life) sparks.splice(i, 1);
    }
    for (const spark of sparks) {
      const t = spark.age / spark.life;
      spark.speed.multiplyScalar(Math.exp(-spark.drag * dt));
      spark.at.addScaledVector(spark.speed, dt);
      // 速く広がって、ゆっくり止まる
      const size = spark.from + (spark.to - spark.from) * (1 - (1 - t) ** 2.4);
      if (spark.kind === "ring") {
        right.set(size, 0, 0);
        up.set(0, 0, -size);
      } else if (spark.kind === "puff") {
        right.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(size);
        up.setFromMatrixColumn(camera.matrixWorld, 1).multiplyScalar(size);
      } else {
        look.setFromMatrixPosition(camera.matrixWorld).sub(spark.at);
        up.copy(spark.speed).multiplyScalar(0.03 + 0.02 * (1 - t));
        right.crossVectors(up, look).setLength(size * 0.5);
      }
      const alpha = spark.alpha * (1 - t) ** (spark.kind === "ring" ? 1.3 : 0.8);
      for (let k = 0; k < 4; k++) {
        const x = k === 0 || k === 3 ? -1 : 1;
        const y = k < 2 ? -1 : 1;
        const v = count * 4 + k;
        corners[v * 3] = spark.at.x + right.x * x + up.x * y;
        corners[v * 3 + 1] = spark.at.y + right.y * x + up.y * y;
        corners[v * 3 + 2] = spark.at.z + right.z * x + up.z * y;
        spark.color.toArray(paint, v * 4);
        paint[v * 4 + 3] = alpha;
        shape[v * 3] = x;
        shape[v * 3 + 1] = y;
        shape[v * 3 + 2] = spark.kind === "ring" ? 1 : 0;
      }
      count++;
    }
    const { geometry } = this.sheet;
    geometry.setDrawRange(0, count * 6);
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.paint.needsUpdate = true;
    geometry.attributes.shape.needsUpdate = true;
  }
}
