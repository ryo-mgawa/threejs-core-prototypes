// 操作。押した・放したと、押している間の画面の場所だけを返す。マウスも指も同じ扱い。2 本目の指は無視する。

export interface Point {
  x: number;
  y: number;
}

export class Controls {
  /** 押している場所。押していなければ null */
  at: Point | null = null;
  /** 押していない時の、マウスの場所。指で遊んでいる時は null */
  hover: Point | null = null;
  /** 今の、または最後に押したのが指か */
  touch = false;

  constructor(canvas: HTMLCanvasElement, onPress: (at: Point) => void, onRelease: () => void) {
    let pointer = -1;
    canvas.addEventListener("pointerdown", (event) => {
      if (this.at !== null || event.button !== 0) return;
      pointer = event.pointerId;
      this.touch = event.pointerType !== "mouse";
      this.at = { x: event.clientX, y: event.clientY };
      canvas.setPointerCapture(pointer);
      onPress(this.at);
    });
    canvas.addEventListener("pointermove", (event) => {
      const at = { x: event.clientX, y: event.clientY };
      this.hover = event.pointerType === "mouse" ? at : null;
      if (this.at !== null && event.pointerId === pointer) this.at = at;
    });
    // 放した時も、窓の外や割り込みで途切れた時も、ここに来る
    canvas.addEventListener("lostpointercapture", (event) => {
      if (event.pointerId !== pointer) return;
      this.at = null;
      onRelease();
    });
    canvas.addEventListener("contextmenu", (event) => event.preventDefault());
  }
}
