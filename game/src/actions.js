// THUNDER CURL — actions: pass, through-ball, charged curl shot, tackle,
// slide tackle and every set piece (throw-in, corner, goal kick, kickoff)
// plus the penalty-shootout shot. Each action reads the match, moves the
// ball, and logs the event.
import { PITCH, GOAL, TUNE, TEAM_HOME, TEAM_AWAY, DIFFICULTY } from "./config.js";
import {
  PHASE, teamOf, allPlayers, goalCenterX, goalCenterY, resetKickoff,
  pushEvent, setBanner, recordShot, staminaFactor, penaltyOver,
  secondLastDefenderX, isOffsidePosition,
} from "./state.js";
import { kickBall, chargedCurlShot, chipShot, drivenShot, computeXg, distToGoalM } from "./physics.js";
import { commentaryFor, setCommentary } from "./commentary.js";

function otherTeam(t) {
  return t === TEAM_HOME ? TEAM_AWAY : TEAM_HOME;
}

function stealCheck(match, shooter) {
  // A tackle or interception hands the ball to the nearest opponent.
  match.ball.owner = -1;
  match.ball.lastTouch = shooter.id;
}

export function tryPass(match, passer) {
  const mates = teamOf(match, passer.team).players.filter((p) => p.id !== passer.id);
  if (!mates.length || match.ball.owner !== passer.id) return false;
  // Best mate: furthest upfield, open (no opponent within 40 px of the lane).
  // An offside mate is never the best option: the pass would be whistled.
  const dir = passer.team === TEAM_HOME ? 1 : -1;
  let best = null;
  let bestScore = -Infinity;
  for (const m of mates) {
    const forward = (m.x - passer.x) * dir;
    const d = Math.hypot(m.x - passer.x, m.y - passer.y);
    const laneOpen = allPlayers(match).filter((o) => o.team !== passer.team)
      .every((o) => Math.hypot(o.x - (passer.x + m.x) / 2, o.y - (passer.y + m.y) / 2) > 46);
    const offside = isOffsidePosition(match, passer.team, m);
    const score = forward * 1.4 - d * 0.25 + (laneOpen ? 60 : 0) + m.skill * 0.3 - (offside ? 1000 : 0);
    if (score > bestScore) {
      bestScore = score;
      best = m;
    }
  }
  if (!best) return false;
  // The flag goes up at release: receiver beyond the second-last defender
  // and beyond the ball. No pass — indirect free kick the other way.
  if (isOffsidePosition(match, passer.team, best)) {
    awardOffside(match, passer.team, best);
    return false;
  }
  const power = staminaFactor(passer);
  const speed = TUNE.passSpeed * (0.75 + 0.25 * power);
  kickBall(match.ball, best.x, best.y, speed, { rise: 0 });
  match.ball.owner = -1;
  passer.hasBall = false;
  teamOf(match, passer.team).passes += 1;
  match.ball.lastTouch = passer.id;
  match.passTarget = best.id;
  pushEvent(match, `${passer.role} ${passer.number} passes to ${best.role} ${best.number}`, "pass");
  return true;
}

export function tryThroughBall(match, passer) {
  // Lead a runner into the space behind the defence — but only a runner
  // who is ONSIDE at release. A runner beyond the line would be flagged,
  // so pick the furthest upfield onside runner instead.
  const mates = teamOf(match, passer.team).players.filter((p) => p.id !== passer.id && p.role !== "GK");
  if (!mates.length || match.ball.owner !== passer.id) return false;
  const dir = passer.team === TEAM_HOME ? 1 : -1;
  const onside = mates.filter((m) => !isOffsidePosition(match, passer.team, m));
  const pool = onside.length ? onside : mates;
  const runner = pool.reduce((a, b) => ((b.x - passer.x) * dir > (a.x - passer.x) * dir ? b : a));
  if (isOffsidePosition(match, passer.team, runner)) {
    awardOffside(match, passer.team, runner);
    return false;
  }
  const targetX = runner.x + dir * 150;
  const targetY = runner.y + (match.rng.range(-70, 70));
  const power = staminaFactor(passer);
  kickBall(match.ball, targetX, targetY, TUNE.passSpeed * 1.25 * power, { rise: 0 });
  match.ball.owner = -1;
  passer.hasBall = false;
  teamOf(match, passer.team).passes += 1;
  match.ball.lastTouch = passer.id;
  match.passTarget = runner.id;
  pushEvent(match, `THROUGH BALL! ${runner.role} ${runner.number} races in behind`, "pass");
  return true;
}

