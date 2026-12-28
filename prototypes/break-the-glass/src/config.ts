// 手触りの調整はここだけで行う。数字は Roblox 版と同じで、長さの単位は studs、時間は秒。
// 奥行きは -Z が奥。ガラスは XY の面で動き、奥行きには動かない。

export const config = {
  // ガラスの列
  PANES: 30,
  PANE_HALF_W: 3.9,
  PANE_HALF_H: 3.4,
  PANE_THICKNESS: 0.26,
  FIRST_PANE_Z: -17,
  PANE_SPACING: 2.6,
  /** この枚数ごとに、粉々に砕ける強化ガラスを挟む（連続音の中の節目になる） */
  TEMPERED_EVERY: 10,

  // ガラスの動きは、列全体が波打つ振り（SWING）と、列のまわりに開いて回るらせん（SPIRAL）の足し算
  CENTER_Y: 12,
  SWING_X: 6.4,
  SWING_Y: 3.3,
  SPIRAL_X: 5.6,
  SPIRAL_Y: 3.9,
  /** らせんが閉じて一直線になり、また開くまでの速さ。小さいほど「最大の瞬間」が短くなる */
  GATHER_SECONDS: 0.52,
  /** 揃った瞬間にも残す、1 枚ごとの位置のばらつき。大きいほど当たる場所が散り、割れ方が変わる */
  JITTER_X: 1.1,
  JITTER_Y: 0.9,

  /** 狙いの制限時間と、全枚が一直線に揃う瞬間が来る範囲 */
  AIM_SECONDS: 10,
  PERFECT_EARLIEST: 2.6,
  PERFECT_LATEST: 9.2,
  /** これより短い引きは「押し間違い」として取り消す */
  MIN_DRAW_SECONDS: 0.35,

  /** パチンコが動ける範囲 */
  AIM_X: 11,
  AIM_Y: 6.6,
  /** 画面の短い方いっぱいに動かした時に進む長さと、キーで動かす速さ */
  STUDS_PER_SCREEN: 26,
  STEER_SPEED: 17,

  // 弾
  BALL_RADIUS: 0.55,
  /** 1 枚割るごとに残る勢い（速さの比）。勢いが落ちるほどヒビは少なく、破片は大きくなる */
  SPEED_KEPT_PER_BREAK: 0.985,
  /** 放してから 1 枚目に当たるまで */
  LAUNCH_SECONDS: 0.16,
  /** 1 枚ごとの間隔。最初は SLOW_STEP、最後は FAST_STEP まで縮む */
  SLOW_STEP: 0.084,
  FAST_STEP: 0.046,
  /** 当たらないガラスを通り過ぎる間隔（上の間隔に掛ける） */
  MISS_STEP_SCALE: 0.6,
  /** 弾を一瞬止める長さ（最初の 1 枚・強化ガラス） */
  FIRST_HOLD: 0.07,
  TEMPERED_HOLD: 0.05,
  /** 最後の 1 枚の後のスローモーション */
  SLOW_MOTION: 0.2,
  SLOW_MOTION_SECONDS: 0.55,
};
