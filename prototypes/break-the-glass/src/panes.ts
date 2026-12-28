// ガラスの列の見た目。1 枚は、薄い面・光る縁・斜めの照り。30 枚をまとめて 1 回で描く。
//
// 面は、ほとんど透明な光る板。重なるほど濃く明るくなるので、たくさん揃っている所が目で分かる。

import {
  BoxGeometry,
  type BufferGeometry,
  DynamicDrawUsage,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  type Scene,
  ShaderMaterial,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { config } from "./config";
import { paneColor } from "./look";

const { PANES, PANE_THICKNESS } = config;
const WIDTH = config.PANE_HALF_W * 2;
const HEIGHT = config.PANE_HALF_H * 2;
const EDGE = 0.12;
const FACE = 0;
const FRAME = 1;
const SHEEN = 2;

/** 部分ごとに塗り方が違うので、どの部分かを頂点に書いておく */
function piece(geometry: BufferGeometry, part: number, x: number, y: number, z = 0) {
  geometry.translate(x, y, z);
  const { count } = geometry.attributes.position;
  geometry.setAttribute("part", new Float32BufferAttribute(Array(count).fill(part), 1));
  return geometry;
}

function paneGeometry(): BufferGeometry {
  const across = (WIDTH + EDGE) / 2;
  const up = (HEIGHT + EDGE) / 2;
  const slant = -38 * (Math.PI / 180);
  return mergeGeometries([
    piece(new PlaneGeometry(WIDTH, HEIGHT), FACE, 0, 0),
    // 左上の斜めの照り。面が見えにくい角度でも「ガラスがある」と分かる
    piece(new PlaneGeometry(0.55, 3.6).rotateZ(slant), SHEEN, -2.6, HEIGHT / 2 - 1.9, 0.08),
    piece(new PlaneGeometry(0.2, 3.6).rotateZ(slant), SHEEN, -1.7, HEIGHT / 2 - 1.9, 0.08),
    piece(new BoxGeometry(WIDTH + EDGE * 2, EDGE, PANE_THICKNESS), FRAME, 0, up),
    piece(new BoxGeometry(WIDTH + EDGE * 2, EDGE, PANE_THICKNESS), FRAME, 0, -up),
    piece(new BoxGeometry(EDGE, HEIGHT, PANE_THICKNESS), FRAME, across, 0),
    piece(new BoxGeometry(EDGE, HEIGHT, PANE_THICKNESS), FRAME, -across, 0),
  ]);
}

export class Panes {
  readonly colors = Array.from({ length: PANES }, (_, index) => paneColor(index));
  private readonly geometry = new InstancedBufferGeometry();
  /** 1 枚ごとの場所と、光っているか */
  private readonly place = new InstancedBufferAttribute(new Float32Array(PANES * 4), 4);
  private readonly tint = new InstancedBufferAttribute(new Float32Array(PANES * 3), 3);

  constructor(scene: Scene) {
    const { geometry, place, tint } = this;
    const pane = paneGeometry();
    geometry.setIndex(pane.index);
    geometry.setAttribute("position", pane.attributes.position);
    geometry.setAttribute("part", pane.attributes.part);
    geometry.setAttribute("place", place.setUsage(DynamicDrawUsage));
    geometry.setAttribute("tint", tint.setUsage(DynamicDrawUsage));
    const material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: `
        attribute float part;
        attribute vec4 place;
        attribute vec3 tint;
        varying vec4 vPaint;
        void main() {
          float lit = place.w;
          if ( part < 0.5 ) vPaint = vec4( tint * 1.6, 0.05 + 0.02 * lit );
          else if ( part < 1.5 ) vPaint = vec4( mix( tint, vec3( 1.0 ), lit ) * 1.8, 0.66 + 0.34 * lit );
          else vPaint = vec4( vec3( 1.0 ), 0.075 );
          gl_Position = projectionMatrix * viewMatrix * vec4( position + place.xyz, 1.0 );
        }
      `,
      fragmentShader: `
        varying vec4 vPaint;
        void main() {
          gl_FragColor = vPaint;
        }
      `,
    });
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    scene.add(mesh);
  }

  /** 残っているガラスを描き直す。at は index 番目の場所と光り方を書き込み、もう無ければ false を返す */
  draw(at: (index: number, out: { x: number; y: number; lit: boolean }) => boolean) {
    const { place, tint, colors } = this;
    const out = { x: 0, y: 0, lit: false };
    let count = 0;
    // 奥から順に重ねる
    for (let index = PANES - 1; index >= 0; index--) {
      if (!at(index, out)) continue;
      const z = config.FIRST_PANE_Z - index * config.PANE_SPACING;
      place.setXYZW(count, out.x, out.y, z, out.lit ? 1 : 0);
      colors[index].toArray(tint.array, count * 3);
      count++;
    }
    this.geometry.instanceCount = count;
    place.needsUpdate = true;
    tint.needsUpdate = true;
  }
}