export function tryShoot(match, shooter, aimX, aimY, power, curlDir, shotType = "curl") {
  if (match.ball.owner !== shooter.id) return null;
  const xg = computeXg(shooter.x, shooter.y, shooter.team, shotType);
  const effPower = power * staminaFactor(shooter);
  if (shotType === "chip") {
    chipShot(match.ball, aimX, aimY, effPower);
  } else if (shotType === "driven") {
    drivenShot(match.ball, aimX, aimY, Math.max(effPower, 0.45));
  } else {
    chargedCurlShot(match.ball, aimX, aimY, effPower, curlDir);
  }
  shooter.hasBall = false;
  match.gkDiveTried = false; // the keeper gets one read on this shot
  match.ball.lastTouch = shooter.id;
  match.shotInFlight = {
    shooter: shooter.id, team: shooter.team, xg,
    distM: distToGoalM(shooter.x, shooter.y, shooter.team),
    startX: shooter.x, startY: shooter.y, curlDir, power: effPower,
    shotType,
    topBin: aimY < goalCenterY() - 20,
  };
  recordShot(match, shooter.team, shooter.x, shooter.y, xg, false, true);
  return match.shotInFlight;
}

// Chip shot: a delicate lob over the keeper — slow, high, no curl.
// Same release as the curl shot, different ball: chipShot in physics.
export function tryChipShot(match, shooter, aimX, aimY, power) {
  return tryShoot(match, shooter, aimX, aimY, power, 0, "chip");
}

export function tryTackle(match, tackler, slide = false) {
  if (tackler.tackleCd > 0 || match.ball.owner === tackler.id || tackler.sentOff) return false;
  const b = match.ball;
  const d = Math.hypot(b.x - tackler.x, b.y - tackler.y);
  const range = slide ? TUNE.tackleRange + 26 : TUNE.tackleRange;
  tackler.tackleCd = TUNE.tackleCooldown;
  if (slide) tackler.sliding = 0.45;
  if (d > range || b.owner < 0) return false;
  const owner = allPlayers(match).find((p) => p.id === b.owner);
  if (!owner || owner.team === tackler.team) return false;
  // A tackle is a FOUL when it is reckless: a slide that misses the ball
  // at close quarters, or a challenge from behind the carrier (the
  // tackler arrives on the carrier's blind side while the carrier runs
  // away from him). The referee judges it on the spot — no foul is
  // automatic, which is exactly the risk/reward of the slide.
  const dir = owner.team === TEAM_HOME ? 1 : -1;
  const fromBehind = (tackler.x - owner.x) * dir < -6;
  const reckless = slide || fromBehind;
  if (reckless && match.rng.chance(slide ? 0.45 : 0.3)) {
    awardFoul(match, tackler, owner, { tactical: false });
    return false;
  }
  // Skill vs skill, slide adds reach but risks a foul-free miss.
  const winP = 0.42 + (tackler.skill - owner.skill) * 0.008 + (slide ? 0.12 : 0);
  if (match.rng.chance(winP)) {
    b.owner = tackler.id;
    b.vx = 0; b.vy = 0; b.z = 0; b.vz = 0; b.curl = 0;
    b.loose = false;
    owner.hasBall = false;
    tackler.hasBall = true;
    b.lastTouch = tackler.id;
    teamOf(match, tackler.team).tackles += 1;
    // A home tackler wins the ball for the human: he becomes controlled
    // (flag + id together — the id alone used to leave the AI in charge).
    if (tackler.team === TEAM_HOME) {
      for (const p of teamOf(match, TEAM_HOME).players) p.controlled = false;
      tackler.controlled = true;
      match.controlledId = tackler.id;
    }
    pushEvent(match, `${tackler.role} ${tackler.number} wins it back${slide ? " with a slide" : ""}!`, "tackle");
    return true;
  }
  pushEvent(match, `${tackler.role} ${tackler.number} dives in — beaten!`, "tackle");
  return false;
}

