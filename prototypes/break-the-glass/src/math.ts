export function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), high);
}

export function mix(from: number, to: number, ratio: number): number {
  return from + (to - from) * ratio;
}

/** low で 0、high で 1 になる、なめらかな坂 */
export function smooth(low: number, high: number, value: number): number {
  const t = clamp((value - low) / (high - low), 0, 1);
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

/** 1 か -1 */
export function sign(): number {
  return Math.random() < 0.5 ? -1 : 1;
}

/** なめらかに震える値（およそ -1 から 1）。seed ごとに別の震え方になる */
export function wobble(clock: number, seed: number): number {
  return (
    0.5 * Math.sin(clock + seed * 1.7) +
    0.3 * Math.sin(clock * 2.3 + seed * 4.1) +
    0.2 * Math.sin(clock * 3.9 + seed * 7.3)
  );
}
