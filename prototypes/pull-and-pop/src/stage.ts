// 舞台。明るい紫の台の上に、白いゴムの板を置く。色の濃い栓だけが目立つようにする。

import {
  CanvasTexture,
  DirectionalLight,
  Mesh,
  MeshBasicMaterial,
  PCFShadowMap,
  PlaneGeometry,
  Scene,
  ShadowMaterial,
  SRGBColorSpace,
  type WebGLRenderer,
} from "three";
import { palette, studio } from "./look";
import { THICKNESS } from "./rubber";

export const FLOOR = -THICKNESS + 0.05;
/** 台の、色が変わる所の広さ */
const POOL = 110;

export class Stage {
  readonly scene = new Scene();
  /** 低い光で、ゴムの山と波に影を付ける */
  readonly key = new DirectionalLight(0xfff6ea, 2.6);

  constructor(renderer: WebGLRenderer) {
    const { scene, key } = this;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    scene.background = palette.floor;
    scene.environment = studio(renderer);
    scene.environmentIntensity = 0.6;

    key.position.set(-20, 27, -12);
    key.castShadow = true;
    key.shadow.mapSize.setScalar(2048);
    key.shadow.camera.left = -30;
    key.shadow.camera.right = 30;
    key.shadow.camera.top = 26;
    key.shadow.camera.bottom = -26;
    key.shadow.camera.near = 5;
    key.shadow.camera.far = 80;
    key.shadow.normalBias = 0.05;
    key.shadow.radius = 3;
    scene.add(key);

    // 板のまわりだけ、ふんわり明るい。縁の色は背景と同じ
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    const paint = canvas.getContext("2d") as CanvasRenderingContext2D;
    const pool = paint.createRadialGradient(128, 128, 0, 128, 128, 128);
    pool.addColorStop(0, palette.glow.getStyle());
    pool.addColorStop(0.55, palette.floor.clone().lerp(palette.glow, 0.28).getStyle());
    pool.addColorStop(1, palette.floor.getStyle());
    paint.fillStyle = pool;
    paint.fillRect(0, 0, 256, 256);
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    const floor = new Mesh(
      new PlaneGeometry(POOL, POOL),
      new MeshBasicMaterial({ map, toneMapped: false }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = FLOOR - 0.02;
    scene.add(floor);
    const shade = new Mesh(
      new PlaneGeometry(POOL, POOL),
      new ShadowMaterial({ color: 0x1c0f6e, opacity: 0.55 }),
    );
    shade.rotation.x = -Math.PI / 2;
    shade.position.y = FLOOR;
    shade.receiveShadow = true;
    scene.add(shade);
  }
}
