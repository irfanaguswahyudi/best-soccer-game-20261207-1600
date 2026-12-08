// THUNDER CURL — main: boot, game loop, match state machine, player
// controls and the penalty shootout. Imports every module; this is the
// only file that touches the DOM.
import { VIEW_W, VIEW_H, PITCH, TUNE, TEAM_HOME, TEAM_AWAY, DIFFICULTY } from "./config.js";
import {
  PHASE, createMatch, teamOf, allPlayers, goalCenterX, goalCenterY,
  controlledPlayer, nearestToBall, resetKickoff, advanceClock, endMatch,
  pushEvent, setBanner, applyStamina, staminaFactor, startPenalties,
} from "./state.js";
import { stepBall, goalCheck, ballOutStatus, computeXg } from "./physics.js";
import { updateAI, switchControl, steerPlayer } from "./ai.js";
import { tryPass, tryThroughBall, tryShoot, tryChipShot, tryTackle, awardFoul, awardPenaltyKick, finishSpotKick, doThrowIn, doCorner, doGoalKick, awardGoal, takePenaltyShot } from "./actions.js";
import { drawMatch } from "./render.js";
import { createAudio } from "./audio.js";
import { createInput } from "./input.js";
import { createShotMatch } from "./capture-scenes.js";
import { commentaryFor, setCommentary, tickCommentary } from "./commentary.js";

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const statusEl = document.getElementById("status");
const params = new URLSearchParams(location.search);
const audio = createAudio();
const input = createInput(canvas);

let match;
const shotName = params.get("shot");
const STAGED = !!shotName; // staged screenshot: render the posed state, freeze the sim
if (shotName) {
  match = createShotMatch(shotName, Number(params.get("seed") || 7));
} else {
  match = createMatch({ seed: Number(params.get("seed") || 7), fastClock: params.get("fastclock") === "1" });
}
match.fastClock = match.fastClock || params.get("fastclock") === "1";

const view = { now: 0, charge: 0, charging: false, aimX: 640, aimY: 360 };

function otherTeam(t) {
  return t === TEAM_HOME ? TEAM_AWAY : TEAM_HOME;
}

function startMatch() {
  audio.unlock();
  audio.startCrowd();
  audio.whistle();
  resetKickoff(match, TEAM_HOME, true);
  match.phase = PHASE.KICKOFF;
  match.phaseT = 0;
  setCommentary(match, commentaryFor(match, "kickoff"));
  pushEvent(match, "KICK-OFF — Thunder vs Storm under the lights", "info");
  updateStatus();
}

function updateStatus() {
  if (!statusEl) return;
  statusEl.textContent = `${match.home.def.name} ${match.home.goals}, ${match.away.def.name} ${match.away.goals}, minute ${match.minute}, phase ${match.phase}`;
}

