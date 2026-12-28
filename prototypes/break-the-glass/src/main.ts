// 入口と、1 周の進行。1 回の START で撃つのは 1 発。
//   title   ガラスがゆっくり揺れている（START は共通の枠が出す）。撃った後は、カメラが手前へ戻りながら次のガラスが降りてくる
//   ready   同じ場面で、押されるのを待つ。狙いは動かせる
//   draw    引いている。10 秒の間に一度だけ全枚が揃う。放すか時間切れで flight
//   flight  弾が列を抜けていく。最後の 1 枚の後はスローモーション
//   result  枚数と感想。押すか、しばらく待つと title へ

import { Vector3, WebGLRenderer } from "three";
import { createLoop } from "../../../shared/loop";
import { Rig } from "./camera";
import { config } from "./config";
import { Controls } from "./controls";
import { Flight, type Hit } from "./flight";
import { shatter } from "./fracture";
import { Fx } from "./fx";
import { Glow } from "./glow";
import { Hud, loadFonts, TITLE } from "./hud";
import { approach, clamp } from "./math";
import { Panes } from "./panes";
import { Round } from "./round";
import { type Clips, loadClips, openAudio, Sfx } from "./sfx";
import { Shards } from "./shards";
import { Slingshot } from "./slingshot";
import { Stage } from "./stage";

/** カメラが戻って、次のガラスが降りてくるまで */
const RETURN_SECONDS = 0.75;
const RESULT_SECONDS = 2.1;
/** 結果が出てからこの秒数がたてば、押すだけで次へ進める */
const SKIP_AFTER = 0.35;
/** 割れる音を、この秒数だけ前もって予約する */
const AHEAD = 0.2;

/** 指で遊ぶ端末か */
const coarse = matchMedia("(pointer: coarse)");
const muzzle = new Vector3();
const low = new Vector3();

class Game {
  private readonly renderer = new WebGLRenderer({ powerPreference: "high-performance" });
  private readonly stage = new Stage(this.renderer);
  private readonly rig = new Rig();
  private readonly glow = new Glow(this.renderer, this.stage.scene, this.rig.camera);
  private readonly panes = new Panes(this.stage.scene);
  private readonly shards = new Shards(this.stage.scene, (area) => this.sfx?.chip(area));
  private readonly slingshot = new Slingshot(this.stage.scene);
  private readonly fx = new Fx(this.stage.scene);
  private readonly controls = new Controls(this.renderer.domElement);
  private readonly hud = new Hud();
  private readonly loop = createLoop({
    title: TITLE,
    how: "30 panes line up just once. Let go right then!",
    onStart: () => this.begin(),
  });
  private sfx: Sfx | null = null;

  private phase: "title" | "ready" | "draw" | "flight" | "result" = "title";
  /** 進んだ時間の合計。画面が隠れている間は止まる */
  private now = 0;
  private phaseAt = 0;
  private lastFrame = 0;
  private best = 0;

  private round = new Round();
  private dealtAt = Number.NEGATIVE_INFINITY;
  /** ガラスの動きの時計 */
  private roundTime = 0;
  /** 弾の通り道。引いた場所（z = 0）から、まっすぐ奥へ飛ぶ */
  private readonly aim = new Vector3(0, config.CENTER_Y, 0);
  /** ゲージの、最後に知らせた段。残り時間の、最後に知らせた秒 */
  private level = 0;
  private counted = 0;

  private flight = new Flight(this.round, 0, { x: 0, y: 0 });
  private flightTime = 0;
  private nextHit = 0;
  private nextSound = 0;
  private readonly broken = new Set<number>();
  /** 最後に割れた所 */
  private readonly focus = new Vector3();

