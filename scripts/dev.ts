// 手元のサーバー。game.js は開くたびに作り直すので、直したら再読み込みするだけでよい。
// 同じ Wi-Fi につないだスマホからも開ける。
import { networkInterfaces } from "node:os";
import { bundle } from "./build";

const root = new URL("..", import.meta.url).pathname;

const server = Bun.serve({
  hostname: "0.0.0.0",
  port: Number(process.env.PORT ?? 5173),
  async fetch(request) {
    const path = decodeURIComponent(new URL(request.url).pathname);
    if (path.split("/").some((part) => part.startsWith("."))) {
      return new Response("Not found", { status: 404 });
    }
    const game = path.match(/^\/prototypes\/([\w-]+)\/game\.js$/);
    if (game) {
      return new Response(await bundle(game[1]), {
        headers: { "Content-Type": "text/javascript" },
      });
    }
    const file = Bun.file(`${root}${path.endsWith("/") ? `${path}index.html` : path}`);
    return (await file.exists()) ? new Response(file) : new Response("Not found", { status: 404 });
  },
});

console.log(`この Mac    http://localhost:${server.port}/`);
for (const address of Object.values(networkInterfaces()).flat()) {
  if (address?.family === "IPv4" && !address.internal) {
    console.log(`同じ Wi-Fi  http://${address.address}:${server.port}/`);
  }
}
