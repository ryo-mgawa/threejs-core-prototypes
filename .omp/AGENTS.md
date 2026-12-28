# コア体験の試作（Three.js）

1 つの気持ちよさだけを作り、触って「気持ちいいか」を判断するための試作を、1 つのリポジトリに並べる。足し方と構成は `README.md`。

## 決まり

- ルートの `index.html` が一覧。どの試作も必ず載せる。
- リポジトリは公開。`main` に push した物は、そのまま https://ryo-mgawa.github.io/threejs-core-prototypes/ に出る。
- どの試作も、START 画面 → START → 遊ぶ → 制限時間か決まった回数で終わる → 同じ START 画面、の 1 周を必ず持つ。`shared/loop.ts` の `createLoop` で動かし、終わったら `finish` を呼ぶ。
- 左上の「← 一覧」は共通の枠が出す。いつでも押せるように、上に何も重ねない。
- `index.html` をダブルクリック（`file://`）で開いても動くこと。外のサーバーから何も読み込まず、音・書体は JS に埋め込み、まとめた `game.js` もコミットする。
- 試作どうしでコードを共有しない。共有するのは `shared/` の 1 周の枠だけ。
- お金・強化・保存・メニューは、頼まれるまで足さない。テストコードは書かない。

## 進め方

1. 確かめる気持ちよさを 1 文にする（何をした時の、どんな手応えか）。
2. 始める → 山場 → 結果 → START 画面、の 1 周だけを作る。
3. 山場では、見た目・音・カメラ・時間（一瞬止める、スロー）・振動を同じ瞬間に揃える。
4. 触って、コマ送りで見て、測って直す。手触りの数字は `src/config.ts` に集める。
5. 最後に、一覧から本物のブラウザで 1 周通し、`preview.mp4` と README を作って `bun run build` し、コミットする。

- 決まっていない所は自分で決めて進め、報告で「私が決めたこと」として挙げる。
- 実機の手触りと耳で聴いた印象は、確かめていないと書く。

## 確かめ方

- コマ送り：ブラウザに `requestAnimationFrame` の差し替えを先に入れておき、1/60 秒ずつ進めて撮る。`src/` には入れない。スクリーンショットの道具も rAF を使うので、`game.js` から呼ばれた分だけを差し替える。
- `Math.random` を種つきの物に差し替えると、同じ並びで撮り直せる（`preview.mp4` はこれで撮った）。
- 指の操作をまねている間は撮らない。撮影が画面の大きさを一瞬変え、指が跳んだのと同じになる。
- 音：音のコードは `BaseAudioContext` を受け取る形にして、`OfflineAudioContext` で書き出して測る。何の音に聞こえるかは `~/.cache/roblox-sound-effects/earshot-*/venv/bin/python -m earshot describe <wav>` に聞かせると分かる。
- 音と絵のずれ：`AudioBufferSourceNode.prototype.start` を差し替えて鳴る時刻を記録し、`getOutputTimestamp()` で画面の時計に直して比べる。
- Safari の描画：Mac の `WKWebView` で開き、同じ差し替えで進めて `canvas.toDataURL` で撮る（iPhone の代わりにはならないが、シェーダーが通るかは分かる）。
- 自動操作用のブラウザは `AudioContext.prototype.sampleRate` を偽の値に差し替えていることがある。`ConvolverNode` が例外を出したら、これを消すか、本物の Chrome で確かめる。

## 分かっている落とし穴（2026-12）

ブラウザ
- `file://` では、`<script type="module">` と `fetch` が動かない。1 本の普通のスクリプトにまとめる。まとめた形ではファイルの一番外の `await` が使えない。
- `file://` の相対リンクは、`index.html` まで書かないとフォルダーの中身が出る。
- 狙う操作でも Pointer Lock は使わない（「← 一覧」が押せなくなる）。マウスは、場所ではなく動いた量を読む。
- 指の操作は、canvas に `touch-action: none` と `setPointerCapture`。放した合図は `lostpointercapture` だけを見れば、割り込みで途切れた時も拾える。

見た目
- `transparent` の材質は、`renderOrder` に関係なく不透明の後に描かれる。板と栓の間に波紋を挟む時は、`transparent` にせず `CustomBlending` だけを指定する。
- 映り込みの強い材質は、輪郭の画素で面の向きが行き過ぎて点々が出る。シェーダーで必ず手前を向かせる。
- `onBeforeCompile` で足す計算は、`#include <emissivemap_fragment>` の所なら `normal` も `diffuseColor` も使える。
- `UnrealBloomPass` は、にじみを MSAA の絵へ書き戻すので、描く時間が 2 倍以上になる（M4・360 万画素で 5.1 → 12.0 ms）。にじみは別の絵に作り、最後の 1 回で重ねる（`break-the-glass/src/glow.ts`）。
- 何かが描かれない時は、シェーダーが通っているかを先に見る。`half` のような GLSL の予約語を変数名に使うと、その物だけが消える。
- グミは `transmission` で透かすと、下の暗い穴が見えて濁る。光と反対の面を明るくする方が、透けて見える。

音
- 録音は Freesound の CC0 から選び、作者と URL を README に書く。
- `WaveShaperNode` は、入る音を -1〜1 で切る。頭を丸める曲線は、手前で音を小さくしてから通す。
- 主役の音に鈴などの飾りを重ねると、「ポッ」に聞こえにくくなる（判定の点が 3.8 から 3.3 に落ちた）。続けた数は、主役そのものの高さで伝える。
- iPhone は消音スイッチで音が消える。`navigator.audioSession.type = "playback"` で鳴る。振動させる仕組みは無い。
- 速い連打の録音は、1 発ずつではなく、連打にした状態で判定して選ぶ（1 発で 1 位だったガラスの録音が、連打では 29 位だった）。鋭い録音だけを並べるとドリルに聞こえ、厚みのある録音を重ねるとガラスに戻る。
