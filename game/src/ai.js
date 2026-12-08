// THUNDER CURL — AI: pressing (nearest two press, rest screen lanes),
// teammate runs into space, through-ball triggers, AI shooting, and
// diving goalkeepers. Difficulty scales reaction, press speed and saves.
import { PITCH, TUNE, DIFFICULTY, TEAM_HOME, TEAM_AWAY } from "./config.js";
import {
  PHASE, teamOf, allPlayers, goalCenterX, goalCenterY,
  nearestToBall, staminaFactor, applyStamina, pushEvent, setBanner,
  secondLastDefenderX,
} from "./state.js";
import { commentaryFor, setCommentary } from "./commentary.js";
import { kickBall, computeXg, moveToward, clampToPitch } from "./physics.js";
import { tryPass, tryThroughBall, tryShoot, awardFoul } from "./actions.js";

function otherTeam(t) {
  return t === TEAM_HOME ? TEAM_AWAY : TEAM_HOME;
}

export function difficultyParams(difficulty) {
  return DIFFICULTY[difficulty] || DIFFICULTY.semipro;
}

// Move a player toward a point at speed, with acceleration smoothing.
export function steerPlayer(p, tx, ty, speed, dt) {
  const dx = tx - p.x;
  const dy = ty - p.y;
  const d = Math.hypot(dx, dy);
  if (d < 2) {
    p.vx *= 0.8;
    p.vy *= 0.8;
    return;
  }
  const want = Math.min(speed, (d / Math.max(dt, 0.001)) * 0.5 + speed * 0.4);
  p.vx += ((dx / d) * want - p.vx) * Math.min(1, TUNE.accel * dt / want);
  p.vy += ((dy / d) * want - p.vy) * Math.min(1, TUNE.accel * dt / want);
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  clampToPitch(p);
}

export function goalkeeperDive(match, gk, dt) {
  // GK holds the line between ball and goal centre, shuffling with play.
  const gx = goalCenterX(otherTeam(gk.team));
  const gy = goalCenterY();
  const lineX = gx + (gk.team === TEAM_HOME ? -34 : 34);
  const ballY = match.ball.y;
  const targetY = gy + (ballY - gy) * 0.28;
  if (gk.diveT > 0) {
    // Mid-dive: fly sideways toward the shot.
    gk.diveT -= dt;
    gk.x = lineX + gk.diveX * 6;
    gk.y += gk.diveX * 420 * dt;
    return;
  }
  moveToward(gk, lineX, targetY, 150, dt);
  // Dive at a fast incoming shot as it closes on the goal — but only ONE
  // read per shot, so a well-placed curl can still beat the keeper. The
  // dive is judged when the ball is close to the goal (inside 150 px),
  // so the dive and the parry are one action: an early read from 250 px
  // out used to leave the keeper diving at a ball he could never reach.
  const b = match.ball;
  const ballSpeed = Math.hypot(b.vx, b.vy);
  const distToGoal = Math.hypot(b.x - gx, b.y - gy);
  const headingAtGoal = (gk.team === TEAM_HOME && b.vx < 0) || (gk.team === TEAM_AWAY && b.vx > 0);
  if (ballSpeed > 420 && distToGoal < 150 && headingAtGoal && b.z < 60 && !match.gkDiveTried) {
    match.gkDiveTried = true;
    const diff = difficultyParams(match.difficulty);
    if (match.rng.chance(diff.gkSave)) {
      gk.diveX = b.y < gy ? -1 : 1;
      gk.diveT = 0.55;
      // A good dive kills the shot: deflect it wide.
      b.vx = -b.vx * 0.25;
      b.vy = (b.y < gy ? -1 : 1) * 260 + match.rng.range(-80, 80);
      b.curl = 0;
      b.z = Math.max(b.z, 10);
      b.vz = 140;
      match.shotInFlight = null;
      match.crowd = Math.max(match.crowd, 0.6);
      // A save is an event, not a silent deflection: banner, log,
      // commentary and a gasp from the crowd, plus the saves stat.
      teamOf(match, gk.team).saves += 1;
      match.gasp = true; // main.js plays the save gasp on the next frame
      const gkShort = teamOf(match, gk.team).def.short;
      setBanner(match, `SAVED — ${gkShort} KEEPER PARRIES IT!`,
        "Full-stretch dive · ball deflected wide", "info");
      pushEvent(match, `SAVED! ${gkShort} keeper parries it wide`, "info");
      setCommentary(match, commentaryFor(match, "save"));
      match.crowdWave = 1;
    }
  }
}

