// 入口と、1 周の進行。
//   title   栓が全部詰まった板と START（START は共通の枠が出す）
//   ready   カメラが寄る
//   play    つまんで、ゆっくり引いて、抜く。時間切れか、栓が無くなるまで
//   over    「TIME'S UP!」
//   result  抜いた栓が 1 本ずつ並んで数え上げられる。押すか、しばらく待つと title へ
//
// 1 本の栓は full → held →（抜けた）popping → empty、（ちぎれた）torn、（途中で放した）back → full と変わる。

import { Color, NeutralToneMapping, Vector3, WebGLRenderer } from "three";
import { createLoop } from "../../../shared/loop";
import { Board, type Kit, type Slot } from "./board";
import { Rig } from "./camera";
import { config } from "./config";
import { Controls, type Point } from "./controls";
import { Fx } from "./fx";
import { Hud, loadFonts, TITLE } from "./hud";
import { Lineup, type Popped } from "./lineup";
import { gummyMaterial, palette, rubberMaterial } from "./look";
import { Loose } from "./loose";
import { approach, between, clamp } from "./math";
import { NECK_AT, Plug, plugLength, stillGeometry, stubGeometry } from "./plug";
import { Pull } from "./pull";
import { type Clips, loadClips, openAudio, Sfx } from "./sfx";
import { Stage } from "./stage";

/** 同時に伸び縮みできる栓の数（つまんでいる物と、飛んでいる物） */
const LIVES = 5;
/** 押した場所から、これより近い栓をつまむ。隣の栓との間隔に対する割合 */
const PICK_MOUSE = 0.55;
const PICK_TOUCH = 0.8;
const OVER_SECONDS = 1;
/** 結果を見せ始めるまで・押して進めるようになるまで・押さなくても進むまで */
const RESULT_DELAY = 0.45;
const RESULT_READ = 0.5;
const RESULT_LIMIT = 6;
/** これより縦に長い画面は、縦持ちの並びにする */
const TALL_ASPECT = 0.8;

/** 指で遊ぶ端末か */
const coarse = matchMedia("(pointer: coarse)");
const WHITE = new Color(1, 1, 1);
const mouth = new Vector3();
const middle = new Vector3();
const from = new Vector3();
const to = new Vector3();

class Game {
  private readonly renderer = new WebGLRenderer({ antialias: true });
  private readonly stage = new Stage(this.renderer);
  private readonly rig: Rig;
  private readonly fx: Fx;
  private readonly controls: Controls;
  private readonly hud = new Hud();
  private readonly loop = createLoop({
    title: TITLE,
    how: "Pull slowly... then POP! Yank it and it snaps.",
    onStart: () => this.begin(),
  });
  private sfx: Sfx | null = null;
  private readonly kit: Kit;
  private board: Board;

  private phase: "title" | "ready" | "play" | "over" | "result" = "title";
  /** 進んだ時間の合計。画面が隠れている間は止まる */
  private now = 0;
  private phaseAt = 0;
  private lastFrame = 0;
  private nextIdle = 0;
  /** 0 になるまで、栓とゴムが止まる */
  private freeze = 0;

  private popped: Popped[] = [];
  private torn = 0;
  private best = 0;
  /** 間を空けずに続けて抜いた数と、最後に抜いた時刻 */
  private chain = 0;
  private lastPopAt = 0;
  /** 残り時間の、最後に知らせた秒 */
  private counted = 0;
  private lineup: Lineup | null = null;
  /** 結果が出そろった時刻 */
  private verdictAt = 0;

  private readonly idle: Plug[];
  private readonly flying: Loose[] = [];
  /** 抜けた後、まだ手に付いている栓 */
  private carried: Loose | null = null;
  private holding: Slot | null = null;
  private lockedUntil = 0;
  /** 押した時の、画面の場所と頭の場所。指の動きを頭の動きへ縮める割合 */
  private pressed: Point = { x: 0, y: 0 };
  private readonly gripFrom = new Vector3();
  private gain = 1;

