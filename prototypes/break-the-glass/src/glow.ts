// 描いた絵の仕上げ。明るい所をにじませ、明るすぎる所の角を丸めてから画面に出す。
//
// 絵を半分ずつ縮めながらぼかし、広げながら足し合わせて、最後の 1 回で元の絵に重ねる。
// three.js に付いている UnrealBloomPass は、にじみを元の絵（1 画素を 4 点で描いた物）へ書き戻すので、
// それだけで描く時間が 2 倍以上になる。

import {
  AdditiveBlending,
  type Camera,
  HalfFloatType,
  type Scene,
  ShaderMaterial,
  type Texture,
  Vector2,
  type WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";

/** 縮める回数。多いほど、にじみが遠くまで広がる */
const STEPS = 7;
/** 広げる時に、1 段ぼけた絵を足す割合 */
const SPREAD = 0.78;
const STRENGTH = 0.6;
/** この明るさを越えた分だけにじむ。月と空はにじませない */
const THRESHOLD = 0.95;
/** 画素の数の上限。大きな画面でも重くならないように、細かさを落とす */
const MOST_PIXELS = 3e6;

function filter(fragment: string): ShaderMaterial {
  return new ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      map: { value: null },
      glow: { value: null },
      /** map の画素 1 つの大きさ */
      texel: { value: new Vector2() },
      threshold: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4( position.xy, 0.0, 1.0 );
      }
    `,
    fragmentShader: `
      uniform sampler2D map;
      uniform sampler2D glow;
      uniform vec2 texel;
      uniform float threshold;
      varying vec2 vUv;
      vec3 at( float x, float y ) {
        return texture2D( map, vUv + texel * vec2( x, y ) ).rgb;
      }
      void main() {
        ${fragment}
      }
    `,
  });
}

export class Glow {
  private readonly frame = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4 });
  private readonly blurs = Array.from(
    { length: STEPS },
    () => new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false }),
  );
  private readonly quad = new FullScreenQuad();

  private readonly shrink = filter(`
    vec3 color = at( 0.0, 0.0 ) * 4.0;
    color += at( 1.0, 1.0 ) + at( - 1.0, 1.0 ) + at( 1.0, - 1.0 ) + at( - 1.0, - 1.0 );
    color /= 8.0;
    float light = dot( color, vec3( 0.2126, 0.7152, 0.0722 ) );
    gl_FragColor = vec4( color * max( light - threshold, 0.0 ) / max( light, 1e-4 ), 1.0 );
  `);

  private readonly widen = filter(`
    vec3 color = at( - 1.0, 0.0 ) + at( 1.0, 0.0 ) + at( 0.0, - 1.0 ) + at( 0.0, 1.0 );
    color += 2.0 * ( at( 0.5, 0.5 ) + at( - 0.5, 0.5 ) + at( 0.5, - 0.5 ) + at( - 0.5, - 0.5 ) );
    gl_FragColor = vec4( color * ${SPREAD / 12}, 1.0 );
  `);

  private readonly finish = filter(`
    vec3 color = at( 0.0, 0.0 ) + texture2D( glow, vUv ).rgb * ${STRENGTH};
    // 赤・緑・青を別々に頭打ちにする。明るい水色は白っぽい水色に、金は黄色に寄って、光って見える
    const float KNEE = 0.7;
    vec3 over = max( color - KNEE, 0.0 ) / ( 1.0 - KNEE );
    color = min( color, KNEE ) + ( 1.0 - KNEE ) * ( 1.0 - exp( - over ) );
    gl_FragColor = vec4( color, 1.0 );
    #include <colorspace_fragment>
  `);

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly scene: Scene,
    private readonly camera: Camera,
  ) {
    this.widen.transparent = true;
    this.widen.blending = AdditiveBlending;
  }

  resize(width: number, height: number) {
    const { renderer, frame, blurs } = this;
    const fine = Math.max(Math.sqrt(MOST_PIXELS / (width * height)), 1);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2, fine));
    renderer.setSize(width, height, false);
    const { x, y } = renderer.getDrawingBufferSize(new Vector2());
    frame.setSize(x, y);
    blurs.forEach((blur, i) => {
      blur.setSize(Math.max(x >> (i + 1), 1), Math.max(y >> (i + 1), 1));
    });
  }

  private draw(material: ShaderMaterial, map: Texture, to: WebGLRenderTarget | null) {
    const { width, height } = map.image as { width: number; height: number };
    material.uniforms.map.value = map;
    material.uniforms.texel.value.set(1 / width, 1 / height);
    this.quad.material = material;
    this.renderer.setRenderTarget(to);
    this.quad.render(this.renderer);
  }

  render() {
    const { renderer, frame, blurs, shrink, widen, finish } = this;
    renderer.setRenderTarget(frame);
    renderer.render(this.scene, this.camera);

    blurs.forEach((blur, i) => {
      // 明るい所だけを取り出すのは、最初の 1 回
      shrink.uniforms.threshold.value = i === 0 ? THRESHOLD : 0;
      this.draw(shrink, i === 0 ? frame.texture : blurs[i - 1].texture, blur);
    });
    renderer.autoClear = false;
    for (let i = STEPS - 1; i > 0; i--) this.draw(widen, blurs[i].texture, blurs[i - 1]);
    renderer.autoClear = true;
    finish.uniforms.glow.value = blurs[0].texture;
    this.draw(finish, frame.texture, null);
  }
}
