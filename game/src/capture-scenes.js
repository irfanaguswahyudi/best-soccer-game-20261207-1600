// THUNDER CURL — staged capture scenes for the screenshots. Each scene is
// built from the real match constructor (createMatch) and then posed:
// score, minute, ball and player positions, stats and banner are all set
// on the same state the live game plays with. Nothing is composited or
// edited. The cover's curl trail is sampled from a real simulated shot
// (chargedCurlShot + stepBall), frozen just as it crosses the line.
import { PITCH, TEAM_HOME, TEAM_AWAY } from "./config.js";
import {
  PHASE, createMatch, teamOf, goalCenterX, goalCenterY, pushEvent, setBanner,
  secondLastDefenderX,
} from "./state.js";
import { chargedCurlShot, stepBall, computeXg, distToGoalM } from "./physics.js";

export const SHOT_DEFS = [
  { name: "cover", seed: 7 },
  { name: "play", seed: 7 },
  { name: "setpiece", seed: 7 },
  { name: "ending", seed: 7 },
];

function seedStats(match, home, away) {
  match.home.shots = home.shots;
  match.home.shotsOnTarget = home.onTarget;
  match.home.xg = home.xg;
  match.home.passes = home.passes;
  match.home.tackles = home.tackles;
  match.home.saves = home.saves ?? 0;
  match.home.offsides = home.offsides ?? 0;
  match.home.fouls = home.fouls ?? 0;
  match.home.yellows = home.yellows ?? 0;
  match.home.reds = home.reds ?? 0;
  match.away.shots = away.shots;
  match.away.shotsOnTarget = away.onTarget;
  match.away.xg = away.xg;
  match.away.passes = away.passes;
  match.away.tackles = away.tackles;
  match.away.saves = away.saves ?? 0;
  match.away.offsides = away.offsides ?? 0;
  match.away.fouls = away.fouls ?? 0;
  match.away.yellows = away.yellows ?? 0;
  match.away.reds = away.reds ?? 0;
}

function seedShotSpots(match, rng) {
  // A believable shot map: home shots cluster in front of the right goal
  // (home attacks right), away shots the mirror. One golden dot each is
  // a scored goal.
  const spots = [
    [0.86, 0.42, true], [0.78, 0.55, false], [0.82, 0.30, false],
    [0.68, 0.48, true], [0.74, 0.62, false], [0.9, 0.5, false],
    [0.62, 0.36, false], [0.7, 0.7, false],
  ];
  for (const [fx, fy, scored] of spots) {
    match.home.shotSpots.push({
      x: PITCH.x + fx * PITCH.w + rng.range(-14, 14),
      y: PITCH.y + fy * PITCH.h + rng.range(-10, 10),
      scored,
    });
  }
  const awaySpots = [
    [0.14, 0.5, true], [0.2, 0.38, false], [0.26, 0.6, false], [0.32, 0.45, false],
  ];
  for (const [fx, fy, scored] of awaySpots) {
    match.away.shotSpots.push({
      x: PITCH.x + fx * PITCH.w + rng.range(-14, 14),
      y: PITCH.y + fy * PITCH.h + rng.range(-10, 10),
      scored,
    });
  }
}

