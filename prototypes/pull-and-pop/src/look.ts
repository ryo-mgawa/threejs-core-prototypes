// 色と質感。どの面にも、同じ窓の光が映り込む。

import {
  BackSide,
  Color,
  type DirectionalLight,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  SphereGeometry,
  type Texture,
  Vector2,
  type WebGLRenderer,
} from "three";

export const palette = {
  /** ゴムの板と、穴の奥 */
  rubber: new Color("rgb(232, 229, 250)"),
  deep: new Color("rgb(34, 20, 84)"),
  /** 台と、板のまわりの明るい所 */
  floor: new Color("rgb(94, 78, 214)"),
  glow: new Color("rgb(168, 152, 255)"),
  plugs: [
    new Color("rgb(255, 38, 62)"),
    new Color("rgb(22, 190, 84)"),
    new Color("rgb(24, 104, 255)"),
    new Color("rgb(142, 56, 255)"),
    new Color("rgb(255, 58, 164)"),
  ],
};

/** 撮影用の照明の部屋。映り込みと、影の中の明るさになる */
export function studio(renderer: WebGLRenderer): Texture {
  const room = new Scene();
  const dome = new Mesh(
    new SphereGeometry(50, 24, 12),
    new MeshBasicMaterial({ color: new Color(0.62, 0.58, 0.9), side: BackSide }),
  );
  room.add(dome);
  // 白いゴムの照り返し
  const ground = new Mesh(
    new PlaneGeometry(90, 90),
    new MeshBasicMaterial({ color: new Color(0.86, 0.83, 1) }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -8;
  room.add(ground);

  const lamp = (x: number, y: number, z: number, width: number, height: number, power: number) => {
    const panel = new Mesh(
      new PlaneGeometry(width, height),
      new MeshBasicMaterial({ color: new Color(power, power, power * 0.98) }),
    );
    panel.position.set(x, y, z);
    panel.lookAt(0, 0, 0);
    room.add(panel);
  };
  // 左上の大きな窓、奥の細長い光、右手前の弱い光
  lamp(-16, 24, -10, 17, 15, 11);
  lamp(14, 15, -26, 30, 5, 5);
  lamp(26, 10, 12, 8, 14, 1.6);

  const generator = new PMREMGenerator(renderer);
  const { texture } = generator.fromScene(room, 0.02);
  generator.dispose();
  room.traverse((item) => {
    if (item instanceof Mesh) {
      item.geometry.dispose();
      item.material.dispose();
    }
  });
  return texture;
}

/**
 * 光が染み込んで反対側へ抜ける感じを足す。passed は光と反対の面、edge は薄く見える縁の明るさ。
 * 本当に透かす（transmission）と、穴の中の暗さが見えて濁るうえに重い
 */
function translucent(
  material: MeshPhysicalMaterial,
  key: DirectionalLight,
  passed: number,
  edge: number,
): MeshPhysicalMaterial {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.keyLight = { value: key.position };
    shader.uniforms.glow = { value: new Vector2(passed, edge) };
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 keyLight;\nuniform vec2 glow;")
      .replace(
        "#include <emissivemap_fragment>",
        `
        // 輪郭の画素では向きが行き過ぎて、裏側の映り込みが点々と出る。必ず手前を向かせる
        vec3 viewer = normalize( vViewPosition );
        normal = normalize( normal + viewer * max( 0.22 - dot( normal, viewer ), 0.0 ) );
        clearcoatNormal = normal;
        vec3 toKey = normalize( ( viewMatrix * vec4( keyLight, 0.0 ) ).xyz );
        float passed = pow( saturate( 0.5 - 0.5 * dot( normal, toKey ) ), 1.6 );
        float edge = pow( 1.0 - dot( normal, viewer ), 2.4 );
        totalEmissiveRadiance += diffuseColor.rgb * ( glow.x * passed + glow.y * edge );
        `,
      );
  };
  return material;
}

export function rubberMaterial(key: DirectionalLight): MeshPhysicalMaterial {
  const material = new MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.48,
    clearcoat: 0.35,
    clearcoatRoughness: 0.32,
  });
  return translucent(material, key, 0.55, 0.05);
}

/** グミ。光の来る側に鋭い照りが出て、反対側が内側から明るい。color が null なら、頂点の色を使う */
export function gummyMaterial(color: Color | null, key: DirectionalLight): MeshPhysicalMaterial {
  const material = new MeshPhysicalMaterial({
    color: color ?? new Color(1, 1, 1),
    vertexColors: color === null,
    roughness: 0.3,
    clearcoat: 1,
    clearcoatRoughness: 0.06,
  });
  return translucent(material, key, 1, 0.3);
}