  constructor(private readonly clips: Clips) {
    const { renderer, stage } = this;
    renderer.toneMapping = NeutralToneMapping;
    renderer.toneMappingExposure = 1;
    document.body.prepend(renderer.domElement);
    this.kit = {
      stills: config.PLUGS.map(stillGeometry),
      stub: stubGeometry(),
      gummies: palette.plugs.map((color) => gummyMaterial(color, stage.key)),
      rubber: rubberMaterial(stage.key),
    };
    const live = gummyMaterial(null, stage.key);
    this.idle = Array.from({ length: LIVES }, () => new Plug(live));
    stage.scene.add(...this.idle.map((plug) => plug.mesh));
    this.fx = new Fx(stage.scene, gummyMaterial(WHITE, stage.key));
    this.board = new Board(stage.scene, this.layout(), this.kit);
    this.rig = new Rig(this.board.layout);
    this.controls = new Controls(
      renderer.domElement,
      (at) => this.press(at),
      () => this.letGo(),
    );
    window.addEventListener("resize", () => this.resize());
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) this.sfx?.pause();
    });
    this.resize();
    this.board.refill(this.now);
    requestAnimationFrame((at) => {
      this.lastFrame = at;
      this.frame(at);
    });
  }

  private layout() {
    const tall = window.innerWidth / window.innerHeight < TALL_ASPECT;
    return tall ? config.LAYOUTS.tall : config.LAYOUTS.wide;
  }

  private resize() {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.rig.resize(window.innerWidth, window.innerHeight);
    if (this.phase === "title") this.arrange();
  }

  /** 画面の向きに合わせて、板の並びを替える。遊んでいる間は替えない */
  private arrange() {
    const layout = this.layout();
    if (this.board.layout === layout) return;
    this.board.dispose();
    this.board = new Board(this.stage.scene, layout, this.kit);
    this.rig.use(layout);
    this.board.refill(this.now);
  }

  private enter(phase: Game["phase"]) {
    this.phase = phase;
    this.phaseAt = this.now;
  }

  // ---- 1 周の進行

  private begin() {
    this.sfx ??= new Sfx(openAudio(), this.clips);
    this.popped = [];
    this.torn = 0;
    this.chain = 0;
    this.lastPopAt = Number.NEGATIVE_INFINITY;
    this.counted = config.ROUND_SECONDS;
    this.rig.go(this.board.layout.play, 5);
    this.hud.ready();
    this.sfx.ready();
    this.enter("ready");
  }

  private finish(cleared: boolean) {
    this.letGo();
    this.hud.over(cleared);
    this.sfx?.timeUp();
    this.enter("over");
  }

  private showResult() {
    const { layout, rubber } = this.board;
    this.hud.result();
    this.rig.go(layout.result, 4.5);
    this.verdictAt = 0;
    this.lineup = new Lineup(
      this.stage.scene,
      this.popped,
      this.kit,
      -rubber.outerZ - 5.65,
      layout.result.width * 0.94,
      this.now + RESULT_DELAY,
      (count, { color }) => {
        this.hud.tally(count, palette.plugs[color]);
        this.sfx?.tally(count);
      },
    );
    this.enter("result");
  }

  private stepResult() {
    const since = this.now - this.phaseAt;
    const lined = this.lineup?.step(this.now) ?? true;
    if (this.verdictAt === 0) {
      if (!lined || since < RESULT_DELAY + 0.2) return;
      const count = this.popped.length;
      const isBest = count > this.best;
      this.best = Math.max(this.best, count);
      this.hud.verdict(count, this.torn, this.best, isBest);
      this.sfx?.verdict(count, isBest);
      this.verdictAt = this.now;
    } else if (this.now - this.verdictAt > RESULT_LIMIT) {
      this.toTitle();
    } else if (this.now - this.verdictAt > RESULT_READ) {
      this.hud.next(`${coarse.matches ? "Tap" : "Click"} to continue`);
    }
  }

  private toTitle() {
    this.lineup?.dispose();
    this.lineup = null;
    this.hud.title();
    this.enter("title");
    this.arrange();
    this.board.refill(this.now);
    this.rig.go(this.board.layout.title, 4);
    this.loop.finish(this.best > 0 ? `BEST ${this.best}` : "");
  }

  private stepPhase() {
    const since = this.now - this.phaseAt;
    if (this.phase === "title") {
      // 触る前から、柔らかいことが分かるように
      if (this.now < this.nextIdle) return;
      this.nextIdle = this.now + between(0.9, 1.7);
      const { slots, rubber } = this.board;
      rubber.poke(slots[Math.floor(between(0, slots.length))].pore, between(0.2, 0.4));
    } else if (this.phase === "ready" && since >= config.READY_SECONDS) {
      this.hud.go();
      if (this.best === 0) {
        this.hud.hint(`Hold a plug and ${coarse.matches ? "slide" : "drag"} up, slowly`);
      }
      this.sfx?.go();
      this.enter("play");
    } else if (this.phase === "play") {
      const remaining = config.ROUND_SECONDS - since;
      const seconds = Math.max(Math.ceil(remaining), 0);
      this.hud.time(remaining / config.ROUND_SECONDS, String(seconds));
      if (seconds < this.counted) {
        this.counted = seconds;
        if (seconds > 0 && seconds <= 3) this.sfx?.tick();
      }
      const cleared = this.board.slots.every(({ state }) => state === "empty" || state === "torn");
      if (remaining <= 0 || cleared) this.finish(cleared);
    } else if (this.phase === "over" && since >= OVER_SECONDS) {
      this.showResult();
    } else if (this.phase === "result") {
      this.stepResult();
    }
  }

  // ---- つまむ・引く・抜く

  private press(at: Point) {
    if (this.phase === "result") {
      if (this.verdictAt > 0 && this.now - this.verdictAt > RESULT_READ) this.toTitle();
      return;
    }
    if (this.phase !== "play" || this.holding !== null || this.carried !== null) return;
    if (this.now < this.lockedUntil) return;
    const { touch } = this.controls;
    const slot = this.board.pick(at, touch ? PICK_TOUCH : PICK_MOUSE, this.rig);
    if (slot === null) return;

    if (slot.state === "full") {
      // 全部使っている時は、一番先に飛んで行った物を取り上げる
      const plug = this.idle.pop() ?? this.flying.shift()?.plug;
      if (plug === undefined) return;
      const kind = config.PLUGS[slot.kind];
      plug.wear(kind, palette.plugs[slot.color]);
      slot.plug = plug;
      slot.pull = new Pull(kind);
      slot.grip.copy(slot.home);
      this.board.rubber.poke(slot.pore, 0.35);
    }
    slot.state = "held";
    this.holding = slot;
    this.pressed = at;
    this.gripFrom.copy(slot.grip);
    // マウスは 1:1 で付いていく。指は、画面が小さいほど縮めて細かく引けるようにする
    this.rig.onPlane(at.x, at.y, slot.home.z, from);
    this.rig.onPlane(at.x, at.y - 1, slot.home.z, to);
    this.gain = touch ? Math.min(config.TOUCH_REACH / to.distanceTo(from), 1) : 1;
    this.sfx?.grab(slot.kind);
    this.fx.ridge(0);
    this.rig.leanTo(0, slot.home);
  }

  private letGo() {
    if (this.carried !== null) this.toss(this.carried);
    this.carried = null;
    const slot = this.holding;
    if (slot?.state !== "held") return;
    slot.state = "back";
    this.holding = null;
    this.rig.leanTo(0);
    this.sfx?.letGo(slot.pull?.tension ?? 0);
  }

  /** 抜けた栓を、画面の上の数字へ飛ばす */
  private toss(loose: Loose) {
    const { x, y } = this.hud.countAt();
    loose.send(this.rig.into(x, y, 0.7, to));
    this.flying.push(loose);
    this.sfx?.toss();
  }

  /** つまんだ所から、指やマウスが動いた先 */
  private reach(z: number): Vector3 | null {
    const { at } = this.controls;
    if (at === null) return null;
    this.rig.onPlane(this.pressed.x, this.pressed.y, z, from);
    this.rig.onPlane(at.x, at.y, z, to);
    return to.sub(from).multiplyScalar(this.gain).add(this.gripFrom);
  }

  private stepHeld(slot: Slot, pull: Pull, dt: number) {
    const hand = this.reach(slot.home.z);
    if (hand !== null) {
      hand.y = Math.max(hand.y, slot.home.y - 0.1);
      const lag = this.controls.touch ? config.HAND_LAG_TOUCH : config.HAND_LAG_MOUSE;
      slot.grip.lerp(hand, approach(1 / lag, dt));
    }
    if (slot.state === "popping") return;
    const before = pull.ridges;
    const outcome = pull.step(slot.grip.distanceTo(slot.home), dt);
    if (outcome === "tear") {
      this.tear(slot);
      return;
    }
    if (outcome === "pop") {
      // 玉がふちを越えた。抜ける音を先に予約して、ほんの一瞬、音を止めて待つ
      slot.state = "popping";
      slot.popAt = this.now + config.POP_DELAY;
      slot.power = pull.tension;
      this.chain = slot.popAt - this.lastPopAt <= config.CHAIN_SECONDS ? this.chain + 1 : 1;
      this.lastPopAt = slot.popAt;
      this.sfx?.pop(slot.kind, slot.power, this.chain, config.POP_DELAY);
    } else if (pull.ridges > before) {
      this.sfx?.ridge(pull.out / pull.kind.body, pull.tension);
      this.fx.ridge(pull.tension);
    }
    this.rig.leanTo(0.35 + 0.65 * pull.tension);
  }

  /** 穴の外に見えている長さ。抜ける直前は、玉がふちに押し出されるように加速して出てくる */
  private shown(slot: Slot, pull: Pull): number {
    if (slot.state !== "popping") return pull.shown;
    const { body } = pull.kind;
    const t = clamp(1 - (slot.popAt - this.now) / config.POP_DELAY, 0, 1);
    return body + (plugLength(pull.kind) - body) * t * t;
  }

  /** 引っぱられている栓に合わせて、まわりのゴムを動かす */
  private stretchRubber(slot: Slot, pull: Pull, plug: Plug) {
    const { body, bulb } = pull.kind;
    const shown = this.shown(slot, pull);
    // 口の一番高い所が、その高さの栓の太さにぴったり張り付くようにする
    const radius = Math.max(plug.widthAt(shown - 0.25) * 0.97 - 0.12, 0.26);
    // 玉が下から近づくと、口より先にまわりのゴムがもこっと膨らむ
    const near = clamp(1 - (body - shown) / 2.6, 0, 1);
    const aside = (slot.grip.x - slot.home.x) * 0.14;
    this.board.rubber.pull(slot.pore, pull.lift, aside, 0, radius, 0.62 * bulb * near * near);
  }

  private drawPulled(slot: Slot, pull: Pull, plug: Plug) {
    const hole = this.board.rubber.mouth(slot.pore, mouth);
    const shown = this.shown(slot, pull);
    // 張りが強いほど、こらえるように震える
    const shiver = Math.max(pull.tension - 0.55, 0) * 0.13;
    const t = this.now * 70;
    to.copy(slot.grip);
    to.x += (Math.sin(t * 1.31) + Math.sin(t * 2.17)) * shiver;
    to.y += (Math.sin(t * 1.53) + Math.sin(t * 1.97)) * shiver;
    const slack = Math.max(shown - to.distanceTo(mouth), 0);
    const neck = slot.state === "popping" ? 0 : clamp((pull.tension - 0.62) / 0.38, 0, 1);
    plug.hold(mouth, hole, to, shown, slack, neck);
  }

  /** 栓が穴から離れた。残っていた伸びと、頭の向きを返す */
  private detach(slot: Slot, length: number): { up: Vector3; stretch: number } {
    this.board.rubber.mouth(slot.pore, mouth);
    const up = slot.grip.clone().sub(mouth);
    const stretch = up.length() / length;
    slot.plug = null;
    slot.pull = null;
    this.holding = null;
    this.rig.leanTo(0);
    return { up: up.normalize(), stretch };
  }

  /** 穴と、揺れる栓と、次に狙う栓に重ならないように、手前の行との間へ言葉を出す */
  private say(slot: Slot, text: string, color: string, size: number) {
    middle.copy(slot.home).setZ(slot.home.z + 2.5);
    this.hud.word(this.rig.toScreen(middle), text, color, size);
  }

  /** スポッ。見た目・カメラ・振動・数字を、予約した音と同じ瞬間にそろえる */
  private burst(slot: Slot, plug: Plug) {
    const { power, kind } = slot;
    const { body, thick } = config.PLUGS[kind];
    const color = palette.plugs[slot.color];
    const { up, stretch } = this.detach(slot, body);
    slot.state = "empty";
    this.freeze = config.POP_FREEZE;
    this.popped.push({ kind, color: slot.color });

    this.board.rubber.release(slot.pore, 0.75 + 0.6 * power, true);
    this.fx.pop(mouth, color, power, thick);
    this.rig.kick(0.55 + 0.45 * power, between(-0.5, 0.5));
    this.hud.count(this.popped.length, color);
    this.hud.hint("");
    this.say(
      slot,
      ["PLOP!", "POP!", "PIP!"][kind],
      color.clone().lerp(WHITE, 0.3).getStyle(),
      0.85 + 0.3 * power,
    );

    const loose = Loose.pop(plug, slot.grip, up, clamp(stretch, 1, 2), power);
    if (this.controls.at === null) this.toss(loose);
    else this.carried = loose;
  }

  private tear(slot: Slot) {
    const { plug, pull } = slot;
    if (plug === null || pull === null) return;
    const color = palette.plugs[slot.color];
    const { up, stretch } = this.detach(slot, Math.max(pull.shown, 0.3));
    slot.state = "torn";
    this.lockedUntil = this.now + config.TEAR_LOCK;
    this.freeze = config.TEAR_FREEZE;
    this.torn++;

    const cut = Math.max(pull.shown * NECK_AT, 0.25);
    this.flying.push(Loose.tear(plug, slot.grip, up, clamp(stretch, 1, 2.2), cut));
    this.board.rubber.release(slot.pore, 1.1, false);
    slot.pore.color = null;
    this.fx.tear(middle.lerpVectors(slot.grip, mouth, 0.5), color);
    this.rig.kick(-0.5, between(0.6, 1) * (Math.random() < 0.5 ? -1 : 1));
    this.say(slot, "SNAP!", "rgb(196 190 226)", 0.85);
    this.sfx?.tear();
  }

  // ---- 1 コマ

  /** 栓とゴム。手応え → ゴム → 栓の順に決めると、栓とふちがずれない */
  private stepBoard(dt: number) {
    const { slots, rubber } = this.board;
    for (const slot of slots) {
      if (slot.pull === null || slot.plug === null) continue;
      if (slot.state === "back") {
        const aside = slot.grip.sub(slot.home);
        const done = slot.pull.retract(dt);
        if (aside.lengthSq() < 1e-4) aside.set(0, 1, 0);
        aside.setLength(slot.pull.reach).add(slot.home);
        if (done) {
          slot.plug.mesh.visible = false;
          this.idle.push(slot.plug);
          slot.plug = null;
          slot.pull = null;
          slot.state = "full";
          rubber.release(slot.pore, 0.25, false);
          continue;
        }
      } else if (slot.state === "popping" && this.now >= slot.popAt - dt / 2) {
        // 画面に出るのは次のコマなので、半コマ早く抜く
        this.burst(slot, slot.plug);
        continue;
      } else {
        this.stepHeld(slot, slot.pull, dt);
      }
      if (slot.pull !== null && slot.plug !== null) this.stretchRubber(slot, slot.pull, slot.plug);
    }
    const held = this.holding?.state === "held" ? this.holding.pull : null;
    this.sfx?.strain(held?.tension ?? 0, held?.slip ?? 0);

    rubber.step(dt);
    for (const slot of slots) {
      if (slot.pull !== null && slot.plug !== null) this.drawPulled(slot, slot.pull, slot.plug);
    }
    const { hover, at } = this.controls;
    const aiming = this.phase === "play" && hover !== null && at === null;
    const hot = aiming ? this.board.pick(hover, PICK_MOUSE, this.rig) : null;
    const holding = this.holding !== null || this.carried !== null;
    this.renderer.domElement.style.cursor = holding ? "grabbing" : hot !== null ? "grab" : "";
    this.board.settle(this.now, dt, hot);
  }

  private stepLoose(dt: number) {
    if (this.carried !== null) {
      const hand = this.reach(this.gripFrom.z);
      if (hand !== null) {
        middle.lerpVectors(this.carried.at, hand, approach(1 / 0.04, dt));
        this.carried.follow(middle, dt);
      }
      this.carried.step(dt);
    }
    for (const loose of [...this.flying]) {
      if (!loose.step(dt)) continue;
      this.flying.splice(this.flying.indexOf(loose), 1);
      loose.plug.mesh.visible = false;
      this.idle.push(loose.plug);
    }
  }

  private frame(at: number) {
    const dt = Math.min((at - this.lastFrame) / 1000, 0.1);
    this.lastFrame = at;
    this.now += dt;
    this.sfx?.sync(at);
    this.rig.step(dt);
    this.freeze = Math.max(this.freeze - dt, 0);
    const moving = this.freeze > 0 ? 0 : dt;
    this.stepPhase();
    this.stepBoard(moving);
    this.stepLoose(moving);
    this.fx.step(dt, this.rig.camera);
    this.renderer.render(this.stage.scene, this.rig.camera);
    requestAnimationFrame((next) => this.frame(next));
  }
}

async function main() {
  const [clips] = await Promise.all([loadClips(), loadFonts()]);
  new Game(clips);
}

void main();
