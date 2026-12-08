// THUNDER CURL — headless play-test + screenshot capture.
// Drives the real game in headless Chromium over CDP (Node's built-in
// WebSocket, no extra dependency). Two modes:
//   node play-test.mjs [port]        — full play-through with checks
//   node play-test.mjs shots [port]  — capture screenshots per shots.json
// Fails (exit 1) on any console error, failed request, or failed check.
// Serve the game first: node serve.ts [port]  (default 8080).
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.argv[process.argv[2] === "shots" ? 3 : 2] || 8080);
const MODE = process.argv[2] === "shots" ? "shots" : "play";
const CHROME = `${process.env.HOME}/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`;
const BASE = `http://localhost:${PORT}/game/index.html`;

const failures = [];
const consoleErrors = [];
const failedRequests = [];
function check(name, cond, extra = "") {
  console.log(`${cond ? "PASS" : "FAIL"} ${name}${extra ? " — " + extra : ""}`);
  if (!cond) failures.push(name);
}

let ws;
let msgId = 0;
const pending = new Map();
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++msgId;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evalJs(expression) {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(`evaluate failed: ${JSON.stringify(r.exceptionDetails).slice(0, 400)}`);
  return r.result.value;
}
async function clickAt(x, y) {
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
}
async function keyDown(key, code, keyCode) {
  await send("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode: keyCode });
}
async function keyUp(key, code, keyCode) {
  await send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: keyCode });
}
async function pressKey(key, code, keyCode) {
  await keyDown(key, code, keyCode);
  await keyUp(key, code, keyCode);
}

async function launch() {
  const chrome = spawn(CHROME, [
    "--headless=new", "--disable-gpu", "--no-sandbox",
    "--remote-debugging-port=9222", "--window-size=1280,720",
    "--hide-scrollbars", "about:blank",
  ], { stdio: "ignore" });
  let targets = null;
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch("http://localhost:9222/json/list");
      targets = await res.json();
      break;
    } catch { await sleep(250); }
  }
  if (!targets) throw new Error("chrome devtools endpoint never came up");
  const page = targets.find((t) => t.type === "page");
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id).resolve(msg.result || {});
      pending.delete(msg.id);
    } else if (msg.method === "Runtime.exceptionThrown") {
      consoleErrors.push(JSON.stringify(msg.params.exceptionDetails).slice(0, 300));
    } else if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
      consoleErrors.push(msg.params.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300));
    } else if (msg.method === "Network.loadingFailed") {
      failedRequests.push(msg.params.errorText || "loadingFailed");
    } else if (msg.method === "Network.responseReceived" && msg.params.response.status >= 400) {
      failedRequests.push(`${msg.params.response.status} ${msg.params.response.url}`);
    }
  };
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Network.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  return chrome;
}

async function navigate(url) {
  await send("Page.navigate", { url });
  await sleep(1800);
}

async function shot(name) {
  const r = await send("Page.captureScreenshot", { format: "jpeg", quality: 85 });
  const buf = Buffer.from(r.data, "base64");
  writeFileSync(join(HERE, "screenshots", name), buf);
  console.log(`shot ${name}: ${buf.length} bytes`);
  return buf.length;
}