// ---- Offside ----------------------------------------------------------
export function awardOffside(match, attackingTeam, player) {
  const defTeam = otherTeam(attackingTeam);
  teamOf(match, attackingTeam).offsides += 1;
  // Freeze the line on screen for two seconds so the call reads.
  match.offsideLine = { x: secondLastDefenderX(match, attackingTeam), t: 2.2 };
  match.whistle = "offside"; // main.js plays the whistle on the next frame
  pushEvent(match, `OFFSIDE — ${player.role} ${player.number} beyond the line!`, "info");
  setBanner(match, "OFFSIDE — INDIRECT FREE KICK",
    `${teamOf(match, defTeam).def.short} ball · ${player.role} ${player.number} caught out`, "info");
  setCommentary(match, "The flag is up — he was beyond the last defender!");
  doFreeKick(match, defTeam, player.x, player.y);
}

export function doFreeKick(match, team, x, y) {
  // Indirect free kick from the spot of the offence, taken by the nearest
  // outfielder of the defending team; receivers spread, play resumes on
  // the next pass or shot (same SETPIECE flow as throw-ins and corners).
  const taker = teamOf(match, team).players
    .filter((p) => p.role !== "GK")
    .reduce((a, b) => (Math.hypot(b.x - x, b.y - y) < Math.hypot(a.x - x, a.y - y) ? b : a));
  placeBallAt(match, taker, x, y);
  match.phase = PHASE.SETPIECE;
  match.phaseT = 0;
  match.setPiece = { type: "free kick", team };
  pushEvent(match, `Free kick — ${teamOf(match, team).def.short} restart`, "info");
}

// ---- Fouls & cards ------------------------------------------------------
// A reckless tackle is a foul: whistle, free kick from the spot, and a
// card when the challenge is cynical. Yellow accumulation is real — a
// second yellow is a red and the player leaves the pitch (sentOff:
// skipped by the AI, the ball pickup and the renderer, so his team
// plays short). A tactical foul (late game, stopping a break) is always
// at least a yellow; an ordinary reckless foul is a yellow two times
// out of three and a talking-to otherwise.
export function awardFoul(match, fouler, victim, opts = {}) {
  const foulerTeam = teamOf(match, fouler.team);
  const victimTeam = teamOf(match, victim.team);
  foulerTeam.fouls += 1;
  match.whistle = "foul"; // main.js plays the whistle on the next frame
  const card = opts.tactical || match.rng.chance(0.66);
  let cardText = "";
  if (card) {
    fouler.cards += 1;
    if (fouler.cards >= 2) {
      foulerTeam.reds += 1;
      fouler.sentOff = true;
      fouler.hasBall = false;
      // Off the pitch: park him on the bench so no system can use him.
      fouler.x = PITCH.x - 40;
      fouler.y = PITCH.y + PITCH.h + 40;
      if (fouler.controlled) {
        fouler.controlled = false;
        const next = teamOf(match, TEAM_HOME).players.find((p) => !p.sentOff && p.role !== "GK");
        if (next) {
          next.controlled = true;
          match.controlledId = next.id;
        }
      }
      cardText = `RED CARD — ${foulerTeam.def.short} #${fouler.number} OFF!`;
      setBanner(match, `RED CARD — ${foulerTeam.def.short} #${fouler.number}`,
        "Second yellow — sent off, his team plays short", "info");
      pushEvent(match, `RED! ${foulerTeam.def.short} #${fouler.number} sent off (2nd yellow)`, "info");
    } else {
      foulerTeam.yellows += 1;
      cardText = `YELLOW CARD — ${foulerTeam.def.short} #${fouler.number}`;
      setBanner(match, `FOUL — ${cardText}`,
        opts.tactical ? "Tactical foul stops the break" : "Reckless challenge", "info");
      pushEvent(match, `FOUL — ${foulerTeam.def.short} #${fouler.number} booked (yellow)`, "info");
    }
    setCommentary(match, fouler.cards >= 2
      ? "He's off! Second yellow — the referee reaches for red!"
      : "That's a yellow all day — he took the man, not the ball.");
  } else {
    setBanner(match, "FOUL — FREE KICK",
      `${foulerTeam.def.short} #${fouler.number} — referee plays the whistle`, "info");
    pushEvent(match, `FOUL — ${foulerTeam.def.short} #${fouler.number} on ${victimTeam.def.short} #${victim.number}`, "info");
    setCommentary(match, "The referee blows — free kick, no card this time.");
  }
  // Free kick to the fouled team from the spot of the offence — unless
  // the foul was INSIDE the penalty area: then it is a spot kick.
  // The box is 150 px deep from the goal line and 150 px either side
  // of the centre of the mouth (the painted box on the pitch).
  const gx = goalCenterX(victim.team);
  const gy = goalCenterY();
  const inBox = Math.abs(victim.x - gx) < 150 && Math.abs(victim.y - gy) < 150;
  if (inBox) {
    awardPenaltyKick(match, victim.team, victim.x, victim.y);
  } else {
    doFreeKick(match, victim.team, victim.x, victim.y);
  }
  return { card, sentOff: fouler.sentOff, cardText, inBox };
}

