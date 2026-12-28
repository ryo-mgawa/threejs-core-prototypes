// 遊んでいる間と結果の、画面の表示（英語）。START の画面は共通の枠（shared/loop.ts）が出す。
//
// 真ん中の輪が狙いのゲージ。目盛り 1 本がガラス 1 枚で、2 つの値を重ねて見せる：
//   水色    今この瞬間に、一番いい場所へ撃てば割れる枚数（理論上の最大）。ふだんは半分以下で、一度だけ全部つく
//   白・金  今の狙いのまま撃てば割れる枚数
// 水色が全部ついた時が「いつ」、白が水色に追いつく所が「どこ」。

import monaSans from "@fontsource-variable/mona-sans/files/mona-sans-latin-wdth-normal.woff2";
import { config } from "./config";
import css from "./hud.css";

export const TITLE = `<small>BREAK THE</small>${[
  "86 226 255",
  "110 180 255",
  "150 130 255",
  "214 116 232",
  "255 112 190",
]
  .map((color, i) => `<b style="color: rgb(${color})">${"GLASS"[i]}</b>`)
  .join("")}`;

/** 残りがこの秒数を切ったら、赤くする */
const LATE = 3;
/** 割れた割合ごとの、ひとこと（多い順） */
const WORDS: [least: number, text: string][] = [
  [1, "PERFECT!"],
  [0.8, "INSANE!"],
  [0.6, "AMAZING!"],
  [0.4, "GREAT!"],
  [0.2, "NICE!"],
  [Number.MIN_VALUE, "KEEP GOING"],
  [0, "MISSED"],
];

// 左下から時計回りに 270 度。下の切れ目に残り時間を置く
const TICKS = Array.from({ length: config.PANES }, (_, i) => {
  return `<i style="--turn: ${135 + (270 * (i + 0.5)) / config.PANES}deg"></i>`;
});

const MARKUP = `
  <section class="aim" hidden>
    <div class="ring">
      ${TICKS.join("")}
      <span class="dot"></span>
      <p class="timer"></p>
      <p class="max" hidden>MAX!</p>
    </div>
    <div class="prompt">
      <p class="do"></p>
      <p class="tip"></p>
    </div>
    <p class="record"></p>
  </section>
  <section class="score" hidden>
    <p class="count"></p>
    <p class="of">OF ${config.PANES} SHATTERED</p>
    <p class="word"></p>
    <div class="detail"><p class="best"></p><p class="when"></p></div>
  </section>
`;

/** 大きく出て、行き過ぎてから止まる */
function pop(target: HTMLElement, from: number, seconds: number) {
  target.animate(
    { transform: [`scale(${from})`, "scale(1)"] },
    { duration: seconds * 1000, easing: "cubic-bezier(0.34, 1.7, 0.5, 1)" },
  );
}

export async function loadFonts() {
  const face = new FontFace("Mona Sans", `url(${monaSans})`, {
    weight: "200 900",
    stretch: "75% 125%",
  });
  document.fonts.add(await face.load());
}

export class Hud {
  private readonly root = document.createElement("div");
  private readonly ticks: HTMLElement[];

  constructor() {
    const style = document.createElement("style");
    style.textContent = css;
    document.head.append(style);
    this.root.className = "hud";
    this.root.innerHTML = MARKUP;
    document.body.append(this.root);
    this.ticks = [...this.root.querySelectorAll<HTMLElement>(".ring i")];
  }

  private find(selector: string): HTMLElement {
    return this.root.querySelector(selector) as HTMLElement;
  }

  /** scale は、高さ 1080 の画面で決めた大きさに掛ける倍率 */
  resize(scale: number) {
    document.documentElement.style.setProperty("--px", `${scale}px`);
  }

  /** START の画面に戻った */
  title() {
    this.find(".aim").hidden = true;
    this.find(".score").hidden = true;
  }

  /** 構える前。touch は指で遊ぶ端末か、best はこれまでの最高（まだ無ければ 0） */
  ready(touch: boolean, best: number) {
    this.find(".aim").hidden = false;
    this.find(".prompt").hidden = false;
    this.find(".max").hidden = true;
    this.find(".timer").textContent = "";
    this.find(".do").textContent = touch ? "TOUCH & HOLD" : "HOLD CLICK";
    this.find(".tip").textContent =
      `${touch ? "Drag" : "Move"} to aim. Let go when the glass lines up.`;
    this.find(".record").textContent = best > 0 ? `BEST ${best}` : "";
    pop(this.find(".ring"), 0.6, 0.35);
  }

  draw() {
    this.find(".prompt").hidden = true;
  }

  /** 毎コマ呼ぶ。mine は今の狙いで割れる枚数、possible は今の理論上の最大 */
  gauge(mine: number, possible: number) {
    const full = mine >= config.PANES * 0.9 ? "mine great" : "mine";
    this.ticks.forEach((tick, i) => {
      const look = i < mine ? full : i < possible ? "open" : "";
      if (tick.className !== look) tick.className = look;
    });
  }

  /** 引いている間、毎コマ呼ぶ。maxed は、全枚が揃っているか */
  time(remaining: number, maxed: boolean) {
    const timer = this.find(".timer");
    timer.textContent = Math.max(remaining, 0).toFixed(1);
    timer.classList.toggle("late", remaining < LATE);
    const max = this.find(".max");
    if (maxed && max.hidden) pop(max, 1.9, 0.22);
    max.hidden = !maxed;
  }

  fire() {
    this.find(".aim").hidden = true;
    this.find(".score").hidden = false;
    for (const name of [".count", ".word", ".best", ".when"]) this.find(name).textContent = "";
    this.find(".of").hidden = true;
  }

  /** 1 枚割れるごと */
  count(value: number) {
    const share = value / config.PANES;
    const count = this.find(".count");
    count.textContent = String(value);
    count.style.color =
      share < 0.5
        ? `color-mix(in srgb, var(--gold) ${share * 200}%, white)`
        : `color-mix(in srgb, var(--hot) ${(share - 0.5) * 130}%, var(--gold))`;
    pop(count, 1.2 + 0.25 * share, 0.16);
  }

  /** late は、全枚が揃った時刻より何秒遅く撃ったか（早ければ負） */
  result(count: number, best: number, isBest: boolean, late: number) {
    const share = count / config.PANES;
    if (count === 0) this.count(0);
    this.find(".of").hidden = false;
    const word = this.find(".word");
    word.textContent = WORDS.find(([least]) => share >= least)?.[1] ?? "";
    word.classList.toggle("great", share >= 0.8);
    pop(word, 1.7, 0.25);
    this.find(".best").textContent = isBest ? "NEW BEST!" : best > 0 ? `BEST ${best}` : "";
    this.find(".best").classList.toggle("new", isBest);
    if (share >= 1) return;
    this.find(".when").textContent =
      Math.abs(late) < 0.2
        ? "Right on time. Aim at the center of the line."
        : `MAX was ${Math.abs(late).toFixed(1)}s ${late > 0 ? "earlier" : "later"}`;
  }
}
