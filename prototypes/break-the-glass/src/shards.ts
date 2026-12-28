// 破片の動きと見た目。形は割れ方（fracture.ts）の多角形を、そのまま厚みのある板にする。
//
// 飛び方は当たった所からの距離で決まる：
//   近い破片  弾に押されて奥へ速く飛び、強く回る。一部は手前へはね返る。白く濁る（細かいヒビだらけなので）
//   遠い破片  ヒビが届くまでその場に残り、ゆっくり傾きながら落ちる
//
// 角の数は破片ごとに違うが、どれも角が 8 個の板として、まとめて 1 回で描く。足りない角は、最後の角に重ねる。

import {
  BufferAttribute,
  type Color,
  CustomBlending,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  type Scene,
  ShaderMaterial,
  Vector3,
} from "three";
import { config } from "./config";
import type { Shard } from "./fracture";
import { WHITE } from "./look";
import { between, clamp } from "./math";

const MOST = 1500;
const CORNERS = 8;
const GRAVITY = 95;
/** ヒビが走る速さ */
const CRACK_SPEED = 95;
/** 割れた瞬間に、破片どうしの間にあける隙間。ヒビとして見える */
const CRACK_GAP = 0.07;
const FLOOR = 0.12;
/** 光を拾って光る破片の割合。月の逆光では、照らされるだけの破片は暗く沈む */
const GLINTS = 0.42;
/** カメラのすぐ前まで来た破片は、画面を覆ってしまうので消す */
const TOO_CLOSE = 4.5;
const FADE_SECONDS = 0.22;

interface Body {
  /** 角の場所（重心から）を CORNERS 個 */
  ends: Float32Array;
  at: Vector3;
  speed: Vector3;
  axis: Vector3;
  angle: number;
  spin: number;
  /** ヒビが届いて動き出すまでの残り */
  wait: number;
  life: number;
  landed: boolean;
  area: number;
  color: Color;
  alpha: number;
  glint: boolean;
}

/** 角が 8 個の板。position は、x が角の番号、y が割れ口の面なら 1、z が表（1）か裏（-1） */
function plateGeometry(): InstancedBufferGeometry {
  const points: number[] = [];
  const index: number[] = [];
  for (const side of [1, -1]) {
    const first = points.length / 3;
    for (let corner = 0; corner < CORNERS; corner++) points.push(corner, 0, side);
    for (let corner = 2; corner < CORNERS; corner++) {
      const [b, c] = side > 0 ? [corner - 1, corner] : [corner, corner - 1];
      index.push(first, first + b, first + c);
    }
  }
  // 割れ口。x の小数が .5 なら、次の角
  for (let corner = 0; corner < CORNERS; corner++) {
    const first = points.length / 3;
    points.push(corner, 1, 1, corner, 1, -1, corner + 0.5, 1, 1, corner + 0.5, 1, -1);
    index.push(first, first + 1, first + 2, first + 2, first + 1, first + 3);
  }
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(points), 3));
  geometry.setIndex(index);
  return geometry;
}

const out = new Vector3();

export class Shards {
  private readonly bodies: Body[] = [];
  private readonly geometry = plateGeometry();
  private readonly ends = new InstancedBufferAttribute(new Float32Array(MOST * CORNERS * 2), 16);
  private readonly place = new InstancedBufferAttribute(new Float32Array(MOST * 3), 3);
  /** 向き（四元数） */
  private readonly turn = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
  private readonly tint = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
  /** 光るかと、消えずに残っている割合 */
  private readonly state = new InstancedBufferAttribute(new Float32Array(MOST * 2), 2);

