# コア体験の試作（Three.js）

1 つの気持ちよさだけを作り、触って「気持ちいいか」を判断するための試作を、1 つのリポジトリに並べていく。

## 遊ぶ

<https://ryo-mgawa.github.io/threejs-core-prototypes/> を開くと、一覧が出る。遊びたい物を押すと始まる。スマホでも開ける。`main` に push すると、ここも新しくなる。

手元の [`index.html`](index.html) をダブルクリックしても、同じ一覧が出る。インストールは要らない。

push する前の物をスマホで触る時は、パソコンで次を動かし、出てきた「同じ Wi-Fi」の URL をスマホで開く。

```sh
bun install   # 初回だけ
bun run dev
```

## 今ある試作

| 試作 | 確かめる気持ちよさ | 終わり方 |
|---|---|---|
| [ゴムの穴からスポッと抜く](prototypes/pull-and-pop/README.md) | ちぎれないようにゆっくり引いて、抜けた瞬間の「スポッ」 | 15 秒 |
| [30 枚のガラスを撃ち抜く](prototypes/break-the-glass/README.md) | 揃った一瞬に放した 1 発が、奥へ「バババババ」と割り抜けていく連続音 | 1 発（狙うのは 10 秒まで） |

## どの試作にも共通の決まり

```
一覧 → START 画面 → 遊ぶ → 終わる → 同じ START 画面
```

- START から始まり、制限時間か決まった回数で終わり、その試作の START 画面に戻る。この 1 周は [`shared/loop.ts`](shared/loop.ts) が動かす。
- 左上の「← 一覧」は、遊んでいる途中でもいつでも押せる。
- ダブルクリックで開いても動く。外のサーバーからは何も読み込まない。

## 新しい試作を足す

1. `prototypes/<名前>/index.html` を作る。[pull-and-pop の物](prototypes/pull-and-pop/index.html)を写して、`<title>` だけ変える。
2. `prototypes/<名前>/src/main.ts` を書く。

   ```ts
   import { createLoop } from "../../../shared/loop";

   const loop = createLoop({
     title: "題名",
     how: "遊び方を 1 行で",
     onStart: () => {
       // ここから 1 回分を始める。終わったら loop.finish("BEST 12") を呼ぶと、START 画面に戻る
     },
   });
   ```

3. [`index.html`](index.html) の一覧に 1 件（`<li>`）足す。`preview.mp4` は、音の無い 5 秒ほどの録画（1600×1000）。
4. `bun run build` で `game.js` を作り、一緒にコミットする。共通の 1 周を使っていない試作や、一覧に載っていない試作があると、ここで止まる。
5. 上の「今ある試作」の表に足す。

START 画面の色と書体は、試作の CSS で `--loop-*` の変数を上書きすると変えられる（一覧は [`shared/loop.css`](shared/loop.css) の先頭）。

## 直す

`src/` を直したら `bun run build`。`bun run dev` で開いている間は、再読み込みするだけで反映される（コミットの前には `bun run build` が要る）。`bun run check` で書式と型を検査する。

| 場所 | 中身 |
|---|---|
| `index.html` | 一覧 |
| `shared/` | 1 周の枠（START 画面と「← 一覧」） |
| `prototypes/<名前>/` | 試作。`src/` が元のコード、`game.js` がまとめた物 |
| `scripts/` | まとめる `build.ts` と、手元のサーバー `dev.ts` |