export function updateAI(match, dt) {
  const diff = difficultyParams(match.difficulty);
  const ball = match.ball;
  const ownerId = ball.owner;
  const owner = ownerId >= 0 ? allPlayers(match).find((p) => p.id === ownerId) : null;
  const pressTeam = owner ? otherTeam(owner.team) : -1;

  for (const p of allPlayers(match)) {
    if (p.controlled) continue;
    if (p.sentOff) continue; // a sent-off player is off the pitch
    if (p.tackleCd > 0) p.tackleCd -= dt;
    if (p.sliding > 0) p.sliding -= dt;
    const speed = TUNE.aiSpeed * (p.role === "GK" ? 0.9 : 1) * staminaFactor(p);

    if (p.role === "GK") {
      goalkeeperDive(match, p, dt);
      continue;
    }

    if (owner && p.id === ownerId) {
      // Ball carrier (AI team): dribble upfield, shoot or pass.
      aiWithBall(match, p, diff, dt);
      continue;
    }

    if (pressTeam === p.team && owner) {
      // Pressing: the two nearest press the carrier, the rest screen the
      // passing lanes (stand between carrier and their marks).
      const mates = teamOf(match, p.team).players.filter((q) => q.role !== "GK");
      const sorted = mates.slice().sort((a, b) =>
        Math.hypot(a.x - owner.x, a.y - owner.y) - Math.hypot(b.x - owner.x, b.y - owner.y));
      const rank = sorted.indexOf(p);
      if (rank < 2) {
        steerPlayer(p, owner.x, owner.y, speed * diff.pressSpeed, dt);
        // Tackle when close enough.
        if (Math.hypot(p.x - owner.x, p.y - owner.y) < 30 && p.tackleCd <= 0) {
          aiTackle(match, p, owner);
        }
      } else {
        const myMark = nearestToBall(match, owner.team, owner.id);
        const laneX = (owner.x + (myMark ? myMark.x : owner.x)) / 2;
        const laneY = (owner.y + (myMark ? myMark.y : owner.y)) / 2;
        steerPlayer(p, laneX, laneY, speed * 0.8, dt);
      }
      applyStamina(p, dt, false);
      continue;
    }

    if (owner && owner.team === p.team) {
      // Teammate of the carrier: make a run — push upfield, stay onside
      // of the ball, drift into the channel. The run NEVER crosses the
      // offside line: the defence holds its line and the runner times
      // the run to stay level with the second-last defender.
      const dir = p.team === TEAM_HOME ? 1 : -1;
      let runX = Math.min(PITCH.x + PITCH.w - 60, Math.max(PITCH.x + 60, p.homeX + dir * 130));
      const lineX = secondLastDefenderX(match, p.team);
      runX = dir === 1 ? Math.min(runX, lineX - 24) : Math.max(runX, lineX + 24);
      const runY = p.homeY + Math.sin((match.clock + p.id * 2.1) * 0.5) * 46;
      steerPlayer(p, runX, runY, speed * 0.85, dt);
      applyStamina(p, dt, false);
      continue;
    }

    // Loose ball: nearest outfielder of each team chases it.
    if (ball.loose) {
      const chaser = nearestToBall(match, p.team);
      if (chaser && chaser.id === p.id) {
        steerPlayer(p, ball.x, ball.y, speed, dt);
        applyStamina(p, dt, true);
        continue;
      }
    }
    // Otherwise hold shape: drift back to the formation spot.
    steerPlayer(p, p.homeX, p.homeY, speed * 0.7, dt);
    applyStamina(p, dt, false);
  }
}

// Shot choice is situational, read from the game state — not a coin
// flip: the keeper off his line gets chipped over; a close finish or
// a presser on top of the shooter gets a flat driven shot (no time to
// curl); anything else is a charged curl that bends around the keeper
// from distance or angle. Exported so the sim-test can prove each
// branch from a synthetic state.
export function chooseAiShot(match, p, distGoal, pressDist) {
  const gx = goalCenterX(p.team);
  const gk = teamOf(match, otherTeam(p.team)).players[0];
  if (Math.abs(gx - gk.x) > 70) return "chip";
  if (distGoal < 170 || pressDist < 46) return "driven";
  return "curl";
}