// Ball pickup: a loose slow ball near a player is theirs.
function pickupBall(dt) {
  const b = match.ball;
  if (b.owner >= 0) return;
  if (Math.hypot(b.vx, b.vy) > 380) return;
  let best = null;
  let bestD = 22;
  for (const p of allPlayers(match)) {
    if (p.sentOff) continue;
    const d = Math.hypot(p.x - b.x, p.y - b.y);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  if (!best) return;
  b.owner = best.id;
  b.loose = false;
  b.vx = 0; b.vy = 0; b.curl = 0;
  best.hasBall = true;
  b.lastTouch = best.id;
  if (best.team === TEAM_HOME) {
    for (const p of match.home.players) p.controlled = false;
    best.controlled = true;
    match.controlledId = best.id;
  }
  // A pass that arrives counts as completed.
  if (match.passTarget === best.id) {
    teamOf(match, best.team).passesDone += 1;
    match.passTarget = -1;
  }
}

function handleBallOut() {
  const out = ballOutStatus(match.ball);
  if (!out) return;
  const last = match.ball.lastTouch;
  const lastTeam = last >= 0 ? allPlayers(match).find((p) => p.id === last)?.team ?? TEAM_HOME : TEAM_HOME;
  const b = match.ball;
  if (out.type === "throw") {
    // End-line outs are corners or goal kicks, not throw-ins.
    if (b.x < PITCH.x || b.x > PITCH.x + PITCH.w) {
      const attackingRight = b.x > PITCH.x + PITCH.w;
      const attackingTeam = attackingRight ? TEAM_HOME : TEAM_AWAY;
      const defendingTeam = otherTeam(attackingTeam);
      if (lastTeam === attackingTeam) {
        doGoalKick(match, defendingTeam);
      } else {
        doCorner(match, attackingTeam, out.y < goalCenterY());
      }
    } else {
      doThrowIn(match, otherTeam(lastTeam), b.x, b.y);
    }
    match.shotInFlight = null;
  }
}

function handleGoal() {
  const g = goalCheck(match.ball);
  if (!g) return;
  const scoring = g === "goal-home" ? TEAM_HOME : TEAM_AWAY;
  const wasShot = !!match.shotInFlight;
  awardGoal(match, scoring);
  audio.cheer(true);
  audio.whistle();
  setCommentary(match, commentaryFor(match, "goal"));
  if (!wasShot) setCommentary(match, "A scrappy one — but they all count!");
  updateStatus();
}

function updateControlled(dt) {
  const p = controlledPlayer(match);
  const mv = input.moveVector();
  const sprint = input.isDown("Shift") && mv.active && p.stamina > 1;
  p.sprinting = sprint;
  const speed = (sprint ? TUNE.sprintSpeed : TUNE.walkSpeed) * staminaFactor(p);
  if (mv.active) {
    p.vx += (mv.x * speed - p.vx) * Math.min(1, 12 * dt);
    p.vy += (mv.y * speed - p.vy) * Math.min(1, 12 * dt);
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.x = Math.max(PITCH.x + 4, Math.min(PITCH.x + PITCH.w - 4, p.x));
    p.y = Math.max(PITCH.y + 4, Math.min(PITCH.y + PITCH.h - 4, p.y));
  } else {
    p.vx *= 0.85;
    p.vy *= 0.85;
  }
  applyStamina(p, dt, sprint);
  if (p.tackleCd > 0) p.tackleCd -= dt;
  if (p.sliding > 0) p.sliding -= dt;

  // Aim follows the mouse; curl direction comes from the aim's offset
  // from the straight line to the goal centre.
  view.aimX = input.mouseX;
  view.aimY = input.mouseY;
  match.aimX = view.aimX;
  match.aimY = view.aimY;

  const hasBall = match.ball.owner === p.id;
  if (hasBall) {
    match.ball.x = p.x + (p.team === TEAM_HOME ? 14 : -14);
    match.ball.y = p.y + 4;
    match.ball.vx = 0;
    match.ball.vy = 0;
  }
  view.charging = input.mouseDown && hasBall;
  view.charge = view.charging ? input.charge(TUNE.chargeTime) : 0;
  if (view.charging) match.charge = view.charge;

  if (input.wasPressed(" ")) {
    if (hasBall && tryPass(match, p)) audio.kick(0.6);
  }
  if (input.wasPressed("x")) {
    if (hasBall && tryThroughBall(match, p)) audio.kick(0.7);
  }
  if (input.wasPressed("s")) {
    if (tryTackle(match, p, input.isDown("Shift"))) audio.kick(0.5);
  }
  // Chip shot: C lobs it over the keeper — high, slow, no curl.
  if (input.wasPressed("c")) {
    if (hasBall) {
      const chip = tryChipShot(match, p, view.aimX, view.aimY, 0.7);
      if (chip) {
        audio.kick(0.6);
        setCommentary(match, "He dinks it — the chip is on!");
      }
    }
  }
  if (input.wasPressed("Tab") || input.wasPressed("q")) switchControl(match);
  // Release to shoot: mouse went up after a charge. A quick tap is a
  // flat DRIVEN shot (no curl); a hold is the charged curl.
  if (!input.mouseDown && match.wasCharging && hasBall) {
    const power = Math.max(0.25, match.charge || 0.5);
    const gx = goalCenterX(p.team);
    const gy = goalCenterY();
    const cross = (gx - p.x) * (view.aimY - p.y) - (gy - p.y) * (view.aimX - p.x);
    const curlDir = Math.max(-1, Math.min(1, cross / 60000));
    const driven = power < 0.35;
    const shot = tryShoot(match, p, view.aimX, view.aimY, power, driven ? 0 : curlDir, driven ? "driven" : "curl");
    if (shot) {
      audio.kick(power);
      setCommentary(match, driven ? "Driven low — flat and hard at the corner!"
        : power > 0.85 ? "HE'S WOUND IT UP — TOP BIN ATTEMPT!" : "Shot away — curling toward the corner!");
    }
  }
  match.wasCharging = view.charging;
}

function updatePlay(dt) {
  advanceClock(match, dt);
  if (match.phase !== PHASE.PLAY) return; // clock ended the period
  updateControlled(dt);
  updateAI(match, dt);
  if (match.offsideLine) {
    match.offsideLine.t -= dt;
    if (match.offsideLine.t <= 0) match.offsideLine = null;
  }
  stepBall(match.ball, dt);
  pickupBall(dt);
  // Ball follows the carrier.
  const owner = match.ball.owner >= 0 ? allPlayers(match).find((p) => p.id === match.ball.owner) : null;
  if (owner) {
    match.ball.x = owner.x + (owner.team === TEAM_HOME ? 14 : -14);
    match.ball.y = owner.y + 4;
    match.ball.z = 0;
  }
  // A shot that sails over the bar with no touch: near miss.
  if (match.shotInFlight && Math.hypot(match.ball.vx, match.ball.vy) < 60) {
    setCommentary(match, commentaryFor(match, "near"));
    match.shotInFlight = null;
  }
  handleGoal();
  if (match.phase === PHASE.PLAY) handleBallOut();
  // Crowd excitement decays; banner clock advances. The goal banner
  // clears fast (~1.8 s) so the action is never hidden behind it.
  match.crowd = Math.max(0.25, match.crowd - dt * 0.12);
  match.crowdWave = Math.max(0, match.crowdWave - dt * 0.3);
  if (match.banner && !match.banner.sticky) {
    match.banner.t += dt;
    if (match.banner.t > 1.8) match.banner = null;
  }
  tickCommentary(match, dt);
  audio.setCrowd(match.crowd);
  updateStatus();
}

function updateSetPiece(dt) {
  match.phaseT += dt;
  advanceClock(match, dt);
  if (match.phase !== PHASE.SETPIECE) return; // clock ended the period
  if (match.offsideLine) {
    match.offsideLine.t -= dt;
    if (match.offsideLine.t <= 0) match.offsideLine = null;
  }
  const sp = match.setPiece;
  if (!sp) {
    match.phase = PHASE.PLAY;
    return;
  }
  if (sp.team === TEAM_HOME) {
    // Player takes it: pass or shoot resumes play.
    updateControlled(dt);
    if (match.ball.owner < 0) match.phase = PHASE.PLAY;
  } else if (match.phaseT > 1.1) {
    // AI takes it: a quick pass upfield.
    const taker = allPlayers(match).find((p) => p.id === match.ball.owner);
    if (taker) tryPass(match, taker);
    match.phase = PHASE.PLAY;
  }
  stepBall(match.ball, dt);
  handleGoal();
}

function updateGoal(dt) {
  match.phaseT += dt;
  match.crowd = Math.max(0.6, match.crowd - dt * 0.08);
  if (match.netBulge) {
    match.netBulge.t -= dt;
    if (match.netBulge.t <= 0) match.netBulge = null;
  }
  if (match.banner && !match.banner.sticky) match.banner.t += dt;
  advanceClock(match, dt);
  if (match.phaseT >= TUNE.goalCelebrate) {
    match.banner = null;
    if (match.pendingEnd) {
      match.pendingEnd = false;
      endMatch(match);
      audio.whistle(true);
      setCommentary(match, commentaryFor(match, "fulltime"));
    } else {
      resetKickoff(match, match.away.goals > match.home.goals ? TEAM_AWAY : TEAM_HOME);
    }
  }
}

function updatePenalties(dt) {
  const p = match.penalties;
  if (!p) return;
  p.stateT += dt;
  // The foul banner (if any) fades on the same clock as everywhere else.
  if (match.banner && !match.banner.sticky) {
    match.banner.t += dt;
    if (match.banner.t > 1.8) match.banner = null;
  }
  if (p.state === "result" && p.stateT > 1.4) {
    // A spot kick ends after one kick: goal counts, save/miss restarts
    // with a goal kick. A shootout advances to the next shooter.
    if (p.spotKick) {
      finishSpotKick(match);
      return;
    }
    if (p.winner >= 0) {
      match.phase = PHASE.FULLTIME;
      return;
    }
    p.turn = p.nextTurn ?? otherTeam(p.turn);
    p.state = "aim";
    p.stateT = 0;
    p.round = Math.max(p.taken[0].length, p.taken[1].length) + 1;
  }
  if (p.state !== "aim") return;
  // AI takes away penalties automatically: random placement AND height.
  if (p.turn === TEAM_AWAY) {
    if (p.stateT > 0.9) {
      const gy = goalCenterY();
      const gx = goalCenterX(TEAM_HOME);
      const aimY = gy + (match.rng.next() < 0.5 ? -1 : 1) * match.rng.range(28, 58);
      const aimX = gx - 200 + match.rng.next() * 200;
      takePenaltyShot(match, aimX, aimY, 0.6 + match.rng.next() * 0.35);
      audio.kick(0.8);
    }
    return;
  }
  view.charging = input.mouseDown;
  view.charge = view.charging ? input.charge(TUNE.chargeTime) : 0;
  view.aimX = input.mouseX;
  view.aimY = input.mouseY;
  if (!input.mouseDown && match.wasCharging) {
    const power = Math.max(0.3, match.charge || 0.6);
    const gy = goalCenterY();
    // 2D aim: mouse X = height (spot = low, goal line = top bin),
    // mouse Y = placement along the mouth.
    const aimY = Math.max(gy - 60, Math.min(gy + 60, view.aimY));
    const res = takePenaltyShot(match, view.aimX, aimY, power);
    if (res) {
      audio.kick(power);
      if (res.scored) audio.cheer(true);
    }
  }
  match.wasCharging = view.charging;
}

function update(dt) {
  view.now += dt;
  if (input.wasPressed("m")) {
    match.muted = !match.muted;
    audio.setMuted(match.muted);
  }
  if (input.wasPressed("h")) match.helpOpen = !match.helpOpen;
  if (input.wasPressed("p") && match.phase === PHASE.PLAY) match.paused = !match.paused;
  if (input.wasPressed("r") && match.phase === PHASE.FULLTIME) {
    match = createMatch({ seed: match.seed + 1, difficulty: match.difficulty });
    startMatch();
  }
  if (match.paused) {
    input.endFrame();
    return;
  }
  switch (match.phase) {
    case PHASE.MENU: {
      if (input.wasPressed("1")) match.difficulty = "amateur";
      if (input.wasPressed("2")) match.difficulty = "semipro";
      if (input.wasPressed("3")) match.difficulty = "worldclass";
      if (input.clicked) startMatch();
      break;
    }
    case PHASE.KICKOFF: {
      match.phaseT += dt;
      if (match.phaseT >= TUNE.kickoffPause) {
        match.phase = PHASE.PLAY;
        match.phaseT = 0;
      }
      break;
    }
    case PHASE.PLAY:
      updatePlay(dt);
      break;
    case PHASE.GOAL:
      updateGoal(dt);
      break;
    case PHASE.SETPIECE:
      updateSetPiece(dt);
      break;
    case PHASE.PENALTIES:
      updatePenalties(dt);
      break;
    case PHASE.FULLTIME:
      break;
  }
  // Clock running out ends the match (checked in advanceClock via phase).
  if ((match.phase === PHASE.PLAY || match.phase === PHASE.GOAL || match.phase === PHASE.SETPIECE) && match.over) {
    // endMatch already switched the phase; nothing to do.
  }
  // A queued whistle (e.g. the offside call) plays once.
  if (match.whistle) {
    audio.whistle();
    match.whistle = null;
  }
  // A queued save gasp plays once (open-play parry or penalty save).
  if (match.gasp) {
    audio.gasp();
    match.gasp = null;
  }
  input.endFrame();
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
  last = now;
  if (STAGED) {
    view.now += dt; // crowd still ripples; the match itself is frozen
  } else {
    update(dt);
  }
  drawMatch(ctx, match, view);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---- Debug API for the headless play-test (not part of gameplay) -------
window.__game = {
  get state() { return match; },
  get phase() { return match.phase; },
  get minute() { return match.minute; },
  get score() { return [match.home.goals, match.away.goals]; },
  start(difficulty) {
    if (difficulty) match.difficulty = difficulty;
    startMatch();
    return match.phase;
  },
  setDifficulty(d) { match.difficulty = d; return match.difficulty; },
  // Reset to a known live-play state (kickoff, clock 0, PLAY phase):
  // the headless play-test uses this so scripted checks don't depend on
  // how the chaotic opening unfolded.
  resetPlay() {
    resetKickoff(match, TEAM_HOME, true);
    match.phase = PHASE.PLAY;
    match.phaseT = 0;
    match.clock = 0;
    match.minute = 0;
    return match.phase;
  },
  testShot() {
    const p = controlledPlayer(match);
    p.x = goalCenterX(TEAM_HOME) - 260;
    p.y = goalCenterY() - 30;
    p.vx = 0; p.vy = 0;
    match.ball.owner = p.id;
    match.ball.x = p.x + 14;
    match.ball.y = p.y + 4;
    match.ball.vx = 0; match.ball.vy = 0; match.ball.z = 0; match.ball.curl = 0;
    p.hasBall = true;
    const shot = tryShoot(match, p, goalCenterX(TEAM_HOME), goalCenterY() - 52, 1, 0.8);
    return shot ? { xg: shot.xg, distM: shot.distM } : null;
  },
  forceGoal(team) {
    awardGoal(match, team);
    return [match.home.goals, match.away.goals];
  },
  forceFullTime() {
    match.clock = 999;
    match.minute = 90;
    endMatch(match);
    return match.phase;
  },
  toPenalties() {
    startPenalties(match);
    return match.phase;
  },
  setMinute(m) {
    match.minute = m;
    match.clock = m / 0.6;
    return match.minute;
  },
  takePenalty(aimX, aimY, power) {
    return takePenaltyShot(match, aimX, aimY, power);
  },
  // A foul inside the box is a penalty, not a free kick: pose the
  // victim in the box and let the referee call it, then report whether
  // the spot kick was awarded (phase penalties + spotKick set).
  testSpotKick() {
    const m = match;
    const fouler = teamOf(m, TEAM_AWAY).players[3];
    const victim = teamOf(m, TEAM_HOME).players[5];
    victim.x = goalCenterX(TEAM_HOME) - 100;
    victim.y = goalCenterY();
    const res = awardFoul(m, fouler, victim, { tactical: true });
    return {
      inBox: res.inBox, phase: m.phase,
      spotKick: !!m.penalties && m.penalties.spotKick === true,
      banner: m.banner?.title ?? null,
    };
  },
  // Pose a reckless slide tackle: away #4 slides from behind the home
  // carrier at close range. Exercises the real foul + card + free-kick
  // path (the referee's roll is forced by looping the tackle until the
  // foul fires or 12 attempts pass — the trigger itself is exercised).
  testFoul() {
    const m = match;
    const carrier = teamOf(m, TEAM_HOME).players[5];
    const tackler = teamOf(m, TEAM_AWAY).players[3];
    carrier.x = 640; carrier.y = 360;
    carrier.hasBall = true;
    m.ball.owner = carrier.id;
    m.ball.x = carrier.x + 14; m.ball.y = carrier.y + 4;
    // Tackler behind the carrier (home attacks right: behind = left).
    tackler.x = carrier.x - 24; tackler.y = carrier.y + 6;
    tackler.tackleCd = 0;
    let fouled = false;
    for (let i = 0; i < 12 && !fouled; i++) {
      tackler.tackleCd = 0;
      const before = m.away.fouls;
      tryTackle(m, tackler, true);
      fouled = m.away.fouls > before;
      if (!fouled && m.ball.owner !== carrier.id) {
        // Tackle won it clean — reset the ball and try again.
        m.ball.owner = carrier.id;
        carrier.hasBall = true;
        tackler.hasBall = false;
        m.ball.x = carrier.x + 14; m.ball.y = carrier.y + 4;
      }
    }
    return {
      fouled, fouls: m.away.fouls, yellows: m.away.yellows,
      phase: m.phase, setPiece: m.setPiece?.type,
      banner: m.banner?.title ?? null,
    };
  },
  // Direct award path (deterministic): book a fresh defender twice and
  // prove the second yellow is a red that sends him off. Uses #5, not
  // the #4 the slide test books, so the counts stay exact.
  testCards() {
    const m = match;
    const fouler = teamOf(m, TEAM_AWAY).players[4];
    const victim = teamOf(m, TEAM_HOME).players[5];
    const first = awardFoul(m, fouler, victim, { tactical: true });
    const second = awardFoul(m, fouler, victim, { tactical: true });
    return {
      firstCard: first.card, secondSentOff: second.sentOff,
      sentOff: fouler.sentOff, reds: m.away.reds, yellows: m.away.yellows,
    };
  },
  // Exercises the real offside flag + indirect free-kick path.
  testOffside() {
    const m = match;
    const carrier = teamOf(m, TEAM_HOME).players[5];
    const defs = teamOf(m, TEAM_AWAY).players;
    // Away line holds at x=900 (keeper stays on his own goal, right).
    defs.forEach((p, i) => { if (p.role !== "GK") { p.x = 900; p.y = 200 + i * 80; } });
    carrier.x = 700; carrier.y = 360;
    carrier.hasBall = true;
    m.ball.owner = carrier.id;
    m.ball.x = carrier.x + 14; m.ball.y = carrier.y + 4;
    // All mates beyond the line (900) and beyond the ball (714): any
    // pass the carrier picks is offside by construction.
    teamOf(m, TEAM_HOME).players.forEach((p) => {
      if (p.id !== carrier.id) { p.x = 980; p.y = 200 + p.index * 60; }
    });
    const ok = tryPass(m, carrier);
    return { flagged: !ok, phase: m.phase, setPiece: m.setPiece?.type, offsides: m.home.offsides };
  },
  pressKey(k) {
    input.keys.add(k);
    input.pressed.add(k);
    setTimeout(() => input.keys.delete(k), 120);
  },
};