  /** onLand は、破片が床に落ちた時に呼ばれる */
  constructor(
    scene: Scene,
    private readonly onLand: (area: number) => void,
  ) {
    const { geometry, ends, place, turn, tint, state } = this;
    for (const [name, attribute] of Object.entries({ ends, place, turn, tint, state })) {
      geometry.setAttribute(name, attribute.setUsage(DynamicDrawUsage));
    }
    // 最初のコマで、大きさ 0 の 1 枚を描いておく。割れた瞬間に、絵の準備で引っかからない
    geometry.instanceCount = 1;
    const material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
      uniforms: { thick: { value: config.PANE_THICKNESS / 2 } },
      vertexShader: `
        attribute mat4 ends;
        attribute vec3 place;
        attribute vec4 turn;
        attribute vec4 tint;
        attribute vec2 state;
        uniform float thick;
        varying vec3 vNormal;
        varying vec3 vWorld;
        varying vec3 vTint;
        varying float vAlpha;
        varying float vCut;
        varying vec2 vState;
        vec2 corner( int i ) {
          vec4 pair = ends[ ( i / 2 ) % 4 ];
          return i % 2 == 0 ? pair.xy : pair.zw;
        }
        vec3 rotate( vec3 v ) {
          return v + 2.0 * cross( turn.xyz, cross( turn.xyz, v ) + turn.w * v );
        }
        void main() {
          int i = int( position.x );
          vec2 here = corner( i );
          vec3 facing = vec3( 0.0, 0.0, position.z );
          if ( position.y > 0.5 ) {
            vec2 next = corner( ( i + 1 ) % 8 );
            vec2 along = next - here;
            facing = vec3( along.y, - along.x, 0.0 ) / max( length( along ), 1e-5 );
            if ( fract( position.x ) > 0.25 ) here = next;
          }
          vNormal = rotate( facing );
          vWorld = place + rotate( vec3( here, position.z * thick ) );
          vTint = tint.rgb;
          vAlpha = tint.a;
          vCut = position.y;
          vState = state;
          gl_Position = projectionMatrix * viewMatrix * vec4( vWorld, 1.0 );
        }
      `,
      fragmentShader: `
        varying vec3 vNormal;
        varying vec3 vWorld;
        varying vec3 vTint;
        varying float vAlpha;
        varying float vCut;
        varying vec2 vState;
        void main() {
          vec3 normal = normalize( vNormal );
          vec3 eye = normalize( cameraPosition - vWorld );
          vec3 bounce = reflect( - eye, normal );
          float glint = vState.x;
          float fade = vState.y;
          // 夜空の映り込みと、手前の上にある灯りの照り。回るたびに一瞬光る
          float sky = smoothstep( -0.4, 0.8, bounce.y );
          float flash = pow( max( dot( bounce, normalize( vec3( 0.35, 0.55, 0.76 ) ) ), 0.0 ), 26.0 );
          float rim = pow( 1.0 - abs( dot( normal, eye ) ), 3.0 );
          vec3 body = pow( vTint, vec3( 1.35 ) ) * mix( 0.4 + 0.5 * sky, 1.35 + 0.5 * sky, glint );
          float alpha = vAlpha;
          // 割れ口は光を集めて明るい
          body = mix( body, vTint * ( 0.8 + 0.85 * sky ) + 0.06, vCut );
          alpha = mix( alpha, 0.45 + 0.5 * alpha, vCut );
          // 照りは、透け具合に関係なく上に足す
          vec3 shine = mix( vTint, vec3( 1.0 ), 0.3 ) * ( 0.75 * flash + ( 0.1 + 0.3 * sky ) * rim );
          gl_FragColor = vec4( body * alpha + shine, alpha ) * fade;
        }
      `,
    });
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    scene.add(mesh);
  }

  /** center はガラスの中心、energy は弾の勢い（1 が発射した時）、life は動き出してから消えるまでの秒数 */
  burst(
    center: Vector3,
    shards: Shard[],
    color: Color,
    energy: number,
    tempered: boolean,
    life: number,
  ) {
    const push = Math.sqrt(energy);
    const stray = tempered ? 4 : 1.5;
    for (const shard of shards) {
      const near = Math.exp(-shard.distance / 1.5);
      let alpha = tempered ? 0.6 : Math.min(0.24 + near * 0.8, 0.88);
      // 当たった所のすぐ周りまで光らせると、中心が白く飛んで次のガラスが見えなくなる
      const glint = near < 0.42 && Math.random() < GLINTS;
      if (glint) alpha = tempered ? 0.6 : Math.min(alpha, 0.7);

      const ends = new Float32Array(CORNERS * 2);
      const last = shard.outline.length - 2;
      for (let i = 0; i < CORNERS * 2; i += 2) {
        ends[i] = shard.outline[Math.min(i, last)];
        ends[i + 1] = shard.outline[Math.min(i, last) + 1];
      }

      const outward = (tempered ? 4 + 24 * near : 7 + 27 * near) * between(0.7, 1.3);
      let forward = (tempered ? 3 + 40 * near : 3 + 62 * near) * between(0.6, 1.2);
      // 当たった所の近くは、一部が弾の来た向きへはね返る
      if (near > 0.3 && Math.random() < 0.28) forward = -between(10, 26);
      out.set(shard.outX, shard.outY, 0);
      const speed = out.clone().multiplyScalar(outward);
      speed.y += between(0, 7);
      speed.z -= forward;
      speed.multiplyScalar(push);
      speed.x += between(-stray, stray);
      speed.y += between(-stray, stray);
      speed.z += between(-stray, stray);

      this.bodies.push({
        ends,
        at: new Vector3(shard.x, shard.y, 0).add(center).addScaledVector(out, CRACK_GAP),
        speed,
        // 弾に押された側から奥へ倒れる向きに回る
        axis: new Vector3(shard.outY, -shard.outX, 0)
          .add(out.set(between(-0.35, 0.35), between(-0.35, 0.35), between(-0.35, 0.35)))
          .normalize(),
        angle: 0,
        spin: (1.2 + 20 * near) * between(0.6, 1.4) * push,
        wait: (shard.distance / CRACK_SPEED) * between(0.9, 1.5),
        life: life * between(0.8, 1.2),
        landed: false,
        area: shard.area,
        color: color
          .clone()
          .lerp(WHITE, Math.min(0.05 + near * 1.2, 1))
          .multiplyScalar(between(0.8, 1.2)),
        alpha,
        glint,
      });
    }
  }

  /** cameraZ はカメラの奥行き。そこを過ぎた破片は見えないので片付ける */
  step(dt: number, cameraZ: number) {
    const drag = 1 - 0.5 * dt;
    let kept = 0;
    for (const body of this.bodies) {
      const { at, speed } = body;
      if (body.wait > 0) {
        body.wait -= dt;
      } else {
        body.life -= dt;
        speed.y -= GRAVITY * dt;
        speed.multiplyScalar(drag);
        at.addScaledVector(speed, dt);
        if (at.y < FLOOR && speed.y < 0) {
          at.y = FLOOR;
          speed.set(speed.x * 0.55, speed.y * -0.24, speed.z * 0.55);
          body.spin *= 0.45;
          if (!body.landed) {
            body.landed = true;
            this.onLand(body.area);
          }
        }
        body.angle += body.spin * dt;
      }
      if (body.life > 0 && at.z < cameraZ - TOO_CLOSE) this.bodies[kept++] = body;
    }
    this.bodies.length = kept;
    this.draw();
  }

  private draw() {
    const { bodies, ends, place, turn, tint, state } = this;
    // 透けるので、奥から順に重ねる
    bodies.sort((a, b) => a.at.z - b.at.z);
    const count = Math.min(bodies.length, MOST);
    for (let i = 0; i < count; i++) {
      const body = bodies[bodies.length - count + i];
      const { at, axis, color } = body;
      const half = Math.sin(body.angle / 2);
      ends.array.set(body.ends, i * CORNERS * 2);
      place.setXYZ(i, at.x, at.y, at.z);
      turn.setXYZW(i, axis.x * half, axis.y * half, axis.z * half, Math.cos(body.angle / 2));
      tint.setXYZW(i, color.r, color.g, color.b, body.alpha);
      state.setXY(i, body.glint ? 1 : 0, clamp(body.life / FADE_SECONDS, 0, 1));
    }
    this.geometry.instanceCount = count;
    for (const attribute of [ends, place, turn, tint, state]) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, count * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  }
}
