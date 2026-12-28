// プロトタイプごとに src/main.ts を 1 本の game.js にまとめる。
// index.html をダブルクリックで開くと（file://）、ブラウザは分かれた JS を読まない。だから、まとめた物もコミットする。
import { readdir } from "node:fs/promises";
import type { BunPlugin } from "bun";

const root = new URL("..", import.meta.url).pathname;

// 音とフォントは JS の中に埋め込む。file:// では fetch もできないため
const embed: BunPlugin = {
  name: "embed",
  setup(build) {
    build.onLoad({ filter: /\.(wav|woff2)$/ }, async ({ path }) => {
      const file = Bun.file(path);
      const data = Buffer.from(await file.arrayBuffer()).toString("base64");
      return { loader: "js", contents: `export default "data:${file.type};base64,${data}";` };
    });
  },
};

export async function prototypes(): Promise<string[]> {
  const entries = await readdir(`${root}prototypes`, { withFileTypes: true });
  return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
}

export async function bundle(name: string): Promise<string> {
  const result = await Bun.build({
    entrypoints: [`${root}prototypes/${name}/src/main.ts`],
    target: "browser",
    format: "iife",
    minify: true,
    loader: { ".css": "text" },
    plugins: [embed],
    banner: `/*
bun run build で作った物。直す時は src/ を直す。
three.js: Copyright 2010-2026 three.js authors, MIT License https://github.com/mrdoob/three.js/blob/dev/LICENSE
*/`,
    metafile: true,
  });
  // 決まり：START → 遊ぶ → START に戻る 1 周は、共通の枠（shared/loop.ts）で動かす
  if (!Object.keys(result.metafile?.inputs ?? {}).some((path) => path.endsWith("shared/loop.ts"))) {
    throw new Error(`${name}: shared/loop.ts を使っていない`);
  }
  return await result.outputs[0].text();
}

if (import.meta.main) {
  const list = await Bun.file(`${root}index.html`).text();
  for (const name of await prototypes()) {
    // 決まり：作ったプロトタイプは、必ず一覧に載せる
    if (!list.includes(`prototypes/${name}/index.html`)) {
      throw new Error(`${name}: 一覧（index.html）に載っていない`);
    }
    const code = await bundle(name);
    await Bun.write(`${root}prototypes/${name}/game.js`, code);
    console.log(`${name}: ${Math.round(code.length / 1024)} KB`);
  }
}
