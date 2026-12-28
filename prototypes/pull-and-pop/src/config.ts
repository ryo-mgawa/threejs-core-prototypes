// 手触りの調整はここだけで行う。長さは栓の頭の半径がおよそ 1、時間は秒。
// 板は XZ の面に寝ていて、上が +Y、手前が +Z。

/** 栓の形 */
export interface Kind {
  /** ふちから、先の玉の一番太い所まで */
  body: number;
  /** 頭と軸の太さの倍率 */
  thick: number;
  /** 先の玉の半径 */
  bulb: number;
}

/** カメラの構え。target を中心に、width × height が必ず画面に入る所まで下がる */
export interface Pose {
  target: [x: number, y: number, z: number];
  /** 見下ろす角度（度） */
  pitch: number;
  width: number;
  height: number;
}

export interface Layout {
  /** 行ごとの穴の数（奥の行から）。1 行おきに半分ずらす */
  rows: number[];
  /** 縦の画角（度） */
  fov: number;
  title: Pose;
  play: Pose;
  result: Pose;
}

const WIDE: Layout = {
  rows: [6, 5, 6],
  fov: 32,
  title: { target: [0, 2.7, -1], pitch: 34, width: 34, height: 24.7 },
  play: { target: [0, 5.7, 0.4], pitch: 38, width: 34, height: 22.4 },
  result: { target: [0, 2.6, -13], pitch: 22, width: 34, height: 19.5 },
};

/** 縦持ちのスマホ */
const TALL: Layout = {
  rows: [4, 3, 4, 3, 4],
  fov: 40,
  title: { target: [0, 2.6, 0], pitch: 48, width: 23, height: 36 },
  play: { target: [0, 3.4, -1], pitch: 50, width: 22.6, height: 34 },
  result: { target: [0, 2.4, -18.4], pitch: 24, width: 14, height: 24 },
};

export const config = {
  /** 1 回の長さと、その前の「READY」 */
  ROUND_SECONDS: 15,
  READY_SECONDS: 1,

  LAYOUTS: { wide: WIDE, tall: TALL },
  /** 穴の間隔 */
  CELL_X: 4.2,
  CELL_Z: 4.4,

  // 頭より玉の方が大きいので、抜くと「こんなに入っていたのか」となる。太いほど、抜ける音の低音が厚い
  PLUGS: [
    { body: 3, thick: 1.1, bulb: 1.28 },
    { body: 3.3, thick: 0.98, bulb: 1.06 },
    { body: 3.7, thick: 0.88, bulb: 0.86 },
  ] satisfies Kind[],

  // 引っぱる手応え。張りは 0 でゆるみ、1 でちぎれる
  /** 栓より手がここまで先に行くと、ちぎれる。大きいほど甘い */
  TEAR_STRETCH: 3.2,
  /** 張りが 1 の時に滑り出てくる速さ。これより速く引き続けると必ずちぎれる */
  SLIP_SPEED: 5.8,
  /** 滑り始めるのに要る張りと、段を越える時に増える分 */
  GRIP_TENSION: 0.12,
  RIDGE_TENSION: 0.16,
  /** 段の間隔。1 段越えるごとに「ぬっ」と鳴って震える */
  RIDGE_LENGTH: 0.27,
  /** 先の玉がふちに掛かっている長さ（玉の半径に対する割合）と、玉が抜けるのに要る張り */
  BULB_LENGTH: 1.05,
  BULB_TENSION: 0.74,
  /** 張りが 1 の時に、ゴムの板が持ち上がる高さ */
  LIFT: 1.3,
  /** 途中で放した時に吸い戻される速さ */
  RETRACT_RATE: 9,

  /** 手の動きをならす時間。長いほど、手の震えでちぎれにくい */
  HAND_LAG_MOUSE: 0.028,
  HAND_LAG_TOUCH: 0.045,
  /** 指を 1 px 動かした時に、つまんだ頭が動く長さの上限。画面が小さいほど、指より遅れて細かく引ける */
  TOUCH_REACH: 0.045,

  /** 玉がふちを越えてから飛び出すまでの音の無い一瞬と、飛び出した時に全部が止まる長さ */
  POP_DELAY: 0.045,
  POP_FREEZE: 0.055,
  /** 前の 1 本からこの秒数以内に抜くと、抜ける音が 1 段高くなる。空くと最初の高さに戻る */
  CHAIN_SECONDS: 3,
  /**
   * 段ごとの高さ（最初の音からの半音の数）。ドレミファソラシドと上がり、最後まで行ったらそこで止まる。
   * 1 オクターブより上げると、軽くなって「スポッ」に聞こえなくなる
   */
  CHAIN_NOTES: [0, 2, 4, 5, 7, 9, 11, 12],
  /** ちぎれた時に止まる長さと、次につまめるまで */
  TEAR_FREEZE: 0.03,
  TEAR_LOCK: 0.3,
};
