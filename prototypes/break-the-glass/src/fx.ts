// 飛んでいる弾と、割れた所の粉・きらめき・輪、手に伝わる振動。
// 画面全体を光らせる演出は入れない（1 秒に 10 回以上割れるので、強い点滅になって危ない）。

import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  type Color,
  DoubleSide,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  type Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from "three";
import { config } from "./config";
import { palette, WHITE } from "./look";
import { between } from "./math";

const MOST = 700;
const DUST = 0;
const STAR = 1;
const RING = 2;
/** 弾の後ろに引く光の線の、長さ（秒）と分け方 */
const TRAIL_SECONDS = 0.15;
const TRAIL_STEPS = 14;

/** いつもカメラを向く、平らな絵の粒 */
interface Spark {
  kind: number;
  at: Vector3;
  speed: Vector3;
  drag: number;
  gravity: number;
  age: number;
  life: number;
  /** 大きさの、始めと終わり */
  from: number;
  to: number;
  alpha: number;
  turn: number;
  spin: number;
  color: Color;
}

const here = new Vector3();
const before = new Vector3();
const side = new Vector3();

/** 奥（弾の進む向き）へ、spread 度の開きで飛び出す速さ */
function spray(spread: number, slow: number, fast: number): Vector3 {
  const away = (between(0, spread) * Math.PI) / 180;
  const around = between(0, 2 * Math.PI);
  const wide = Math.sin(away);
  return new Vector3(
    wide * Math.cos(around),
    wide * Math.sin(around),
    -Math.cos(away),
  ).multiplyScalar(between(slow, fast));
}

export class Fx {
  private readonly ball = new Mesh(
    new SphereGeometry(config.BALL_RADIUS, 32, 20),
    new MeshBasicMaterial({ color: palette.gold.clone().multiplyScalar(2.4) }),
  );
  private readonly trail: Mesh;
  private readonly trailAt = new BufferAttribute(
    new Float32Array((TRAIL_STEPS + 1) * 2 * 3),
    3,
  ).setUsage(DynamicDrawUsage);

  private readonly sparks: Spark[] = [];
  private readonly geometry = new InstancedBufferGeometry();
  /** 場所と大きさ・色と濃さ・向きと種類 */
  private readonly place = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
  private readonly tint = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
  private readonly shape = new InstancedBufferAttribute(new Float32Array(MOST * 2), 2);

