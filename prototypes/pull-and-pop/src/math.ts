export function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), high);
}

/** 0 から 1 へ、両端でなめらかに止まる */
export function smooth(value: number): number {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
}

/** dt 秒で目標へ近づく割合。1 秒のコマ数が変わっても、同じ速さで近づく */
export function approach(rate: number, dt: number): number {
  return 1 - Math.exp(-rate * dt);
}

/** low から high までの、でたらめな値 */
export function between(low: number, high: number): number {
  return low + (high - low) * Math.random();
}

/** ばね。hz は 1 秒に震える回数、damp は止まりやすさ（1 で震えない） */
export class Spring {
  speed = 0;

  constructor(
    public value: number,
    private readonly hz: number,
    private readonly damp: number,
  ) {}

  step(target: number, dt: number) {
    const w = 2 * Math.PI * this.hz;
    this.speed += (w * w * (target - this.value) - 2 * this.damp * w * this.speed) * dt;
    this.value += this.speed * dt;
  }

  /** 引っぱられている間。震えずに目標へ付いていき、放した時の勢いを残す */
  chase(target: number, dt: number) {
    const next = target + (this.value - target) * Math.exp(-48 * dt);
    this.speed = (next - this.value) / dt;
    this.value = next;
  }
}