async function playThrough() {
  await navigate(`${BASE}?seed=7&fastclock=1`);
  check("boot: __game exposed", await evalJs(`!!window.__game`));
  check("boot: menu phase", (await evalJs(`window.__game.phase`)) === "menu");
  check("boot: score 0-0", JSON.stringify(await evalJs(`window.__game.score`)) === "[0,0]");

  // Difficulty keys on the menu.
  await pressKey("3", "Digit3", 51);
  await sleep(300);
  check("menu: key 3 picks World Class", await evalJs(`window.__game.state.difficulty`) === "worldclass");
  await pressKey("2", "Digit2", 50);
  await sleep(300);
  check("menu: key 2 picks Semi-Pro", await evalJs(`window.__game.state.difficulty`) === "semipro");

  // Real mouse click kicks off.
  await clickAt(640, 545);
  await sleep(1500);
  check("kickoff: phase is play", (await evalJs(`window.__game.phase`)) === "play");

  // Known live-play state for the scripted checks: kickoff taker with
  // the ball, clock 0, PLAY phase (the opening is chaotic by design).
  await evalJs(`window.__game.resetPlay()`);
  await sleep(500);
  check("reset: play phase", (await evalJs(`window.__game.phase`)) === "play");
  check("reset: taker has the ball", (await evalJs(`window.__game.state.ball.owner`)) === 5);

  // Move the controlled player with real keys (WASD).
  const x0 = await evalJs(`window.__game.state.home.players[5].x`);
  await keyDown("d", "KeyD", 68);
  await sleep(700);
  await keyUp("d", "KeyD", 68);
  const x1 = await evalJs(`window.__game.state.home.players[5].x`);
  check("controls: D moves player right", x1 > x0, `x ${x0.toFixed(0)} -> ${x1.toFixed(0)}`);

  // Sprint drains stamina.
  const st0 = await evalJs(`window.__game.state.home.players[5].stamina`);
  await keyDown("Shift", "ShiftLeft", 16);
  await keyDown("w", "KeyW", 87);
  await sleep(1200);
  await keyUp("w", "KeyW", 87);
  await keyUp("Shift", "ShiftLeft", 16);
  const st1 = await evalJs(`window.__game.state.home.players[5].stamina`);
  check("stamina: sprint drains", st1 < st0, `${st0.toFixed(0)} -> ${st1.toFixed(0)}`);

  // Switch player with Tab.
  const ctl0 = await evalJs(`window.__game.state.controlledId`);
  await pressKey("Tab", "Tab", 9);
  await sleep(300);
  const ctl1 = await evalJs(`window.__game.state.controlledId`);
  check("controls: Tab switches player", ctl1 !== ctl0, `${ctl0} -> ${ctl1}`);

  // Score a real goal through the shot path (retry: keeper may save).
  // Fresh clock + known state first: the fast clock ends the match in 20s.
  await evalJs(`window.__game.resetPlay()`);
  await sleep(500);
  let scored = false;
  for (let attempt = 1; attempt <= 6 && !scored; attempt++) {
    await evalJs(`window.__game.setDifficulty('amateur')`);
    await evalJs(`window.__game.testShot()`);
    for (let i = 0; i < 20; i++) {
      await sleep(200);
      const ph = await evalJs(`window.__game.phase`);
      if (ph === "goal") { scored = true; break; }
      if (ph !== "play") break;
    }
    if (!scored) await sleep(500);
  }
  check("goal: real shot scores (<=6 attempts)", scored);
  check("goal: score is 1-0", JSON.stringify(await evalJs(`window.__game.score`)) === "[1,0]");
  check("goal: banner shows", await evalJs(`!!window.__game.state.banner`));

  // Celebration ends, kickoff resumes play.
  await sleep(3000);
  check("goal: play resumes after celebration", (await evalJs(`window.__game.phase`)) === "play" || (await evalJs(`window.__game.phase`)) === "kickoff");

  // Help overlay toggles.
  await pressKey("h", "KeyH", 72);
  await sleep(300);
  check("help: H opens help", await evalJs(`window.__game.state.helpOpen`) === true);
  await pressKey("h", "KeyH", 72);
  await sleep(300);

  // Penalties: fresh page, straight to the shootout.
  await navigate(`${BASE}?seed=7&fastclock=1`);
  await clickAt(640, 545);
  await sleep(1200);
  await evalJs(`window.__game.toPenalties()`);
  await sleep(400);
  check("penalties: phase reached", (await evalJs(`window.__game.phase`)) === "penalties");
  const pen = await evalJs(`window.__game.takePenalty(1150, 300, 0.9)`);
  check("penalties: shot resolves", !!pen && typeof pen.scored === "boolean", JSON.stringify(pen));
  check("penalties: 2D aim reads top bin", !!pen && pen.height === "top" && pen.heightLabel === "TOP BIN", JSON.stringify(pen));
  check("penalties: keeper commits to a height", !!pen && ["top", "mid", "low"].includes(pen.diveHeight));

  // Offside: fresh page, straight into the posed flag via the debug API.
  await navigate(`${BASE}?seed=7&fastclock=1`);
  await clickAt(640, 545);
  await sleep(1200);
  const off = await evalJs(`window.__game.testOffside()`);
  check("offside: pass to an offside mate is flagged", !!off && off.flagged === true, JSON.stringify(off));
  check("offside: indirect free kick awarded", !!off && off.setPiece === "free kick", JSON.stringify(off));
  check("offside: offsides counted", !!off && off.offsides === 1, JSON.stringify(off));

  // Fouls & cards: fresh page, reckless slide + double-yellow path.
  await navigate(`${BASE}?seed=7&fastclock=1`);
  await clickAt(640, 545);
  await sleep(1200);
  const foul = await evalJs(`window.__game.testFoul()`);
  check("foul: reckless slide is whistled", !!foul && foul.fouled === true, JSON.stringify(foul));
  check("foul: free kick awarded", !!foul && foul.setPiece === "free kick", JSON.stringify(foul));
  check("foul: banner names the call", !!foul && /FOUL|YELLOW|RED/.test(foul.banner ?? ""), JSON.stringify(foul));
  const cards = await evalJs(`window.__game.testCards()`);
  check("cards: second yellow is a red", !!cards && cards.secondSentOff === true, JSON.stringify(cards));
  check("cards: sent off + reds counted", !!cards && cards.sentOff === true && cards.reds === 1, JSON.stringify(cards));

  // In-play penalty: a foul in the box is a spot kick, not a free kick.
  await navigate(`${BASE}?seed=7&fastclock=1`);
  await clickAt(640, 545);
  await sleep(1200);
  const spot = await evalJs(`window.__game.testSpotKick()`);
  check("spotkick: foul in the box is a penalty", !!spot && spot.inBox === true && spot.spotKick === true, JSON.stringify(spot));
  check("spotkick: penalties phase", !!spot && spot.phase === "penalties", JSON.stringify(spot));
  const spotShot = await evalJs(`window.__game.takePenalty(1200, 312, 0.9)`);
  check("spotkick: spot kick resolves", !!spotShot && typeof spotShot.scored === "boolean", JSON.stringify(spotShot));
  await sleep(2000); // result holds 1.4 s, then the match resumes
  const spotPhase = await evalJs(`window.__game.phase`);
  const spotPen = await evalJs(`window.__game.state.penalties`);
  check("spotkick: match resumes after the kick", (spotPhase === "goal" || spotPhase === "setpiece") && spotPen === null, `phase=${spotPhase}`);

  // Full-time screen via the real clock path (fast clock: 20 s).
  await navigate(`${BASE}?seed=7&fastclock=1`);
  await clickAt(640, 545);
  await sleep(1200);
  await evalJs(`window.__game.forceGoal(0)`);
  await sleep(3000); // celebration + kickoff
  await evalJs(`window.__game.forceFullTime()`);
  await sleep(500);
  check("ending: full-time phase", (await evalJs(`window.__game.phase`)) === "fulltime");
  check("ending: winner is home", await evalJs(`window.__game.state.winner`) === 0);

  check("no console errors", consoleErrors.length === 0, consoleErrors.join(" | ").slice(0, 300));
  check("no failed requests", failedRequests.length === 0, failedRequests.join(" | ").slice(0, 300));
}

async function captureShots() {
  const shots = JSON.parse(readFileSync(join(HERE, "shots.json"), "utf8"));
  for (const s of shots) {
    await navigate(`${BASE}${s.query}`);
    await sleep(600);
    const bytes = await shot(s.name);
    check(`screenshot ${s.name} <= 256 KiB`, bytes <= 262144, `${bytes} bytes`);
    check(`screenshot ${s.name} >= 70 KiB (dense frame)`, bytes >= 71680, `${bytes} bytes`);
  }
  check("no console errors during shots", consoleErrors.length === 0, consoleErrors.join(" | ").slice(0, 300));
  check("no failed requests during shots", failedRequests.length === 0, failedRequests.join(" | ").slice(0, 300));
}

let chrome = null;
try {
  chrome = await launch();
  if (MODE === "shots") await captureShots();
  else await playThrough();
} catch (err) {
  console.error("ERROR", err);
  failures.push(`exception: ${err.message}`);
} finally {
  if (ws) ws.close();
  if (chrome) chrome.kill();
}
console.log(failures.length === 0 ? "ALL PASS" : `FAILURES: ${failures.join("; ")}`);
process.exit(failures.length === 0 ? 0 : 1);
