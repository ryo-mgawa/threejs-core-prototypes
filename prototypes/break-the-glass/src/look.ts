// 色と、実行時に描く絵（月・木・革）。夜の青の中で、ガラスだけが光る。

import { CanvasTexture, Color, RepeatWrapping, SRGBColorSpace } from "three";
import { config } from "./config";
import { between, clamp, mix, smooth } from "./math";
import { isTempered } from "./round";

export const palette = {
  /** 空の上の方と、地平線。床は遠いほど地平線の色へ霞む */
  sky: new Color("rgb(50, 70, 184)"),
  horizon: new Color("rgb(63, 84, 193)"),
  floor: new Color("rgb(0, 0, 50)"),
  line: new Color("rgb(96, 120, 255)"),
  /** ガラスの列の手前・真ん中・奥と、強化ガラス */
  near: new Color("rgb(86, 226, 255)"),
  middle: new Color("rgb(128, 124, 255)"),
  far: new Color("rgb(255, 104, 196)"),
  tempered: new Color("rgb(255, 206, 92)"),
  /** 弾とゴム */
  gold: new Color("rgb(255, 196, 74)"),
  band: new Color("rgb(244, 30, 28)"),
};

export const WHITE = new Color(1, 1, 1);

/** 列の index 番目（0 から）のガラスの色 */
export function paneColor(index: number): Color {
  if (isTempered(index)) return palette.tempered;
  const depth = (index / (config.PANES - 1)) * 2;
  return depth < 1
    ? palette.near.clone().lerp(palette.middle, depth)
    : palette.middle.clone().lerp(palette.far, depth - 1);
}

function paint(size: number, draw: (pen: CanvasRenderingContext2D) => void): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  draw(canvas.getContext("2d") as CanvasRenderingContext2D);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

/** 0 から 1 の、もやもやした模様 */
function cloud(x: number, y: number): number {
  const dot = (ix: number, iy: number) => {
    const wild = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453;
    return wild - Math.floor(wild);
  };
  let sum = 0;
  let size = 0.5;
  for (let octave = 0; octave < 6; octave++) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const u = smooth(0, 1, x - ix);
    const v = smooth(0, 1, y - iy);
    const top = mix(dot(ix, iy), dot(ix + 1, iy), u);
    const bottom = mix(dot(ix, iy + 1), dot(ix + 1, iy + 1), u);
    sum += size * mix(top, bottom, v);
    size /= 2;
    // 目がそろって格子に見えないように、少しずらしながら細かくする
    x = x * 2.03 + 7.1;
    y = y * 2.03 + 3.7;
  }
  return sum;
}

/** 月の暗い海。本物の並びに合わせた場所と半径（月の半径を 1 とする） */
const SEAS = [
  [-0.3, -0.42, 0.33],
  [-0.64, -0.12, 0.32],
  [0.22, -0.42, 0.2],
  [0.38, -0.14, 0.23],
  [0.72, -0.3, 0.12],
  [0.62, 0.1, 0.15],
  [0.44, 0.24, 0.1],
  [0.02, -0.2, 0.1],
  [-0.22, 0.34, 0.22],
  [-0.52, 0.4, 0.13],
];
/** まわりへ明るい筋が散る、目立つクレーター */
const CRATERS = [
  [-0.1, 0.7, 0.16],
  [-0.33, -0.12, 0.09],
  [-0.62, -0.13, 0.06],
];

export function moonTexture(): CanvasTexture {
  const size = 320;
  return paint(size, (pen) => {
    const image = pen.createImageData(size, size);
    for (let row = 0; row < size; row++) {
      for (let column = 0; column < size; column++) {
        const x = (column / size) * 2 - 1;
        const y = (row / size) * 2 - 1;
        const rough = cloud(x * 4 + 20, y * 4 + 5) - 0.5;
        const grain = cloud(x * 17 + 3, y * 17 + 40) - 0.5;
        // 丸い海の縁を、ざらつきでいびつにする
        let sea = 0;
        for (const [seaX, seaY, radius] of SEAS) {
          const out = Math.hypot(x - seaX, y - seaY) / radius + rough * 1.5;
          sea = Math.max(sea, 1 - smooth(0.7, 1.15, out));
        }
        let ray = 0;
        for (const [craterX, craterY, radius] of CRATERS) {
          ray += Math.exp(-(Math.hypot(x - craterX, y - craterY) + grain * 0.1) / radius);
        }
        const edge = smooth(0.75, 1, Math.hypot(x, y));
        const shade = 0.88 - 0.42 * sea + 0.4 * rough + 0.55 * grain + 0.4 * ray - 0.16 * edge;
        const light = clamp(shade, 0, 1);
        const at = (row * size + column) * 4;
        image.data[at] = mix(110, 240, light);
        image.data[at + 1] = mix(128, 244, light);
        image.data[at + 2] = mix(208, 255, light);
        image.data[at + 3] = 255;
      }
    }
    pen.putImageData(image, 0, 0);
  });
}

/** 木目。横（u）の向きに流れ、左右でつながる */
export function woodTexture(): CanvasTexture {
  return paint(256, (pen) => {
    pen.fillStyle = "rgb(186 98 44)";
    pen.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 150; i++) {
      const y = between(-8, 264);
      const bend = between(1, 7);
      const phase = between(0, 2 * Math.PI);
      const color = Math.random() < 0.62 ? "96 36 10" : "240 156 84";
      pen.strokeStyle = `rgb(${color} / ${between(0.08, 0.36)})`;
      pen.lineWidth = between(0.6, 3.2);
      pen.beginPath();
      for (let x = 0; x <= 256; x += 8) {
        pen.lineTo(x, y + bend * Math.sin((x / 256) * 2 * Math.PI + phase));
      }
      pen.stroke();
    }
  });
}

/** 革。細かいしぼ */
export function leatherTexture(): CanvasTexture {
  return paint(256, (pen) => {
    pen.fillStyle = "rgb(112 26 12)";
    pen.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 5200; i++) {
      const color = Math.random() < 0.55 ? "44 8 4" : "164 62 38";
      pen.fillStyle = `rgb(${color} / ${between(0.06, 0.32)})`;
      pen.beginPath();
      pen.arc(between(0, 256), between(0, 256), between(0.8, 3), 0, 2 * Math.PI);
      pen.fill();
    }
  });
}