  constructor(scene: Scene) {
    const { geometry, place, tint, shape, ball, trailAt } = this;
    const card = new PlaneGeometry(2, 2);
    geometry.setIndex(card.index);
    geometry.setAttribute("position", card.attributes.position);
    for (const [name, attribute] of Object.entries({ place, tint, shape })) {
      geometry.setAttribute(name, attribute.setUsage(DynamicDrawUsage));
    }
    // 最初のコマで、大きさ 0 の 1 つを描いておく（shards.ts と同じ理由）
    geometry.instanceCount = 1;
    const sheet = new Mesh(
      geometry,
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        vertexShader: `
          attribute vec4 place;
          attribute vec4 tint;
          attribute vec2 shape;
          varying vec2 vUv;
          varying vec4 vTint;
          varying float vKind;
          void main() {
            vUv = position.xy;
            vTint = tint;
            vKind = shape.y;
            float c = cos( shape.x );
            float s = sin( shape.x );
            vec4 at = viewMatrix * vec4( place.xyz, 1.0 );
            at.xy += mat2( c, s, - s, c ) * position.xy * place.w;
            gl_Position = projectionMatrix * at;
          }
        `,
        fragmentShader: `
          varying vec2 vUv;
          varying vec4 vTint;
          varying float vKind;
          void main() {
            float far = length( vUv );
            float inside = max( 1.0 - far, 0.0 );
            float shade;
            if ( vKind < 0.5 ) {
              shade = pow( inside, 1.5 );
            } else if ( vKind < 1.5 ) {
              // 十字と斜めに伸びる光
              vec2 a = abs( vUv );
              vec2 b = abs( vec2( vUv.x + vUv.y, vUv.x - vUv.y ) ) * 0.7071;
              float cross = exp( - 26.0 * min( a.x, a.y ) ) + 0.55 * exp( - 30.0 * min( b.x, b.y ) );
              shade = inside * inside * cross + 1.2 * exp( - 34.0 * far * far );
            } else {
              shade = smoothstep( 0.6, 0.92, far ) * smoothstep( 1.0, 0.94, far );
            }
            gl_FragColor = vec4( vTint.rgb, vTint.a * shade );
          }
        `,
      }),
    );
    sheet.frustumCulled = false;
    sheet.renderOrder = 2;
    scene.add(sheet);

    const index: number[] = [];
    const fade = new Float32Array((TRAIL_STEPS + 1) * 2);
    for (let step = 0; step <= TRAIL_STEPS; step++) {
      fade[step * 2] = fade[step * 2 + 1] = 1 - step / TRAIL_STEPS;
      if (step === TRAIL_STEPS) break;
      const v = step * 2;
      index.push(v, v + 1, v + 2, v + 2, v + 1, v + 3);
    }
    const ribbon = new BufferGeometry();
    ribbon.setIndex(index);
    ribbon.setAttribute("position", trailAt);
    ribbon.setAttribute("fade", new BufferAttribute(fade, 1));
    const light = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      side: DoubleSide,
      vertexShader: `
        attribute float fade;
        varying float vFade;
        void main() {
          vFade = fade;
          gl_Position = projectionMatrix * viewMatrix * vec4( position, 1.0 );
        }
      `,
      fragmentShader: `
        varying float vFade;
        void main() {
          vec3 color = mix( vec3( 1.0, 0.34, 0.05 ), vec3( 1.0, 0.86, 0.5 ), vFade );
          gl_FragColor = vec4( color, 0.8 * vFade );
        }
      `,
    });
    this.trail = new Mesh(ribbon, light);
    this.trail.frustumCulled = false;
    this.trail.renderOrder = 2;
    this.land();
    scene.add(ball, this.trail);
  }

  /** 弾を t 秒の場所に描く。path は、撃ってから t 秒後の場所を書き込む */
  fly(path: (t: number, out: Vector3) => void, t: number, camera: Vector3) {
    const { ball, trail, trailAt } = this;
    ball.visible = trail.visible = true;
    path(t, ball.position);
    before.copy(ball.position);
    before.z -= 1;
    for (let step = 0; step <= TRAIL_STEPS; step++) {
      const share = step / TRAIL_STEPS;
      path(Math.max(t - share * TRAIL_SECONDS, 0), here);
      // 進む向きとカメラの向きの、どちらにも直角な向きへ幅を付ける
      side.subVectors(before, here).cross(before.copy(camera).sub(here));
      side.setLength(config.BALL_RADIUS * 0.85 * (1 - 0.9 * share));
      trailAt.setXYZ(step * 2, here.x + side.x, here.y + side.y, here.z + side.z);
      trailAt.setXYZ(step * 2 + 1, here.x - side.x, here.y - side.y, here.z - side.z);
      before.copy(here);
    }
    trailAt.needsUpdate = true;
  }

  /** 弾を消す */
  land() {
    this.ball.visible = this.trail.visible = false;
  }

  private spark(spark: Omit<Spark, "age">) {
    if (this.sparks.length >= MOST) this.sparks.shift();
    this.sparks.push({ ...spark, age: 0 });
  }

  /** 1 枚割れた。strong は、強化ガラスと最後の 1 枚 */
  hit(at: Vector3, color: Color, energy: number, tempered: boolean, strong: boolean) {
    const bright = color.clone().lerp(WHITE, 0.65);
    const share = 0.6 + 0.4 * energy;
    for (let i = Math.round((tempered ? 12 : 7) * share); i > 0; i--) {
      this.spark({
        kind: DUST,
        at: at.clone(),
        speed: spray(62, 7, 26),
        drag: 5,
        gravity: 0,
        life: between(0.25, 0.5),
        from: 0.5,
        to: 2.6,
        alpha: 0.16,
        turn: 0,
        spin: 0,
        color: bright,
      });
    }
    const glitter = bright.clone().multiplyScalar(1.3);
    for (let i = Math.round((tempered ? 46 : 18) * share); i > 0; i--) {
      this.spark({
        kind: STAR,
        at: at.clone(),
        speed: spray(110, 10, 46),
        drag: 1.5,
        gravity: 48,
        life: between(0.3, 0.85),
        from: between(0.4, 1.05),
        to: 0,
        alpha: 1,
        turn: between(0, 2 * Math.PI),
        spin: between(-7, 7),
        color: glitter,
      });
    }
    this.spark({
      kind: RING,
      at: at.clone(),
      speed: new Vector3(),
      drag: 0,
      gravity: 0,
      life: 0.2,
      from: 0.5,
      to: 4.5,
      alpha: 0.6,
      turn: 0,
      spin: 0,
      color,
    });
    navigator.vibrate?.(strong ? [34, 12, 18] : 9);
  }

  step(dt: number) {
    const { sparks, place, tint, shape } = this;
    let count = 0;
    for (const spark of sparks) {
      spark.age += dt;
      if (spark.age >= spark.life) continue;
      sparks[count] = spark;
      const { at, speed, color } = spark;
      const t = spark.age / spark.life;
      speed.y -= spark.gravity * dt;
      speed.multiplyScalar(Math.exp(-spark.drag * dt));
      at.addScaledVector(speed, dt);
      // 輪と粉は、速く広がってゆっくり止まる。きらめきは最後に縮む
      const grown = spark.kind === STAR ? t * t : 1 - (1 - t) ** 2;
      const size = spark.from + (spark.to - spark.from) * grown;
      const alpha = spark.alpha * (spark.kind === STAR ? 1 : (1 - t) ** 1.3);
      place.setXYZW(count, at.x, at.y, at.z, size);
      tint.setXYZW(count, color.r, color.g, color.b, alpha);
      shape.setXY(count, spark.turn + spark.spin * spark.age, spark.kind);
      count++;
    }
    sparks.length = count;
    this.geometry.instanceCount = count;
    for (const attribute of [place, tint, shape]) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, count * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  }
}