function aiWithBall(match, p, diff, dt) {
  const dir = p.team === TEAM_HOME ? 1 : -1;
  const gx = goalCenterX(p.team);
  const gy = goalCenterY();
  const distGoal = Math.hypot(gx - p.x, gy - p.y);
  const xg = computeXg(p.x, p.y, p.team, "driven");
  const presser = nearestToBall(match, p.team === TEAM_HOME ? TEAM_AWAY : TEAM_HOME);
  const pressDist = presser ? Math.hypot(presser.x - p.x, presser.y - p.y) : 999;

  p.aiThink = (p.aiThink || 0) - dt;
  if (p.aiThink <= 0) {
    p.aiThink = diff.aiReact;
    if (distGoal < 300 && match.rng.chance(diff.aiShoot * xg * 4 + 0.12)) {
      const err = match.rng.range(-diff.shotError, diff.shotError);
      const type = chooseAiShot(match, p, distGoal, pressDist);
      const power = 0.55 + match.rng.next() * 0.4;
      if (type === "chip") {
        tryShoot(match, p, gx, gy + err, power, 0, "chip");
      } else if (type === "driven") {
        tryShoot(match, p, gx, gy + err, power, 0, "driven");
      } else {
        tryShoot(match, p, gx, gy + err, power, match.rng.pick([-1, 0, 1]) * 0.7);
      }
      return;
    }
    if (pressDist < 46 && match.rng.chance(0.7)) {
      if (match.rng.chance(0.35)) tryThroughBall(match, p);
      else tryPass(match, p);
      return;
    }
    if (match.rng.chance(0.3)) {
      tryPass(match, p);
      return;
    }
  }
  // Dribble: upfield, away from the nearest presser.
  let tx = p.x + dir * 90;
  let ty = p.y;
  if (presser && pressDist < 120) {
    const away = Math.atan2(p.y - presser.y, p.x - presser.x);
    tx = p.x + Math.cos(away) * 70 + dir * 50;
    ty = p.y + Math.sin(away) * 70;
  }
  steerPlayer(p, tx, ty, TUNE.aiSpeed * staminaFactor(p), dt);
  applyStamina(p, dt, false);
}

function aiTackle(match, tackler, owner) {
  const winP = 0.4 + (tackler.skill - owner.skill) * 0.008;
  tackler.tackleCd = TUNE.tackleCooldown;
  // Tactical foul: late game, trailing, and the carrier is through on
  // goal with no defender between him and the net — take the yellow
  // rather than concede. The referee always books a tactical foul.
  const dir = owner.team === TEAM_HOME ? 1 : -1;
  const gx = goalCenterX(owner.team);
  const distGoal = Math.hypot(gx - owner.x, goalCenterY() - owner.y);
  const myGoals = teamOf(match, tackler.team).goals;
  const theirGoals = teamOf(match, owner.team).goals;
  if (match.minute >= 70 && myGoals < theirGoals && distGoal < 280
    && match.rng.chance(0.18)) {
    awardFoul(match, tackler, owner, { tactical: true });
    return;
  }
  if (match.rng.chance(winP)) {
    const b = match.ball;
    b.owner = tackler.id;
    b.vx = 0; b.vy = 0; b.curl = 0;
    b.loose = false;
    owner.hasBall = false;
    tackler.hasBall = true;
    b.lastTouch = tackler.id;
    teamOf(match, tackler.team).tackles += 1;
    // A home AI tackler wins it for the human: he becomes controlled,
    // so the human — not the AI — plays the ball next.
    if (tackler.team === TEAM_HOME) {
      for (const p of teamOf(match, TEAM_HOME).players) p.controlled = false;
      tackler.controlled = true;
      match.controlledId = tackler.id;
    }
  }
}

// Switch control to the home player nearest the ball, other than the one
// already controlled — Tab must actually switch, not re-pick the carrier.
export function switchControl(match) {
  const best = nearestToBall(match, TEAM_HOME, match.controlledId);
  if (!best) return;
  for (const p of match.home.players) p.controlled = false;
  best.controlled = true;
  match.controlledId = best.id;
}