function poseCover(match) {
  // Late-game goal moment: 78', 2-1, the curl just hit the top bin.
  // Home attacks RIGHT (goalCenterX(TEAM_HOME) is the right line), so the
  // finish goes into the right net with Storm's keeper beaten on that side.
  match.phase = PHASE.PLAY;
  match.clock = 130;
  match.minute = 78;
  match.home.goals = 2;
  match.away.goals = 1;
  seedStats(match,
    { shots: 14, onTarget: 7, xg: 1.84, passes: 132, tackles: 11, saves: 2, offsides: 1, fouls: 3, yellows: 1, reds: 0 },
    { shots: 9, onTarget: 4, xg: 0.97, passes: 118, tackles: 14, saves: 3, offsides: 2, fouls: 2, yellows: 1, reds: 0 });
  seedShotSpots(match, match.rng);
  // 78 minutes in: tired legs all round.
  const homeStam = [74, 62, 58, 51, 57, 46];
  const awayStam = [70, 55, 49, 60, 44, 41];
  match.home.players.forEach((p, i) => { p.stamina = homeStam[i]; });
  match.away.players.forEach((p, i) => { p.stamina = awayStam[i]; });
  const gx = goalCenterX(TEAM_HOME);
  const gy = goalCenterY();
  // The finish, simulated for real: the striker curls from ~28m toward
  // the top corner; freeze the ball on the frame it crosses the line,
  // still rising, with the trail sampled from the flight itself.
  // Everyone stays clear of the centre banner (x 210..1070, y 238..362).
  const shooter = match.home.players[5];
  shooter.x = gx - 260;
  shooter.y = gy + 170;
  const distM = Math.round(distToGoalM(shooter.x, shooter.y, TEAM_HOME));
  const xg = computeXg(shooter.x, shooter.y, TEAM_HOME).toFixed(2);
  let frozen = null;
  let frozenPower = 0.8;
  for (const power of [0.87, 0.8, 0.72, 0.65]) {
    const sim = {
      x: shooter.x, y: shooter.y, z: 0, vx: 0, vy: 0, vz: 0,
      curl: 0, spin: 0, owner: -1, loose: true, trail: [],
    };
    chargedCurlShot(sim, gx + 10, gy - 48, power, 1);
    for (let i = 0; i < 90; i++) {
      stepBall(sim, 1 / 60);
      // Freeze the ball INSIDE the net (6+ px past the line, still
      // rising under the bar) — the finish reads as a goal that has
      // gone in, not a ball arriving at the line.
      if (sim.x >= gx + 6 && sim.z >= 12 && sim.z <= 44) { frozen = sim; frozenPower = power; break; }
      if (sim.x > gx + 30) break;
    }
    if (frozen) break;
  }
  const b = match.ball;
  if (frozen) {
    b.x = frozen.x; b.y = frozen.y; b.z = frozen.z;
    b.trail = frozen.trail.slice();
  } else {
    b.x = gx + 6; b.y = gy - 48; b.z = 30;
    b.trail = [];
  }
  b.vx = 0; b.vy = 0; b.vz = 0;
  b.owner = -1; b.loose = true;
  // The net bulges where the ball struck it.
  match.netBulge = { x: b.x, y: b.y - b.z * 0.55, t: 2.6, side: 1 };
  // The release setting stays on screen next to the shooter.
  match.lastShot = { power: frozenPower, curl: 1, x: shooter.x, y: shooter.y };
  // Home attackers celebrate around the goal; away keeper is beaten,
  // mid-dive up toward the top corner; away defenders trail behind.
  const hp = match.home.players;
  hp[4].x = gx - 150; hp[4].y = gy + 90;
  hp[3].x = gx - 320; hp[3].y = gy + 60;
  hp[2].x = gx - 380; hp[2].y = gy - 140;
  hp[1].x = gx - 200; hp[1].y = gy - 160;
  const gk = match.away.players[0];
  gk.x = gx - 26;
  gk.y = gy + 30;
  gk.diveX = -1;
  gk.diveT = 0.5;
  match.away.players[2].x = gx - 260;
  match.away.players[2].y = gy - 150;
  match.away.players[3].x = gx - 240;
  match.away.players[3].y = gy + 110;
  // The rest of the away side trails the play on the far side — nobody
  // stands hidden behind the centre banner.
  match.away.players[1].x = gx - 520;
  match.away.players[1].y = gy - 160;
  match.away.players[4].x = gx - 450;
  match.away.players[4].y = gy + 140;
  match.away.players[5].x = gx - 600;
  match.away.players[5].y = gy + 60;
  match.crowd = 1;
  match.crowdWave = 1;
  match.controlledId = hp[5].id;
  setBanner(match, "GOAL — THU 2-1 STO", `CURLED ${distM}m · TOP BIN · xG ${xg}`, "goal");
  match.banner.sticky = true;
  match.banner.t = 0.5;
  logAt(match, 68, "Through-ball splits defence", "pass");
  logAt(match, 71, "SAVE! STO keeper tips it over", "info");
  logAt(match, 74, "FOUL — STO #4, YELLOW CARD", "info");
  logAt(match, 78, `GOAL! THU 2-1 — curled ${distM}m`, "goal");
  match.commentary = "TOP BIN! The keeper flew full stretch — the curl beat him!";
}