// ---- In-play penalty kick -------------------------------------------------
// A foul inside the box is a penalty, taken with the same 2D aim the
// shootout uses (mouse X = height, mouse Y = placement) against the
// same keeper-quadrant read. It reuses the shootout state machine with
// spotKick set: one kick, then the match resumes — a goal counts and
// play restarts at kickoff; a save or miss restarts with a goal kick.
export function awardPenaltyKick(match, team, x, y) {
  match.penalties = {
    round: 1,
    turn: team,
    taken: { 0: [], 1: [] },
    score: { 0: 0, 1: 0 },
    shooter: null,
    aimX: 0,
    aimY: 0,
    state: "aim",
    stateT: 0,
    message: "PENALTY! — foul in the box. Mouse X sets height, mouse Y sets placement · hold to charge, release to shoot",
    winner: -1,
    spotKick: true,
    spotKickScored: null,
  };
  match.phase = PHASE.PENALTIES;
  match.phaseT = 0;
  match.whistle = "foul";
  pushEvent(match, `PENALTY! ${teamOf(match, team).def.short} — foul in the box`, "goal");
  setCommentary(match, "The referee points to the spot — penalty!");
  return match.penalties;
}

// The shootout's result handler for a spot kick: one kick, then resume.
export function finishSpotKick(match) {
  const p = match.penalties;
  if (!p || !p.spotKick) return false;
  const scored = p.lastResult ? p.lastResult.scored : false;
  const saved = p.lastResult ? p.lastResult.saved : false;
  p.spotKickScored = scored;
  match.penalties = null;
  if (scored) {
    // A goal from the spot counts like any other goal.
    match.shotInFlight = {
      shooter: -1, team: p.turn, xg: 0.76,
      distM: 11, startX: goalCenterX(p.turn) - 130, startY: goalCenterY(),
      curlDir: 0, power: 0.8, shotType: "penalty", topBin: p.lastResult.height === "top",
    };
    awardGoal(match, p.turn);
    return true;
  }
  if (saved) {
    // The keeper got a hand to it and deflected it over the line:
    // a corner to the attacking team, not a goal kick. (An untouched
    // miss over the line is the goal kick, below.)
    const gy = goalCenterY();
    doCorner(match, p.turn, p.lastResult.aimY < gy);
    return true;
  }
  // Missed and untouched: goal kick to the defending team, play resumes.
  doGoalKick(match, otherTeam(p.turn));
  return true;
}

// ---- Set pieces -------------------------------------------------------
export function doThrowIn(match, team, x, y) {
  const taker = teamOf(match, team).players[2];
  placeBallAt(match, taker, x, y);
  match.phase = PHASE.SETPIECE;
  match.phaseT = 0;
  match.setPiece = { type: "throw-in", team };
  pushEvent(match, `Throw-in — ${teamOf(match, team).def.short}`, "info");
}

