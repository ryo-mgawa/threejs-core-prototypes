// 遊んでいる間と結果の、画面の表示（英語）。START の画面は共通の枠（shared/loop.ts）が出す。

import fredoka600 from "@fontsource/fredoka/files/fredoka-latin-600-normal.woff2";
import fredoka700 from "@fontsource/fredoka/files/fredoka-latin-700-normal.woff2";
import type { Color } from "three";
import css from "./hud.css";
import { between } from "./math";

export const TITLE = ["#ff4a60 P", "#ff5cb4 U", "#38d97a L", "#3f8cff L"]
  .concat(["#fff &nbsp;&amp;&nbsp;", "#b06bff P", "#ff4a60 O", "#38d97a P"])
  .map((letter) => letter.split(" "))
  .map(([color, text]) => `<b style="color: ${color}">${text}</b>`)
  .join("");

/** この残り時間の割合から、赤くする */
const LATE = 0.27;
const WORDS = 4;
/** 抜いた数ごとの、ひとこと（多い順） */
const PRAISES: [least: number, text: string][] = [
  [13, "UNREAL!"],
  [10, "SO SATISFYING!"],
  [7, "SMOOTH!"],
  [4, "NICE!"],
  [1, "KEEP PULLING!"],
];

const MARKUP = `
  <section class="play" hidden>
    <p class="count center">0</p>
    <div class="clock"><i></i><p class="seconds"></p></div>
    <p class="hint center" hidden></p>
  </section>
  <section class="result" hidden>
    <p class="head center">YOU POPPED</p>
    <p class="total center">0</p>
    <p class="praise center"></p>
    <div class="foot center" style="position: absolute">
      <p class="best"></p>
      <p class="snapped"></p>
      <p class="next"></p>
    </div>
  </section>
  <p class="banner center"></p>
  ${'<p class="word" hidden></p>'.repeat(WORDS)}
`;

/** 大きく出て、行き過ぎてから止まる */
function pop(target: HTMLElement, from: number, to: number, seconds: number) {
  target.animate(
    { transform: [`scale(${from})`, `scale(${to})`] },
    { duration: seconds * 1000, easing: "cubic-bezier(0.34, 1.7, 0.5, 1)", fill: "forwards" },
  );
}

export async function loadFonts() {
  const faces = [
    new FontFace("Fredoka", `url(${fredoka600})`, { weight: "600" }),
    new FontFace("Fredoka", `url(${fredoka700})`, { weight: "700" }),
  ];
  for (const face of faces) document.fonts.add(await face.load());
}

export class Hud {
  private readonly root = document.createElement("div");
  private readonly words: HTMLElement[];
  private nextWord = 0;
  private bannerTimer = 0;

  constructor() {
    const style = document.createElement("style");
    style.textContent = css;
    document.head.append(style);
    this.root.className = "hud";
    this.root.innerHTML = MARKUP;
    document.body.append(this.root);
    this.words = [...this.root.querySelectorAll<HTMLElement>(".word")];
  }

  private find(selector: string): HTMLElement {
    return this.root.querySelector(selector) as HTMLElement;
  }

  private banner(text: string, from: number, to: number, seconds: number) {
    clearTimeout(this.bannerTimer);
    const banner = this.find(".banner");
    banner.textContent = text;
    if (text !== "") pop(banner, from, to, seconds);
  }

  /** START の画面に戻った */
  title() {
    this.banner("", 1, 1, 0);
    this.find(".play").hidden = true;
    this.find(".result").hidden = true;
  }

  ready() {
    this.find(".play").hidden = false;
    this.count(0);
    this.time(1, "");
    this.banner("READY", 0.6, 1, 0.3);
  }

  go() {
    this.banner("GO!", 2.1, 1.45, 0.18);
    this.bannerTimer = window.setTimeout(() => this.banner("", 1, 1, 0), 500);
  }

  hint(text: string) {
    const hint = this.find(".hint");
    hint.hidden = text === "";
    hint.textContent = text;
  }

  /** share は残り時間の割合 */
  time(share: number, text: string) {
    this.find(".clock").classList.toggle("late", share < LATE);
    this.find(".clock i").style.width = `${Math.max(share, 0.05) * 100}%`;
    this.find(".seconds").textContent = text;
  }

  count(value: number, color?: Color) {
    const count = this.find(".count");
    count.textContent = String(value);
    if (color === undefined) return;
    pop(count, 1.65, 1, 0.26);
    count.animate({ color: [`color-mix(in srgb, ${color.getStyle()} 75%, white)`, "white"] }, 500);
  }

  /** 画面の上の数字の場所 */
  countAt(): { x: number; y: number } {
    const { top, height } = this.find(".count").getBoundingClientRect();
    return { x: window.innerWidth / 2, y: top + height / 2 };
  }

  /** 抜けた・ちぎれた場所に出す言葉 */
  word(at: { x: number; y: number }, text: string, color: string, size: number) {
    const word = this.words[this.nextWord];
    this.nextWord = (this.nextWord + 1) % WORDS;
    word.textContent = text;
    word.style.color = color;
    word.hidden = false;
    const place = `translate(${at.x}px, ${at.y}px) translate(-50%, -50%)`;
    const turn = `rotate(${between(-13, 13)}deg)`;
    for (const animation of word.getAnimations()) animation.cancel();
    word.animate(
      [
        {
          transform: `${place} ${turn} scale(${0.35 * size})`,
          opacity: 1,
          easing: "cubic-bezier(0.34, 1.7, 0.5, 1)",
        },
        { transform: `${place} ${turn} scale(${size})`, opacity: 1, offset: 0.27 },
        {
          transform: `${place} ${turn} scale(${size})`,
          opacity: 1,
          offset: 0.6,
          easing: "ease-in",
        },
        { transform: `${place} translateY(-0.7em) ${turn} scale(${size})`, opacity: 0 },
      ],
      { duration: 600, fill: "forwards" },
    );
  }

  /** 時間切れか、全部抜き切った */
  over(cleared: boolean) {
    this.hint("");
    this.banner(cleared ? "ALL DONE!" : "TIME'S UP!", 1.5, 1, 0.22);
  }

  result() {
    this.banner("", 1, 1, 0);
    this.find(".play").hidden = true;
    this.find(".result").hidden = false;
    this.find(".total").textContent = "0";
    this.find(".total").style.color = "";
    for (const name of [".praise", ".best", ".snapped", ".next"]) this.find(name).textContent = "";
  }

  /** 並んだ数を 1 つずつ数え上げる */
  tally(value: number, color: Color) {
    const total = this.find(".total");
    total.textContent = String(value);
    total.style.color = `color-mix(in srgb, ${color.getStyle()} 55%, white)`;
    pop(total, 1.22, 1, 0.12);
  }

  verdict(popped: number, torn: number, best: number, isBest: boolean) {
    const praise = PRAISES.find(([least]) => popped >= least);
    this.find(".total").style.color = "";
    this.find(".praise").textContent = praise?.[1] ?? (torn > 0 ? "TOO ROUGH!" : "GIVE IT A PULL!");
    pop(this.find(".praise"), 1.7, 1, 0.25);
    // 1 本も抜いていない時は、記録もほめ言葉も出さない
    this.find(".best").textContent = isBest ? "NEW BEST!" : best > 0 ? `BEST ${best}` : "";
    this.find(".best").classList.toggle("new", isBest);
    this.find(".snapped").textContent =
      torn > 0 ? `Snapped ${torn}` : popped > 0 ? "No snaps!" : "";
  }

  next(text: string) {
    this.find(".next").textContent = text;
  }
}