function posePlay(match) {
  // Build-up: 34', 1-0, a through-ball is in flight behind the defence.
  // The picture is a decision, not just a pass: the carrier (#5) is spent
  // (stamina 38) with a presser closing from behind, a short outlet open
  // to his left, and the runner (#6, rested) splitting the two defenders.
  match.phase = PHASE.PLAY;
  match.clock = 57;
  match.minute = 34;
  match.home.goals = 1;
  match.away.goals = 0;
  seedStats(match,
    { shots: 6, onTarget: 3, xg: 0.82, passes: 64, tackles: 5, saves: 1, offsides: 0, fouls: 1, yellows: 0, reds: 0 },
    { shots: 4, onTarget: 2, xg: 0.41, passes: 58, tackles: 7, saves: 1, offsides: 1, fouls: 1, yellows: 2, reds: 1 });
  seedShotSpots(match, match.rng);
  const homeStam = [92, 88, 90, 85, 38, 88];
  const awayStam = [91, 86, 84, 89, 83, 85];
  match.home.players.forEach((p, i) => { p.stamina = homeStam[i]; });
  match.away.players.forEach((p, i) => { p.stamina = awayStam[i]; });
  const hp = match.home.players;
  const ap = match.away.players;
  // Spent carrier with the ball, presser a step behind him.
  const carrier = hp[4];
  carrier.x = PITCH.x + PITCH.w * 0.55;
  carrier.y = PITCH.y + PITCH.h * 0.58;
  ap[3].x = PITCH.x + PITCH.w * 0.51;
  ap[3].y = PITCH.y + PITCH.h * 0.55;
  // Short outlet, open to the carrier's left.
  hp[3].x = PITCH.x + PITCH.w * 0.46;
  hp[3].y = PITCH.y + PITCH.h * 0.75;
  // Runner splitting the gap: the ball's line passes between the two
  // defenders (one below the line, one above it). He stays a step
  // ONSIDE of the offside line — the through-ball beats the line
  // legally, which is the whole point of the picture.
  hp[5].x = PITCH.x + PITCH.w * 0.70;
  hp[5].y = PITCH.y + PITCH.h * 0.34;
  ap[2].x = PITCH.x + PITCH.w * 0.66;
  ap[2].y = PITCH.y + PITCH.h * 0.52;
  ap[4].x = PITCH.x + PITCH.w * 0.72;
  ap[4].y = PITCH.y + PITCH.h * 0.26;
  // Through-ball mid-flight on the line carrier -> runner.
  const b = match.ball;
  b.x = PITCH.x + PITCH.w * 0.64;
  b.y = PITCH.y + PITCH.h * 0.49;
  b.vx = 520; b.vy = -40;
  b.trail = [];
  for (let i = 0; i < 14; i++) {
    b.trail.push({ x: b.x - i * 22, y: b.y + i * 2, z: 0 });
  }
  match.controlledId = hp[5].id;
  match.crowd = 0.55;
  // The offside line itself is drawn: the runner is splitting the gap
  // ONside, a step behind the second-last defender's line — the line
  // the through-ball has to beat, visible at contact-sheet scale.
  match.offsideLine = { x: secondLastDefenderX(match, TEAM_HOME), t: 2.2 };
  // A dismissal's tactical consequence, in the same frame: STO #6 was
  // sent off (2nd yellow) two minutes ago, so Storm defend 5v6 — the
  // gap the runner is splitting is the space he left behind.
  ap[5].sentOff = true;
  ap[5].cards = 2;
  logAt(match, 29, "OFFSIDE — STO #5 flagged", "info");
  logAt(match, 31, "THU win it high — press pays", "tackle");
  logAt(match, 32, "RED — STO #6 off, 2nd yellow", "info");
  logAt(match, 34, "THROUGH BALL! #6 in behind", "pass");
  match.commentary = "The carrier is spent — but the through-ball is on!";
}