export function doCorner(match, team, topSide) {
  const taker = teamOf(match, team).players[3];
  // Corner at the attacking end, nearest the side the ball went out.
  const gx = goalCenterX(team);
  const x = gx + (team === TEAM_HOME ? -16 : 16);
  const y = topSide ? PITCH.y + 16 : PITCH.y + PITCH.h - 16;
  placeBallAt(match, taker, x, y);
  // Pack the box: attackers and defenders crowd the six-yard area.
  const gy = goalCenterY();
  teamOf(match, team).players.forEach((p, i) => {
    if (p.id === taker.id) return;
    p.x = gx + (team === TEAM_HOME ? -1 : 1) * (90 + i * 26);
    p.y = gy + (i % 2 === 0 ? -52 : 52) - i * 8;
  });
  match.phase = PHASE.SETPIECE;
  match.phaseT = 0;
  match.setPiece = { type: "corner", team };
  pushEvent(match, `CORNER — ${teamOf(match, team).def.short} load the box`, "info");
}

export function doGoalKick(match, team) {
  const gk = teamOf(match, team).players[0];
  const x = goalCenterX(otherTeam(team)) + (team === TEAM_HOME ? 60 : -60);
  placeBallAt(match, gk, x, goalCenterY());
  match.phase = PHASE.SETPIECE;
  match.phaseT = 0;
  match.setPiece = { type: "goal kick", team };
  pushEvent(match, `Goal kick — ${teamOf(match, team).def.short}`, "info");
}

function placeBallAt(match, taker, x, y) {
  const b = match.ball;
  b.x = Math.max(PITCH.x + 8, Math.min(PITCH.x + PITCH.w - 8, x));
  b.y = Math.max(PITCH.y + 8, Math.min(PITCH.y + PITCH.h - 8, y));
  b.vx = 0; b.vy = 0; b.z = 0; b.vz = 0; b.curl = 0;
  b.owner = taker.id;
  b.loose = false;
  taker.x = b.x + (taker.team === TEAM_HOME ? -18 : 18);
  taker.y = b.y;
  taker.hasBall = true;
  // A home taker becomes the human's player (same flag fix as kickoff).
  if (taker.team === TEAM_HOME) {
    for (const p of teamOf(match, TEAM_HOME).players) p.controlled = false;
    taker.controlled = true;
    match.controlledId = taker.id;
  }
}

// ---- Goals ------------------------------------------------------------
export function awardGoal(match, team) {
  const t = teamOf(match, team);
  t.goals += 1;
  match.crowd = 1;
  match.crowdWave = 1;
  // The net bulges where the ball struck it (drawn by the renderer
  // while the goal is celebrated, then springs back).
  match.netBulge = {
    x: match.ball.x,
    y: match.ball.y - match.ball.z * 0.55,
    t: TUNE.goalCelebrate,
    side: team === TEAM_HOME ? 1 : -1,
  };
  const s = match.shotInFlight;
  const dist = s ? s.distM.toFixed(0) : "—";
  const xg = s ? s.xg.toFixed(2) : "—";
  // Plain football accounting: a goal is a goal. The sub-line decomposes
  // the finish (kind, distance, placement, xG) instead of inventing a
  // score multiplier — there is no ×2.5 in this game.
  const kind = s && s.shotType === "chip" ? "CHIPPED" : s && s.shotType === "penalty" ? "PENALTY" : s && s.curlDir !== 0 ? "CURLED" : "DRIVEN";
  const place = s && s.topBin ? "TOP BIN" : "LOW CORNER";
  setBanner(match,
    `GOAL — ${t.def.short} ${match.home.goals}-${match.away.goals}`,
    `${kind} ${dist}m · ${place} · xG ${xg}`,
    "goal");
  pushEvent(match, `GOAL! ${t.def.short} ${match.home.goals}-${match.away.goals} (${match.minute}') — ${kind.toLowerCase()} ${dist}m, xG ${xg}`, "goal");
  match.shotInFlight = null;
  match.phase = PHASE.GOAL;
  match.phaseT = 0;
  if (match.goldenGoal) {
    match.goldenGoal = false;
    setBanner(match, `GOLDEN GOAL — ${t.def.short} WIN IT!`, `Extra time decided at ${match.minute}'`, "goal");
    match.phase = PHASE.GOAL;
    match.phaseT = 0;
    match.pendingEnd = true;
  }
}

