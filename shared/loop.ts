// どのプロトタイプも、この 1 周で動かすための枠。
//
//   START の画面 →（START）→ 遊ぶ →（finish）→ START の画面
//
// 終わり方はゲームが決める（時間切れ・決まった回数など）。終わったら必ず finish を呼ぶ。
// 左上の「← 一覧」は、いつでも押せる。

import css from "./loop.css";

export interface LoopOptions {
  /** 題名（HTML） */
  title: string;
  /** 遊び方を 1 行で */
  how: string;
  /** START が押された。ここから 1 回分を始める */
  onStart: () => void;
}

export interface Loop {
  /** 1 回分が終わった。結果を見せるなら、見せ終わってから呼ぶ。note は START の画面に出す 1 行 */
  finish: (note?: string) => void;
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string) {
  const made = document.createElement(tag);
  made.className = className;
  return made;
}

export function createLoop({ title, how, onStart }: LoopOptions): Loop {
  const style = document.createElement("style");
  style.textContent = css;
  // ゲームの CSS で上書きできるように、一番先に置く
  document.head.prepend(style);

  const back = element("a", "loop-back");
  back.href = "../../index.html";
  back.textContent = "← 一覧";

  const screen = element("section", "loop-start");
  const heading = element("h1", "loop-title");
  heading.innerHTML = title;
  const guide = element("p", "loop-how");
  guide.textContent = how;
  const record = element("p", "loop-note");
  const start = element("button", "loop-button");
  start.type = "button";
  start.textContent = "START";
  screen.append(heading, guide, record, start);
  document.body.append(screen, back);

  let playing = false;
  start.addEventListener("click", () => {
    if (playing) return;
    playing = true;
    document.body.classList.add("loop-playing");
    start.blur();
    onStart();
  });

  return {
    finish(note = "") {
      playing = false;
      record.textContent = note;
      document.body.classList.remove("loop-playing");
    },
  };
}
