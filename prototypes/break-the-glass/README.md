# 30 枚のガラスを撃ち抜く（Break the Glass）

てんでに動く 30 枚のガラスが一直線に揃う一瞬を待ち、パチンコの 1 発で全部を割り抜ける。
Roblox 版（[roblox-break-the-glass#1](https://github.com/ryo-mgawa/roblox-break-the-glass/pull/1)）の動き・時刻・割れ方の数字をそのまま使い、見た目と音を Three.js で作り直した。画面の言葉は英語。

## 遊び方

START を押して、押さえたままパチンコを引き、放すと撃つ。1 回の START で撃てるのは 1 発。結果が出て、START 画面に戻る。

- 引いてから 10 秒の間に、全部のガラスが一直線に揃うのは一度だけ。いつ・どこで揃うかは毎回違う。10 秒たつと、その瞬間の狙いで勝手に飛ぶ。
- 弾は画面の真ん中の点へまっすぐ飛ぶ。どのガラスに当たるかは、放した瞬間の位置で決まる。
- 真ん中の輪は、目盛り 1 本がガラス 1 枚。水色は「今この瞬間に、一番いい場所へ撃てば割れる枚数」、白と金は「今の狙いで割れる枚数」。水色が全部つくと「MAX!」。
- 0.35 秒より短い引きは、押し間違いとして取り消す。
- 最高記録は、ページを閉じるか一覧に戻ると消える。

| | 狙う | 引く・撃つ |
|---|---|---|
| マウス | 動かす | 左ボタンを押さえて、放す |
| 指 | 押さえたまま動かす | 画面のどこでも押さえて、放す |
| キー | WASD か矢印 | Space を押さえて、放す |

## 当たり方で変わる物

割れ方は [`fracture.ts`](src/fracture.ts) が、当たった場所・弾の勢い・ガラスの種類から毎回計算する。音も同じ値から重ね方を決める。

| 当たり方 | 割れ方 | 音 |
|---|---|---|
| 真ん中 | 穴から放射状にヒビが走り、輪のように細かく割れる | 板全体が鳴る低い当たり |
| 端・角 | 近い縁は小さな欠け、反対側は長く大きな破片で残る | 高く薄い。端ほど低い当たりが消える |
| 奥の方（勢いが落ちた弾） | ヒビが少なく、破片が大きい | 少し小さい |
| 強化ガラス（10 枚ごとの金色） | 全面が一度に小さな粒になる | 腹に響く低音と、粒が崩れる音 |

1 枚ごとの間隔は 0.084 秒から 0.046 秒へ縮む。最初の 1 枚と強化ガラスでほんの一瞬止まり、最後の 1 枚の後はスローになる。割れる時刻は撃った瞬間に全部決まるので、音は音の時計へ先に予約し、絵が画面に出る時刻に合わせる。

振動は Android だけ（iPhone のブラウザには、振動させる仕組みが無い）。

## 手触りを変える

数字は [`src/config.ts`](src/config.ts) に集めてある。よく触る物：

| 変えたい事 | 値 |
|---|---|
| 狙う時間 | `AIM_SECONDS`・`PERFECT_EARLIEST`・`PERFECT_LATEST` |
| 揃っている時間の長さ | `GATHER_SECONDS`（小さいほど一瞬） |
| ガラスの動きの大きさ | `SWING_X`・`SWING_Y`（列全体の振り）・`SPIRAL_X`・`SPIRAL_Y`（らせん） |
| 揃った時の、当たる場所のばらつき | `JITTER_X`・`JITTER_Y` |
| 連続音の速さ | `SLOW_STEP`・`FAST_STEP` |
| 一瞬止まる重さ | `FIRST_HOLD`・`TEMPERED_HOLD` |
| 最後のスロー | `SLOW_MOTION`・`SLOW_MOTION_SECONDS` |
| 狙いの動かしやすさ | `STUDS_PER_SCREEN`・`STEER_SPEED` |

音の重ね方は [`sfx.ts`](src/sfx.ts) の `hit`、破片の飛び方は [`shards.ts`](src/shards.ts) の `burst`、カメラは [`camera.ts`](src/camera.ts)、にじむ光は [`glow.ts`](src/glow.ts)。

## 素材

音は、どれも [Freesound](https://freesound.org) の CC0（自由に使える）の録音から切り出した。Roblox 版の録音は Roblox の外では使えないので、同じ役割の物を選び直した。低音・グラスの音階・鈴・風は計算で作っている。

| ファイル | 元の録音 | 使った所 |
|---|---|---|
| `cracks.wav` | [breaking_glass.wav](https://freesound.org/people/Mystikuum/sounds/376462/)（Mystikuum）・[Breaking a glass bottle](https://freesound.org/people/dasebr/sounds/212698/)（dasebr）・[Lightbulb Break 3.wav](https://freesound.org/people/jc.sg/sounds/565638/)（jc.sg）・[Glass break hammer](https://freesound.org/people/loganzsound/sounds/784151/)（loganzsound）・[Glass Breaking](https://freesound.org/people/AlterKartoffelsack/sounds/465946/)（AlterKartoffelsack）・[Glass Bottle Shatter.wav](https://freesound.org/people/qyxs/sounds/273647/)（qyxs） | 割れた瞬間から 0.5 秒ずつを、順に並べた物。鋭い「ヒビ」 |
| `shatters.wav` | [Glass Break](https://freesound.org/people/unfa/sounds/221528/)（unfa）・[glass break 2.wav](https://freesound.org/people/mccormick_iain/sounds/371093/)（mccormick_iain）・[Glass Shatter 1](https://freesound.org/people/lurpsis/sounds/444134/)（lurpsis）・[Breacking Glass.wav](https://freesound.org/people/MioMeg/sounds/707018/)（MioMeg）・[Bottle Smash](https://freesound.org/people/Roxis_Boy/sounds/401619/)（Roxis_Boy） | 割れた瞬間から 0.9 秒ずつを、順に並べた物。厚みのある「破片」 |
| `crumble.wav` | [window small trailer rv glass smash with an axe debris fall metal grill.wav](https://freesound.org/people/kyles/sounds/452670/)（kyles） | 0.13 秒から 1.4 秒。強化ガラスが崩れる音 |
| `knock.wav` | [hit - glass - window 01.wav](https://freesound.org/people/Anthousai/sounds/406261/)（Anthousai） | 頭から 0.22 秒。弾が板を打つ音と、残り 3 秒の合図 |
| `chips.wav` | [small glass smash - jingling bits in a jar.wav](https://freesound.org/people/vestibule-door/sounds/669726/)（vestibule-door）・[Drop Small Object Onto Tile.wav](https://freesound.org/people/shelbyshark/sounds/501236/)（shelbyshark）・[break04.wav](https://freesound.org/people/Johnny97/sounds/566453/)（Johnny97） | 短い粒 4 つを、0.12 秒ごとに並べた物。破片が床に落ちる音 |
| `stretch.wav` | [Slingshot 1.wav](https://freesound.org/people/olver/sounds/513934/)（olver） | 0.02 秒から 1.15 秒。ゴムを引く音 |
| `creak.wav` | [Wood Floor Creaking 2_13](https://freesound.org/people/Joao_Janz/sounds/504137/)（Joao_Janz） | 0.03 秒から 0.45 秒。木のきしみ |
| `snap.wav` | [Slingshot 2](https://freesound.org/people/renne100/sounds/353034/)（renne100） | 0.18 秒から 0.24 秒。放した音 |

書体は [Mona Sans](https://fontsource.org/fonts/mona-sans)（SIL Open Font License 1.1）。月・木・革も含めて絵はすべて実行時に描いていて、絵やモデルのファイルは無い。