  constructor(private readonly clips: Clips) {
    document.body.prepend(this.renderer.domElement);
    window.addEventListener("resize", () => this.resize());
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) this.sfx?.pause();
    });
    this.resize();
    requestAnimationFrame((at) => {
      this.lastFrame = at;
      this.frame(at);
    });
  }

  private resize() {
    const { innerWidth: width, innerHeight: height } = window;
    // 高さ 1080 で決めた大きさを画面に合わせる。縦長の画面では、幅 760 の分が横に収まるようにする
    const scale = Math.min(height / 1080, width / 760);
    this.hud.resize(clamp(scale, 0.42, 2));
    this.rig.resize(width, height, height / 1080 / scale);
    this.glow.resize(width, height);
  }

  private enter(phase: Game["phase"]) {
    this.phase = phase;
    this.phaseAt = this.now;
    // 引いている間だけ、マウスの矢印を隠す。狙うのは矢印ではなく、画面の真ん中
    this.renderer.domElement.style.cursor = phase === "draw" ? "none" : "";
  }

  // ---- 1 周の進行

  private begin() {
    this.sfx ??= new Sfx(openAudio(), this.clips);
    this.controls.takePress();
    this.wait();
  }

  private wait() {
    this.hud.ready(coarse.matches, this.best);
    this.enter("ready");
  }

  private draw() {
    this.level = 0;
    this.counted = config.AIM_SECONDS;
    this.hud.draw();
    this.sfx?.pull();
    this.enter("draw");
  }

  private letGo() {
    if (this.now - this.phaseAt < config.MIN_DRAW_SECONDS) {
      this.sfx?.unpull();
      this.wait();
    } else {
      this.fire();
    }
  }

  private fire() {
    const { x, y } = this.aim;
    this.flight = new Flight(this.round, this.roundTime, { x, y: y - config.CENTER_Y });
    this.flightTime = 0;
    this.nextHit = 0;
    this.nextSound = 0;
    this.focus.copy(this.aim).setZ(this.flight.end);
    this.slingshot.fire();
    this.sfx?.release();
    this.hud.fire();
    this.enter("flight");
  }

  private finish() {
    const count = this.flight.hits.length;
    const isBest = count > this.best;
    this.best = Math.max(this.best, count);
    this.hud.result(count, this.best, isBest, this.roundTime - this.round.perfectAt);
    this.sfx?.result(count / config.PANES);
    this.controls.takePress();
    this.enter("result");
  }

  private toTitle() {
    this.round = new Round();
    this.dealtAt = this.now;
    this.broken.clear();
    this.aim.set(0, config.CENTER_Y, 0);
    this.fx.land();
    this.slingshot.load();
    this.hud.title();
    this.enter("title");
    this.loop.finish(this.best > 0 ? `BEST ${this.best}` : "");
  }

  // ---- 狙い

  private stepAim(dt: number) {
    const { aim, round, controls } = this;
    const arrived = clamp((this.now - this.dealtAt) / RETURN_SECONDS, 0, 1);
    // 戻り切る前から押して待っていた時も、ここで引き始める
    if (this.phase === "ready" && arrived === 1 && controls.held) this.draw();
    if (this.phase === "draw" && !controls.held) this.letGo();
    if (this.phase === "flight") return;
    const drawing = this.phase === "draw";

    const moved = controls.motion(dt);
    if (this.phase !== "title" && arrived === 1) {
      aim.x = clamp(aim.x + moved.x, -config.AIM_X, config.AIM_X);
      const { CENTER_Y, AIM_Y } = config;
      aim.y = clamp(aim.y + moved.y, CENTER_Y - AIM_Y, CENTER_Y + AIM_Y);
    }
    if (drawing) {
      this.roundTime = Math.min(this.roundTime + dt, config.AIM_SECONDS);
    } else {
      // 引く前は、始まりの位置の前後で小さく揺らす
      const sway = 0.14 + 0.14 * Math.sin(this.now * 1.1);
      this.roundTime += (sway - this.roundTime) * (arrived < 1 ? 1 : approach(6, dt));
    }

    const onLine = new Set(round.shoot(this.roundTime, { x: aim.x, y: aim.y - config.CENTER_Y }));
    this.panes.draw((index, out) => {
      const { x, y } = round.position(index, this.roundTime);
      out.x = x;
      out.y = config.CENTER_Y + y;
      out.lit = onLine.has(index);
      if (arrived < 1) {
        // 奥から順に降りてきて、少し沈んで止まる
        const near = 1 - index / (config.PANES - 1);
        const own = clamp(arrived * 1.7 - 0.7 * near, 0, 1);
        out.y += (1 - own) ** 3 * 30 - Math.sin(own * Math.PI) * 0.9 * own;
      }
      return true;
    });
    const possible = round.best(this.roundTime);
    this.hud.gauge(onLine.size, possible);
    let strain = 0;
    if (drawing) {
      this.announce(possible);
      strain = (this.roundTime / config.AIM_SECONDS) ** 2;
    }

    this.slingshot.step(dt, aim, drawing ? 1 : 0, strain);
    this.rig.aim(dt, aim, drawing ? 1 : 0, arrived ** 3, this.phase === "title");
    if (drawing && this.roundTime >= config.AIM_SECONDS) this.fire();
  }

  /** ゲージの上がり方と残り時間を、音と文字で知らせる */
  private announce(possible: number) {
    const remaining = config.AIM_SECONDS - this.roundTime;
    this.hud.time(remaining, possible >= config.PANES);
    // 1 割上がるごとに、上の音を鳴らす
    const reached = Math.floor((possible / config.PANES) * 10);
    if (reached > this.level && reached >= 5) {
      if (reached >= 10) this.sfx?.maxed();
      else this.sfx?.rise(reached / 10);
    }
    this.level = reached;
    if (remaining < 3 && Math.ceil(remaining) < this.counted) {
      this.counted = Math.ceil(remaining);
      if (this.counted > 0) this.sfx?.countdown();
    }
  }

  // ---- 飛んで、割れる

  private strike(hit: Hit) {
    const last = hit.order === this.flight.hits.length;
    const color = this.panes.colors[hit.index];
    this.broken.add(hit.index);
    const life = last ? 2.6 : 1.3;
    this.shards.burst(hit.center, shatter(hit), color, hit.energy, hit.tempered, life);
    const at = new Vector3(this.aim.x, this.aim.y, hit.center.z);
    const strong = last || hit.tempered;
    this.fx.hit(at, color, hit.energy, hit.tempered, strong);
    this.hud.count(hit.order);
    this.rig.kick(strong ? 0.75 : hit.order === 1 ? 0.6 : 0.3);
    if (last) this.focus.copy(at);
  }

  /** 撃ってから t 秒後の、弾の場所 */
  private readonly path = (t: number, out: Vector3) => {
    const depth = this.flight.depth(t);
    // 革から離れた弾は、最初のガラスまでに狙いの線へ乗る
    const rise = muzzle.y * clamp((depth + 10) / 14, 0, 1) ** 2;
    out.set(this.aim.x, this.aim.y + rise, depth);
  };

  private stepFlight(dt: number) {
    const { flight } = this;
    const { hits, lastAt } = flight;
    const elapsed = this.now - this.phaseAt;
    let slowed = 1;
    if (elapsed <= lastAt) {
      this.flightTime = elapsed;
    } else {
      // 最後の 1 枚の後だけ、時間をゆっくりにしてから戻す
      if (hits.length > 0) {
        const back = clamp((elapsed - lastAt - config.SLOW_MOTION_SECONDS) / 0.4, 0, 1);
        slowed = config.SLOW_MOTION + (1 - config.SLOW_MOTION) * back;
      }
      this.flightTime = Math.max(this.flightTime, lastAt) + dt * slowed;
    }

    while (this.nextSound < hits.length && hits[this.nextSound].at < elapsed + AHEAD) {
      const hit = hits[this.nextSound++];
      const following = hits[this.nextSound];
      this.sfx?.hit(hit, hit.at - elapsed, following ? following.at - hit.at : null);
    }
    // 画面に出るのは次のコマなので、半コマ早く割る
    while (this.nextHit < hits.length && hits[this.nextHit].at <= this.flightTime + dt / 2) {
      this.strike(hits[this.nextHit++]);
    }

    this.drawFlight(dt * slowed);
    // カメラが前へ出るので、手元のパチンコは下へ引っ込める
    this.slingshot.step(dt, low.copy(this.aim).setY(this.aim.y - elapsed * 26), 0, 0);
    if (elapsed <= lastAt) {
      this.path(this.flightTime, low);
      this.rig.chase(dt, low, elapsed / lastAt);
    } else {
      this.rig.linger(dt, this.focus);
    }
    if (elapsed > lastAt + (hits.length > 0 ? 0.75 : 0.1)) this.finish();
  }

  /** 残っているガラスと、弾と、破片と粒。dt は、スローの分だけ縮めた時間 */
  private drawFlight(dt: number) {
    const { position } = this.rig.camera;
    this.slingshot.muzzle(muzzle);
    this.fx.fly(this.path, this.flightTime, position);
    this.shards.step(dt, position.z);
    this.fx.step(dt);
    this.panes.draw((index, out) => {
      const { x, y } = this.round.position(index, this.roundTime);
      out.x = x;
      out.y = config.CENTER_Y + y;
      out.lit = this.flight.struck.has(index);
      return !this.broken.has(index);
    });
  }

  private stepResult(dt: number) {
    this.flightTime += dt;
    this.drawFlight(dt);
    this.rig.linger(dt, this.focus);
    const since = this.now - this.phaseAt;
    const pressed = this.controls.takePress();
    if ((pressed && since > SKIP_AFTER) || since > RESULT_SECONDS) this.toTitle();
  }

  // ---- 1 コマ

  private frame(at: number) {
    const dt = Math.min((at - this.lastFrame) / 1000, 0.1);
    this.lastFrame = at;
    this.now += dt;
    this.sfx?.sync(at);
    if (this.phase === "flight") {
      this.stepFlight(dt);
    } else if (this.phase === "result") {
      this.stepResult(dt);
    } else {
      this.stepAim(dt);
      this.shards.step(dt, Number.POSITIVE_INFINITY);
      this.fx.step(dt);
    }
    this.stage.step(this.rig.camera);
    this.glow.render();
    requestAnimationFrame((next) => this.frame(next));
  }
}

async function main() {
  const [clips] = await Promise.all([loadClips(), loadFonts()]);
  new Game(clips);
}

void main();