function posePenalty(match) {
  // In-play penalty, 67', 1-1: STO #4 fouled THU #6 in the box, the
  // referee pointed to the spot, and the keeper has just READ the
  // penalty — top bin, near post — and parried it. This frame proves
  // the NEW rule (foul-to-spot-kick transition) and the save moment in
  // one shot: normal match clock and score, no shootout dots, the foul
  // named in gold under the panel ("67' PENALTY — STO #4 fouls in the
  // box"), the glove on the ball at the top corner, the ball
  // deflecting away, the SAVED banner, the HEIGHT gauge reading TOP BIN.
  match.phase = PHASE.PENALTIES;
  match.clock = 112;
  match.period = 1;
  match.minute = 67;
  match.home.goals = 1;
  match.away.goals = 1;
  seedStats(match,
    { shots: 12, onTarget: 6, xg: 1.45, passes: 121, tackles: 11, saves: 2, offsides: 1, fouls: 3, yellows: 1, reds: 0 },
    { shots: 10, onTarget: 5, xg: 1.12, passes: 110, tackles: 13, saves: 3, offsides: 2, fouls: 4, yellows: 2, reds: 0 });
  seedShotSpots(match, match.rng);
  const gy = goalCenterY();
  const gx = PITCH.x + PITCH.w; // right goal, where penalties are taken
  // Aim: top bin, near post — mouse X at the goal line (height), mouse Y
  // at the top of the mouth (placement). The gauge reads TOP BIN.
  const aimX = gx - 16;
  const aimY = gy - 48;
  match.penalties = {
    round: 1,
    turn: TEAM_HOME,
    taken: { 0: [false], 1: [] },
    score: { 0: 0, 1: 0 },
    shooter: null,
    aimX,
    aimY,
    state: "result",
    stateT: 0,
    message: "PENALTY! — foul in the box. Mouse X sets height, mouse Y sets placement · hold to charge, release to shoot",
    winner: -1,
    spotKick: true,
    spotKickScored: null,
    lastResult: {
      scored: false, saved: true, diveSide: -1, diveHeight: "top",
      height: "top", heightLabel: "TOP BIN", sideLabel: "NEAR POST",
      aimX, aimY,
    },
    nextTurn: TEAM_AWAY,
  };
  // The keeper, stretched full length at the top corner: glove on the
  // ball, body rotated toward the dive side (drawPenalties uses the posed
  // position while the result is on screen).
  const gk = match.away.players[0];
  gk.x = gx - 30;
  gk.y = gy - 46;
  gk.diveX = -1;
  gk.diveT = 0.5;
  // The ball at the glove, deflecting away: trail shows the incoming
  // flight from the spot, then the parry turning it back out.
  const b = match.ball;
  b.x = gx - 14;
  b.y = gy - 58;
  b.z = 22;
  b.vx = -220;
  b.vy = 140;
  b.vz = 60;
  b.owner = -1;
  b.loose = true;
  b.trail = [];
  for (let i = 0; i < 10; i++) {
    const t = i / 10;
    b.trail.push({
      x: gx - 130 + (b.x - (gx - 130)) * t,
      y: gy + (b.y - gy) * t * t,
      z: 4 + 26 * Math.sin(t * Math.PI * 0.5),
    });
  }
  b.trail.push({ x: b.x - 14, y: b.y + 12, z: 18 });
  b.trail.push({ x: b.x - 30, y: b.y + 26, z: 10 });
  match.controlledId = match.home.players[5].id;
  match.crowd = 0.85;
  match.crowdWave = 1;
  match.gasp = false;
  setBanner(match, "SAVED — STO KEEPER PARRIES IT!",
    "Penalty read — TOP BIN NEAR POST", "info");
  match.banner.sticky = true;
  match.banner.t = 0.5;
  logAt(match, 67, "PEN SAVED — keeper reads TOP BIN", "info");
  logAt(match, 67, "PENALTY — STO #4 fouls in the box", "goal");
  match.commentary = "Denied! Fingertips to it — the crowd gasps!";
}

function poseEnding(match) {
  // Full-time stats screen: 3-2, extra-time winner, full stat lines.
  match.phase = PHASE.FULLTIME;
  match.clock = 150;
  match.minute = 90;
  match.period = 2;
  match.extraTime = true;
  match.home.goals = 3;
  match.away.goals = 2;
  match.over = true;
  match.winner = TEAM_HOME;
  match.penalties = null;
  seedStats(match,
    { shots: 18, onTarget: 9, xg: 2.41, passes: 187, tackles: 16, saves: 4, offsides: 2, fouls: 6, yellows: 2, reds: 0 },
    { shots: 13, onTarget: 6, xg: 1.58, passes: 164, tackles: 19, saves: 5, offsides: 3, fouls: 5, yellows: 1, reds: 0 });
  seedShotSpots(match, match.rng);
  // Ninety-plus minutes in the legs: real end-of-match stamina.
  const homeStam = [71, 58, 64, 49, 55, 42];
  const awayStam = [68, 52, 47, 61, 39, 36];
  match.home.players.forEach((p, i) => { p.stamina = homeStam[i]; });
  match.away.players.forEach((p, i) => { p.stamina = awayStam[i]; });
  logAt(match, 97, "GOLDEN GOAL! THU win it in extra time", "goal");
  logAt(match, 90, "FULL TIME — THU 3-2 STO", "goal");
  match.commentary = "Thunder take it 3-2. What a night under the lights!";
}

// Log an event stamped with its own minute (pushEvent uses match.minute).
function logAt(match, minute, text, kind = "info") {
  const current = match.minute;
  match.minute = minute;
  pushEvent(match, text, kind);
  match.minute = current;
}

export function applyShotState(match, name) {
  if (name === "cover") poseCover(match);
  else if (name === "play") posePlay(match);
  else if (name === "setpiece") posePenalty(match);
  else if (name === "ending") poseEnding(match);
  return match;
}

export function createShotMatch(name, seed = 7) {
  const match = createMatch({ seed, difficulty: "semipro" });
  return applyShotState(match, name);
}
