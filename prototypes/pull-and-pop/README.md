# ゴムの穴からスポッと抜く（Pull & Pop）

ゴムの板に詰まったグミのような栓を、ちぎれないようにゆっくり引いて「スポッ」と抜く。
Roblox 版（[roblox-keana#1](https://github.com/ryo-mgawa/roblox-keana/pull/1)）の手応えの数字をそのまま使い、見た目と音を Three.js で作り直した。画面の言葉は英語。

## 遊び方

START を押すと 15 秒。栓を押さえたまま上へ引き、何本抜けるかを競う。結果で抜いた栓が 1 本ずつ並んで数え上げられ、START 画面に戻る。

- 手は先に進み、栓は遅れて付いてくる。その差が「張り」になり、張りすぎるとちぎれる。ちぎれた栓はもう抜けない。
- 先の玉がふちに掛かると重くなる。ここで急ぐとちぎれやすい。
- 途中で放すと、吸い戻されて元に戻る。
- 前の 1 本から 3 秒以内に次を抜くと、「スポッ」が 1 段ずつ高くなる（ドレミファソラシドと、1 オクターブ上まで）。3 秒空くと最初の高さに戻る。ちぎっても、3 秒以内に次を抜けば続く。
- 最高記録は、ページを閉じるか一覧に戻ると消える。

操作はマウスと指。縦に長い画面では、穴の並びが 4・3・4・3・4 に変わる。

## 手応えの決まり方

見た目・音・振動は、すべて [`pull.ts`](src/pull.ts) が出す「張り」「滑った長さ」「玉の進み」から作る。

| 起きる事 | 見た目 | 音 |
|---|---|---|
| 引く | 栓が伸びて細くなり、ゴムが山のように持ち上がる | きしみ。張るほど高く明るい |
| 軸の段を越える | | 「ぬっ」「ぷっ」。抜けるのが近いほど高い |
| 玉が近づく | まわりのゴムがもこっと膨らみ、薄くなった所に栓の色が透ける | |
| ちぎれそう | 真ん中がくびれて白くなり、震える | 風船をこするような音が混ざる |
| 抜ける | 一瞬止まってから、栓が縮んで跳ね、玉が暴れる。穴がへこみ、波が板に広がって隣の栓も揺れる | 一瞬だけ静かになってから「ポッ」。続けて抜くほど高く、太い栓ほど低音が厚い |
| ちぎれる | 上側が飛び、穴に切れ端が残る | 「ビリッ」。抜けた音とは別の素材 |

抜ける音は、玉がふちを越えた瞬間に音の時計へ予約し、絵が画面に出る時刻に合わせる。

振動は Android だけ（iPhone のブラウザには、振動させる仕組みが無い）。

## 手触りを変える

数字は [`src/config.ts`](src/config.ts) に集めてある。よく触る物：

| 変えたい事 | 値 |
|---|---|
| 1 回の長さ | `ROUND_SECONDS` |
| ちぎれにくさ | `TEAR_STRETCH`（大きいほど甘い）・`SLIP_SPEED`（引いてよい速さの上限） |
| 最後の重さ | `BULB_TENSION`・`BULB_LENGTH` |
| 「ぬっ」の細かさと強さ | `RIDGE_LENGTH`・`RIDGE_TENSION` |
| 栓の長さ・太さ・玉の大きさ | `PLUGS` |
| 抜ける直前の間と、止まる長さ | `POP_DELAY`・`POP_FREEZE` |
| 続けて抜いた時の音 | `CHAIN_SECONDS`（途切れるまでの秒数）・`CHAIN_NOTES`（段ごとの高さ） |
| スマホでの引きやすさ | `TOUCH_REACH`（小さいほど細かく引ける）・`HAND_LAG_TOUCH` |
| 穴の並びとカメラ | `LAYOUTS`（横長と縦長） |

ゴムの揺れ方は [`rubber.ts`](src/rubber.ts) の上の方、音の重ね方は [`sfx.ts`](src/sfx.ts) の `pop`、抜けた栓の暴れ方は [`loose.ts`](src/loose.ts)、質感は [`look.ts`](src/look.ts)。

## 素材

音は、どれも [Freesound](https://freesound.org) の CC0（自由に使える）の録音から切り出した。低音・鈴・風は計算で作っている。

| ファイル | 元の録音 | 使った所 |
|---|---|---|
| `pop.wav` | [cork pop.wav](https://freesound.org/people/lupums/sounds/329885/)（lupums） | 4.69 秒から 0.34 秒。「スポッ」の芯 |
| `click.wav` | [bottlepop44.wav](https://freesound.org/people/ahill86/sounds/206152/)（ahill86） | 0.06 秒から 0.06 秒。出だしの鋭さ |
| `creak.wav` | [Squeaky cork pull](https://freesound.org/people/Kinoton/sounds/347353/)（Kinoton） | 1.28〜1.80 秒を輪にした物。きしみ |
| `squeal.wav` | [Stero baloon rub.wav](https://freesound.org/people/itinerantmonk108/sounds/582748/)（itinerantmonk108） | 2.05〜3.15 秒を輪にした物。ちぎれる寸前 |
| `grains.wav` | [Rubber_Squeak_Type_04](https://freesound.org/people/Sonicquinn/sounds/528418/)・[Type_06](https://freesound.org/people/Sonicquinn/sounds/528424/)（Sonicquinn） | 短い粒 6 つを、0.04 秒ごとに並べた物。段の「ぬっ」 |
| `rip.wav` | [Cloth Rips Multiple Fast](https://freesound.org/people/Rudmer_Rotteveel/sounds/591526/)（Rudmer_Rotteveel） | 0.50 秒から 0.17 秒。「ビリッ」の前半 |
| `shred.wav` | [Cloth Tearing and Ripping](https://freesound.org/people/ChristopherJngs/sounds/719004/)（ChristopherJngs） | 1.74 秒から 0.17 秒。「ビリッ」の後半 |

書体は [Fredoka](https://fontsource.org/fonts/fredoka)（SIL Open Font License 1.1）。形はすべて実行時に作っていて、絵やモデルのファイルは無い。
