// 舞台。青い夜の中に浮かべて、ガラスと破片の光を主役にする。列の奥の正面に月を置く（弾はそこへ向かって飛ぶ）。
// 床の線は、弾を追う時の速さを感じさせるため。

import {
  BackSide,
  type Camera,
  CircleGeometry,
  Color,
  Group,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  type WebGLRenderer,
} from "three";
import { moonTexture, palette } from "./look";

/** 月の高さと、見かけの半径（度） */
const MOON_HEIGHT = 6.8;
const MOON_RADIUS = 6.55;
/** 床の線の、数・一番手前・間隔 */
const LINES = 25;
const FIRST_LINE = 6;
const LINE_GAP = 7;
const FAR = 40;

/** 空と月。いつも一番奥に描くので、大きさは何でもよい */
function heavens(): Group {
  const height = MathUtils.degToRad(MOON_HEIGHT);
  const toMoon = new Vector3(0, Math.sin(height), -Math.cos(height));
  const dome = new Mesh(
    new SphereGeometry(FAR, 32, 24),
    new ShaderMaterial({
      side: BackSide,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        top: { value: palette.sky },
        horizon: { value: palette.horizon },
        toMoon: { value: toMoon },
      },
      vertexShader: `
        varying vec3 vAway;
        void main() {
          vAway = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
        }
      `,
      fragmentShader: `
        uniform vec3 top;
        uniform vec3 horizon;
        uniform vec3 toMoon;
        varying vec3 vAway;
        void main() {
          vec3 away = normalize( vAway );
          vec3 color = mix( horizon, top, smoothstep( 0.0, 0.45, away.y ) );
          float halo = pow( max( dot( away, toMoon ), 0.0 ), 45.0 );
          gl_FragColor = vec4( color + halo * vec3( 0.026, 0.024, 0.045 ), 1.0 );
        }
      `,
    }),
  );
  dome.renderOrder = -3;
  const moon = new Mesh(
    new CircleGeometry(FAR * Math.tan(MathUtils.degToRad(MOON_RADIUS)), 64),
    new MeshBasicMaterial({ map: moonTexture(), depthTest: false, depthWrite: false }),
  );
  moon.position.copy(toMoon).multiplyScalar(FAR);
  moon.lookAt(0, 0, 0);
  moon.renderOrder = -2;
  return new Group().add(dome, moon);
}

/** 床と、奥へ並ぶ横線。遠いほど地平線の色へ霞む */
function ground(): Mesh {
  const floor = new Mesh(
    new PlaneGeometry(600, 700),
    new ShaderMaterial({
      depthWrite: false,
      uniforms: {
        ground: { value: palette.floor },
        line: { value: palette.line },
        horizon: { value: palette.horizon },
      },
      vertexShader: `
        varying vec3 vWorld;
        void main() {
          vWorld = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
          gl_Position = projectionMatrix * viewMatrix * vec4( vWorld, 1.0 );
        }
      `,
      fragmentShader: `
        uniform vec3 ground;
        uniform vec3 line;
        uniform vec3 horizon;
        varying vec3 vWorld;
        const float FIRST = ${FIRST_LINE.toFixed(1)};
        const float GAP = ${LINE_GAP.toFixed(1)};
        const float WIDTH = 0.1;
        void main() {
          // 画素より細くなる遠くの線は、その分だけ薄くする。途切れて破線に見えるのを防ぐ
          float pixel = fwidth( vWorld.z );
          float which = clamp( floor( ( FIRST - vWorld.z ) / GAP + 0.5 ), 0.0, ${LINES - 1}.0 );
          float away = abs( vWorld.z - ( FIRST - which * GAP ) );
          float drawn = clamp( ( ( WIDTH + pixel ) * 0.5 - away ) / pixel, 0.0, min( WIDTH / pixel, 1.0 ) );
          drawn *= smoothstep( 22.0, 21.8, abs( vWorld.x ) );
          float far = distance( cameraPosition, vWorld ) * 0.0044;
          vec3 color = mix( ground, line, drawn * 0.62 );
          gl_FragColor = vec4( mix( horizon, color, exp( - far * far ) ), 1.0 );
        }
      `,
    }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.z = -220;
  floor.renderOrder = -1;
  return floor;
}

export class Stage {
  readonly scene = new Scene();
  private readonly sky = heavens();

  constructor(renderer: WebGLRenderer) {
    const { scene, sky } = this;
    scene.add(sky, ground());

    // 木・革・金に映り込む光。月の逆光でつぶれないように、カメラの後ろに暖かい灯りを足す
    const room = new Scene().add(heavens());
    const lamp = new Mesh(
      new PlaneGeometry(26, 16),
      new MeshBasicMaterial({ color: new Color(5, 3.6, 2.5) }),
    );
    lamp.position.set(12, 16, 26);
    lamp.lookAt(0, 0, 0);
    room.add(lamp);
    const generator = new PMREMGenerator(renderer);
    scene.environment = generator.fromScene(room, 0.02).texture;
    scene.environmentIntensity = 0.28;
    generator.dispose();
  }

  /** 月は、どこまで進んでも同じ大きさに見える */
  step(camera: Camera) {
    this.sky.position.copy(camera.position);
  }
}