// ---- Penalties ---------------------------------------------------------
export function takePenaltyShot(match, aimX, aimY, power) {
  const p = match.penalties;
  if (!p || p.state !== "aim") return null;
  const diff = DIFFICULTY[match.difficulty];
  const gk = teamOf(match, otherTeam(p.turn)).players[0];
  // Penalties are taken at the right-hand goal: the mouth runs vertically,
  // centre goalCenterY(), half-height 66. Aim is TWO-dimensional:
  // mouse Y picks the placement along the mouth (near/far post),
  // mouse X picks the HEIGHT — near the penalty spot is low, near the
  // goal line is top bin. The keeper commits to one quadrant (side AND
  // height) and only saves when he reads both.
  const gy = goalCenterY();
  const gx = goalCenterX(TEAM_HOME);
  const hFrac = Math.max(0, Math.min(1, (aimX - (gx - 200)) / 200));
  const height = hFrac > 0.66 ? "top" : hFrac > 0.33 ? "mid" : "low";
  const heightLabel = height === "top" ? "TOP BIN" : height === "mid" ? "MID HEIGHT" : "LOW";
  const aimSide = aimY < gy ? -1 : 1;
  const sideLabel = aimSide < 0 ? "NEAR POST" : "FAR POST";
  const readsSide = match.rng.chance(diff.gkSave);
  const readsHeight = match.rng.chance(diff.gkSave);
  const diveSide = readsSide ? aimSide : match.rng.pick([-1, 1]);
  const diveHeight = readsHeight ? height : match.rng.pick(["top", "mid", "low"]);
  const offTarget = match.rng.chance(0.14 + (1 - power) * 0.12);
  const inGoal = !offTarget && Math.abs(aimY - gy) < 62;
  const saved = inGoal && readsSide && diveSide === aimSide && readsHeight && diveHeight === height && power < 0.95;
  const scored = inGoal && !saved;
  p.taken[p.turn].push(scored);
  if (scored) p.score[p.turn] += 1;
  p.state = "result";
  p.stateT = 0;
  p.lastResult = { scored, saved, diveSide, diveHeight, height, heightLabel, sideLabel, aimX, aimY };
  p.aimX = aimX;
  p.aimY = aimY;
  gk.diveX = diveSide;
  gk.diveT = 0.6;
  if (saved) {
    teamOf(match, otherTeam(p.turn)).saves += 1;
    // A penalty save is an event like an open-play save: big banner,
    // gasp from the crowd (main.js plays it), commentary, log.
    setBanner(match, `SAVED — ${teamOf(match, otherTeam(p.turn)).def.short} KEEPER PARRIES IT!`,
      `Penalty read — ${heightLabel} ${sideLabel}`, "info");
    match.gasp = true;
  }
  const shooter = teamOf(match, p.turn).players[5];
  pushEvent(match, `PEN ${teamOf(match, p.turn).def.short} ${scored ? `SCORES — ${heightLabel} ${sideLabel}` : saved ? "SAVED! Keeper read it" : "misses"} — ${p.score[0]}-${p.score[1]}`, scored ? "goal" : "info");
  if (scored) setCommentary(match, `Penalty buried — ${heightLabel.toLowerCase()}, ${sideLabel.toLowerCase()}!`);
  if (saved) setCommentary(match, commentaryFor(match, "save"));
  if (penaltyOver(match)) {
    p.winner = p.score[0] > p.score[1] ? TEAM_HOME : TEAM_AWAY;
    p.state = "done";
    match.winner = p.winner;
    match.phase = PHASE.FULLTIME;
    match.phaseT = 0;
    match.over = true;
    setBanner(match, `${teamOf(match, p.winner).def.short} WIN ON PENALTIES ${p.score[0]}-${p.score[1]}`, "Nerves of steel under the floodlights", "goal");
  } else {
    // Hold the result on screen; main.js advances to the next shooter.
    p.nextTurn = otherTeam(p.turn);
  }
  return p.lastResult;
}

export { resetKickoff };
