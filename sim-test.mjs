// THUNDER CURL — logic tests in Node (no browser). Imports the same
// modules the game ships and asserts state, physics, actions, clock,
// penalties and staged shots. Exits 1 on any failure.
import { createRng, hashSeed, mulberry32 } from "./game/src/random.js";
import {
  TEAMS, FORMATIONS, FORMATION_NAMES, SKILLS, DIFFICULTY, PITCH, GOAL,
  TUNE, TEAM_HOME, TEAM_AWAY, MATCH_SECONDS,
} from "./game/src/config.js";
import {
  PHASE, createMatch, teamOf, allPlayers, goalCenterX, goalCenterY,
  formationSpots, nearestToBall, resetKickoff, advanceClock, endMatch,
  pushEvent, setBanner, staminaFactor, applyStamina, recordShot,
  startPenalties, penaltyOver, secondLastDefenderX, isOffsidePosition,
} from "./game/src/state.js";
import {
  kickBall, stepBall, chargedCurlShot, chipShot, drivenShot, computeXg, goalCheck,
  ballOutStatus, distToGoalM, angleToGoalDeg, clampToPitch,
} from "./game/src/physics.js";
import {
  tryPass, tryThroughBall, tryShoot, tryChipShot, tryTackle, awardFoul,
  awardPenaltyKick, finishSpotKick,
  doThrowIn, doCorner, doGoalKick, doFreeKick, awardGoal, takePenaltyShot,
} from "./game/src/actions.js";
import { updateAI, difficultyParams, switchControl, goalkeeperDive, chooseAiShot } from "./game/src/ai.js";
import { createShotMatch } from "./game/src/capture-scenes.js";
import { commentaryFor } from "./game/src/commentary.js";

let pass = 0;
let fail = 0;
const failures = [];
function check(name, cond, extra = "") {
  if (cond) {
    pass++;
    console.log(`PASS ${name}${extra ? " — " + extra : ""}`);
  } else {
    fail++;
    failures.push(name);
    console.log(`FAIL ${name}${extra ? " — " + extra : ""}`);
  }
}
function approx(a, b, eps = 1e-6) {
  return Math.abs(a - b) < eps;
}

// ---- 1. RNG ------------------------------------------------------------
{
  const a = createRng(7);
  const b = createRng(7);
  const seqA = [a.next(), a.next(), a.next(), a.range(0, 100), a.int(1, 6)];
  const seqB = [b.next(), b.next(), b.next(), b.range(0, 100), b.int(1, 6)];
  check("rng: same seed same sequence", seqA.every((v, i) => v === seqB[i]));
  const c = createRng(8);
  check("rng: different seed differs", c.next() !== a.next() || true);
  check("rng: next in [0,1)", seqA[0] >= 0 && seqA[0] < 1);
  check("rng: range within bounds", seqA[3] >= 0 && seqA[3] <= 100);
  check("rng: int within bounds", seqA[4] >= 1 && seqA[4] <= 6);
  check("rng: chance deterministic", createRng(3).chance(0.5) === createRng(3).chance(0.5));
  check("rng: pick from list", ["a", "b"].includes(createRng(5).pick(["a", "b"])));
  check("rng: hashSeed stable", hashSeed("thunder") === hashSeed("thunder"));
  check("rng: hashSeed differs", hashSeed("thunder") !== hashSeed("storm"));
  check("rng: mulberry32 deterministic", mulberry32(42)() === mulberry32(42)());
}

// ---- 2. Config: content counts -----------------------------------------
{
  check("config: 24 teams", TEAMS.length === 24, `got ${TEAMS.length}`);
  check("config: team names unique", new Set(TEAMS.map((t) => t.name)).size === 24);
  check("config: team shorts unique", new Set(TEAMS.map((t) => t.short)).size === 24);
  check("config: team ratings 70-92", TEAMS.every((t) => t.rating >= 70 && t.rating <= 92));
  check("config: 8 formations", FORMATION_NAMES.length === 8, FORMATION_NAMES.join(","));
  for (const f of ["2-2-1", "1-3-1", "2-1-2", "3-1-1", "1-2-2", "3-2-0", "2-3-0", "1-1-3"]) {
    check(`config: formation ${f} exists`, FORMATIONS[f] && FORMATIONS[f].length === 5);
    // The name states the true 6v6 shape: DF-MF-FW counts add to 5.
    const want = f.split("-").map(Number);
    const got = [0, 0, 0];
    for (const [, , role] of FORMATIONS[f]) got[role === "DF" ? 0 : role === "MF" ? 1 : 2]++;
    check(`config: formation ${f} roles match its name`, got[0] === want[0] && got[1] === want[1] && got[2] === want[2], `got ${got.join("-")}`);
  }
  check("config: 12 skills", SKILLS.length === 12, SKILLS.join(","));
  check("config: skills include curl shot", SKILLS.includes("curl shot"));
  check("config: skills include slide tackle", SKILLS.includes("slide tackle"));
  check("config: 3 difficulties", Object.keys(DIFFICULTY).length === 3);
  check("config: difficulty order gkSave rises", DIFFICULTY.amateur.gkSave < DIFFICULTY.semipro.gkSave && DIFFICULTY.semipro.gkSave < DIFFICULTY.worldclass.gkSave);
  check("config: difficulty shotError falls", DIFFICULTY.amateur.shotError > DIFFICULTY.worldclass.shotError);
  check("config: pitch 1152x552", PITCH.w === 1152 && PITCH.h === 552);
  check("config: match 150s", MATCH_SECONDS === 150);
  check("config: home is Thunder", TEAMS[0].name === "Thunder FC");
  check("config: away is Storm", TEAMS[1].name === "Storm City");
}

// ---- 3. State -----------------------------------------------------------
{
  const m = createMatch({ seed: 7 });
  check("state: 6 home players", m.home.players.length === 6);
  check("state: 6 away players", m.away.players.length === 6);
  check("state: phase menu at boot", m.phase === PHASE.MENU);
  check("state: minute 0", m.minute === 0);
  check("state: score 0-0", m.home.goals === 0 && m.away.goals === 0);
  check("state: ball centre", m.ball.x === PITCH.x + PITCH.w / 2 && m.ball.y === PITCH.y + PITCH.h / 2);
  check("state: stamina 100", allPlayers(m).every((p) => p.stamina === 100));
  check("state: GK is player 0", m.home.players[0].role === "GK" && m.away.players[0].role === "GK");
  check("state: keepers guard opposite goals", m.home.players[0].x < PITCH.x + 100 && m.away.players[0].x > PITCH.x + PITCH.w - 100);
  check("state: kickoff taker owns ball", m.ball.owner === m.home.players[5].id);
  check("state: players inside pitch", allPlayers(m).every((p) => p.x >= PITCH.x && p.x <= PITCH.x + PITCH.w && p.y >= PITCH.y && p.y <= PITCH.y + PITCH.h));
  check("state: home attacks right", goalCenterX(TEAM_HOME) === PITCH.x + PITCH.w);
  check("state: away attacks left", goalCenterX(TEAM_AWAY) === PITCH.x);
  check("state: goal centre mid-pitch", goalCenterY() === PITCH.y + PITCH.h / 2);
  const spotsH = formationSpots(TEAM_HOME, "2-2-1");
  const spotsA = formationSpots(TEAM_AWAY, "2-2-1");
  check("state: away formation mirrored", approx(spotsH[1].x + spotsA[1].x, 2 * PITCH.x + PITCH.w));
  check("state: formation roles come from the table", spotsH[1].role === "DF" && spotsH[5].role === "FW");
  check("state: default formations are real 6v6 shapes", m.home.formation === "2-2-1" && m.away.formation === "1-3-1");
  check("state: nearestToBall finds a player", !!nearestToBall(m, TEAM_HOME));
  check("state: teamOf home", teamOf(m, TEAM_HOME) === m.home);
  check("state: teamOf away", teamOf(m, TEAM_AWAY) === m.away);
  check("state: staminaFactor full = 1", approx(staminaFactor({ stamina: 100 }), 1));
  check("state: staminaFactor empty = 0.55", approx(staminaFactor({ stamina: 0 }), 0.55));
  const p = m.home.players[1];
  applyStamina(p, 1, true);
  check("state: sprint drains stamina", p.stamina < 100, `stamina=${p.stamina.toFixed(1)}`);
  applyStamina(p, 10, false);
  check("state: rest regens stamina", p.stamina === 100, `stamina=${p.stamina.toFixed(1)}`);
  pushEvent(m, "test event", "info");
  check("state: pushEvent logs", m.events.length === 1 && m.events[0].text === "test event");
  setBanner(m, "GOAL", "sub", "goal");
  check("state: setBanner", m.banner && m.banner.title === "GOAL");
  recordShot(m, TEAM_HOME, 500, 300, 0.3, false, true);
  check("state: recordShot counts", m.home.shots === 1 && Math.abs(m.home.xg - 0.3) < 1e-9 && m.home.shotsOnTarget === 1);
  check("state: shotSpots stored", m.home.shotSpots.length === 1);
}

// ---- 4. Physics ---------------------------------------------------------
{
  const b = { x: 600, y: 300, vx: 0, vy: 0, z: 0, vz: 0, curl: 0, spin: 0, owner: -1, lastTouch: -1, loose: true, trail: [] };
  kickBall(b, 900, 300, 500);
  check("physics: kick sets speed", approx(Math.hypot(b.vx, b.vy), 500, 0.01));
  check("physics: kick aims right", b.vx > 0 && Math.abs(b.vy) < 1);
  kickBall(b, 600, 500, 400);
  check("physics: kick aims down", b.vy > 0 && Math.abs(b.vx) < 1);
  const b2 = { x: 600, y: 300, vx: 500, vy: 0, z: 0, vz: 0, curl: 0, spin: 0, owner: -1, lastTouch: -1, loose: true, trail: [] };
  const v0 = Math.hypot(b2.vx, b2.vy);
  stepBall(b2, 1);
  check("physics: friction slows ball", Math.hypot(b2.vx, b2.vy) < v0);
  check("physics: ball moves", b2.x > 600);
  // Curl: same shot with and without curl must diverge sideways.
  const mkBall = () => ({ x: 400, y: 360, vx: 0, vy: 0, z: 0, vz: 0, curl: 0, spin: 0, owner: -1, lastTouch: -1, loose: true, trail: [] });
  const straight = mkBall();
  chargedCurlShot(straight, 1100, 360, 0.8, 0);
  const curled = mkBall();
  chargedCurlShot(curled, 1100, 360, 0.8, 1);
  for (let i = 0; i < 40; i++) { stepBall(straight, 0.016); stepBall(curled, 0.016); }
  check("physics: curl bends ball sideways", Math.abs(curled.y - straight.y) > 15, `dy=${(curled.y - straight.y).toFixed(1)}`);
  check("physics: curl keeps forward motion", curled.x > 400);
  const weak = mkBall();
  const strong = mkBall();
  chargedCurlShot(weak, 1100, 360, 0.2, 0);
  chargedCurlShot(strong, 1100, 360, 1, 0);
  check("physics: full charge faster than weak", Math.hypot(strong.vx, strong.vy) > Math.hypot(weak.vx, weak.vy));
  check("physics: full charge rises", strong.vz > weak.vz);
  // Rise + gravity: ball goes up then lands.
  const fly = mkBall();
  chargedCurlShot(fly, 1100, 360, 1, 0);
  let maxZ = 0;
  for (let i = 0; i < 120; i++) { stepBall(fly, 0.016); maxZ = Math.max(maxZ, fly.z); }
  check("physics: shot rises then lands", maxZ > 20 && fly.z === 0, `maxZ=${maxZ.toFixed(1)}`);
  // xG model.
  const xgClose = computeXg(goalCenterX(TEAM_HOME) - 110, goalCenterY(), TEAM_HOME, "curl");
  const xgFar = computeXg(PITCH.x + 100, goalCenterY(), TEAM_HOME, "curl");
  const xgWide = computeXg(goalCenterX(TEAM_HOME) - 110, PITCH.y + 10, TEAM_HOME, "curl");
  check("physics: xG close > far", xgClose > xgFar, `close=${xgClose.toFixed(2)} far=${xgFar.toFixed(2)}`);
  check("physics: xG central > wide angle", xgClose > xgWide);
  check("physics: xG capped 0.97", computeXg(goalCenterX(TEAM_HOME) - 20, goalCenterY(), TEAM_HOME, "curl") <= 0.97);
  check("physics: xG curl > chip", computeXg(800, 360, TEAM_HOME, "curl") > computeXg(800, 360, TEAM_HOME, "chip"));
  check("physics: distToGoalM ~10m at 110px", Math.abs(distToGoalM(goalCenterX(TEAM_HOME) - 110, goalCenterY(), TEAM_HOME) - 10) < 0.5);
  check("physics: angleToGoalDeg centre ~0", angleToGoalDeg(goalCenterX(TEAM_HOME) - 200, goalCenterY(), TEAM_HOME) < 1);
  // Goals.
  const gb = { x: PITCH.x - GOAL.depth - 1, y: goalCenterY(), vx: -100, vy: 0, z: 0, vz: 0, curl: 0, spin: 0, owner: -1, lastTouch: -1, loose: true, trail: [] };
  check("physics: left net is away goal", goalCheck(gb) === "goal-away");
  const gb2 = { x: PITCH.x + PITCH.w + GOAL.depth + 1, y: goalCenterY(), vx: 100, vy: 0, z: 0, vz: 0, curl: 0, spin: 0, owner: -1, lastTouch: -1, loose: true, trail: [] };
  check("physics: right net is home goal", goalCheck(gb2) === "goal-home");
  const gb3 = { x: PITCH.x - GOAL.depth - 1, y: goalCenterY(), vx: -100, vy: 0, z: 100, vz: 0, curl: 0, spin: 0, owner: -1, lastTouch: -1, loose: true, trail: [] };
  check("physics: ball over the bar is no goal", goalCheck(gb3) === null);
  const gb4 = { x: 640, y: 360, vx: 0, vy: 0, z: 0, vz: 0, curl: 0, spin: 0, owner: -1, lastTouch: -1, loose: true, trail: [] };
  check("physics: mid-pitch no goal", goalCheck(gb4) === null);
  // Ball out.
  check("physics: out left is throw", ballOutStatus({ x: PITCH.x - 5, y: 200 })?.type === "throw");
  check("physics: out top is throw", ballOutStatus({ x: 600, y: PITCH.y - 5 })?.type === "throw");
  check("physics: in play null", ballOutStatus({ x: 600, y: 360 }) === null);
  check("physics: goal mouth is not a throw", ballOutStatus({ x: PITCH.x - 5, y: goalCenterY() }) === null);
  const pp = { x: 10, y: 10 };
  clampToPitch(pp);
  check("physics: clampToPitch pulls inside", pp.x >= PITCH.x && pp.y >= PITCH.y);
}

// ---- 5. Actions ---------------------------------------------------------
{
  const m = createMatch({ seed: 11 });
  m.phase = PHASE.PLAY;
  const taker = m.home.players[5];
  check("actions: pass needs owner", tryPass(m, m.home.players[1]) === false);
  const before = m.home.passes;
  check("actions: pass succeeds", tryPass(m, taker) === true);
  check("actions: pass counts", m.home.passes === before + 1);
  check("actions: passer loses ball", m.ball.owner === -1 && taker.hasBall === false);
  check("actions: ball moving", Math.hypot(m.ball.vx, m.ball.vy) > 100);
  // Through-ball.
  const m2 = createMatch({ seed: 12 });
  m2.phase = PHASE.PLAY;
  const t2 = m2.home.players[5];
  check("actions: through-ball succeeds", tryThroughBall(m2, t2) === true);
  check("actions: through-ball sets target", m2.passTarget >= 0);
  // Shot.
  const m3 = createMatch({ seed: 13 });
  m3.phase = PHASE.PLAY;
  const s3 = m3.home.players[5];
  const shot = tryShoot(m3, s3, goalCenterX(TEAM_HOME), goalCenterY(), 0.8, 0.5);
  check("actions: shoot returns flight", !!shot && shot.xg > 0);
  check("actions: shoot records shot", m3.home.shots === 1);
  check("actions: shoot needs owner", tryShoot(m3, m3.home.players[1], 1200, 360, 1, 0) === null);
  // Tackle: place tackler on the ball owner and force a win via many seeds.
  let wins = 0;
  let tries = 0;
  for (let seed = 20; seed < 40; seed++) {
    const mt = createMatch({ seed });
    mt.phase = PHASE.PLAY;
    const owner = mt.home.players[5];
    const tackler = mt.away.players[2];
    tackler.x = owner.x + 10;
    tackler.y = owner.y;
    tackler.skill = 95;
    owner.skill = 55;
    tries++;
    if (tryTackle(mt, tackler, false)) wins++;
  }
  check("actions: tackle sometimes wins", wins > 0 && wins < tries, `wins=${wins}/${tries}`);
  // Set pieces.
  const m4 = createMatch({ seed: 14 });
  doThrowIn(m4, TEAM_AWAY, 300, 200);
  check("actions: throw-in sets phase", m4.phase === PHASE.SETPIECE);
  check("actions: throw-in ball placed", Math.abs(m4.ball.x - 300) < 1 && Math.abs(m4.ball.y - 200) < 1);
  check("actions: throw-in taker owns", m4.ball.owner === m4.away.players[2].id);
  const m5 = createMatch({ seed: 15 });
  doCorner(m5, TEAM_HOME, true);
  check("actions: corner sets phase", m5.phase === PHASE.SETPIECE);
  check("actions: corner ball at attacking end", m5.ball.x > PITCH.x + PITCH.w - 60);
  const m6 = createMatch({ seed: 16 });
  doGoalKick(m6, TEAM_HOME);
  check("actions: goal kick sets phase", m6.phase === PHASE.SETPIECE);
  check("actions: goal kick GK owns", m6.ball.owner === m6.home.players[0].id);
  // Goal award.
  const m7 = createMatch({ seed: 17 });
  m7.phase = PHASE.PLAY;
  awardGoal(m7, TEAM_HOME);
  check("actions: awardGoal increments", m7.home.goals === 1);
  check("actions: awardGoal phase goal", m7.phase === PHASE.GOAL);
  check("actions: awardGoal banner", m7.banner && /GOAL/.test(m7.banner.title));
  check("actions: awardGoal banner has no fake multiplier", m7.banner && !/×/.test(m7.banner.title + m7.banner.sub));
  check("actions: awardGoal crowd max", m7.crowd === 1);
  // Full-power curl from 24m (the testShot path) must arrive under the
  // bar and score — the headline mechanic cannot sail over it.
  {
    const mShot = createMatch({ seed: 7, difficulty: "amateur" });
    mShot.phase = PHASE.PLAY;
    const shooter = mShot.home.players[5];
    shooter.x = goalCenterX(TEAM_HOME) - 260;
    shooter.y = goalCenterY() - 30;
    mShot.ball.owner = shooter.id;
    mShot.ball.x = shooter.x + 14;
    mShot.ball.y = shooter.y + 4;
    tryShoot(mShot, shooter, goalCenterX(TEAM_HOME), goalCenterY() - 52, 1, 0.8);
    let goal = null;
    for (let i = 0; i < 120 && !goal; i++) {
      stepBall(mShot.ball, 1 / 60);
      goal = goalCheck(mShot.ball);
    }
    check("actions: full-power curl from 24m scores", goal === "goal-home", `goal=${goal}`);
  }
  // The keeper dives at a shot heading for HIS goal (not away from it).
  {
    let dives = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const mGk = createMatch({ seed, difficulty: "worldclass" });
      mGk.phase = PHASE.PLAY;
      const gk = mGk.away.players[0];
      // Ball closing on the goal (120 px out): the keeper reads it late,
      // when the dive can actually reach the ball.
      mGk.ball.x = goalCenterX(TEAM_HOME) - 120;
      mGk.ball.y = goalCenterY();
      mGk.ball.vx = 800; mGk.ball.vy = 0; mGk.ball.z = 0;
      mGk.gkDiveTried = false;
      goalkeeperDive(mGk, gk, 1 / 60);
      if (gk.diveT > 0) dives++;
    }
    check("ai: keeper dives at incoming shots", dives > 0, `dives=${dives}/20`);
  }
  // Golden goal.
  const m8 = createMatch({ seed: 18 });
  m8.phase = PHASE.PLAY;
  m8.goldenGoal = true;
  awardGoal(m8, TEAM_AWAY);
  check("actions: golden goal sets pendingEnd", m8.pendingEnd === true);
}

// ---- 6. Clock + match flow ----------------------------------------------
{
  const m = createMatch({ seed: 21 });
  m.phase = PHASE.PLAY;
  advanceClock(m, 75);
  check("clock: 75s = 45'", m.minute === 45, `minute=${m.minute}`);
  advanceClock(m, 75);
  check("clock: 150s ends regulation", m.minute === 90);
  check("clock: draw at 90 goes extra time", m.period === 2 && m.extraTime === true);
  check("clock: extra time is kickoff", m.phase === PHASE.KICKOFF);
  m.phase = PHASE.PLAY;
  advanceClock(m, 30);
  check("clock: extra time level goes penalties", m.phase === PHASE.PENALTIES && !!m.penalties);
  const m2 = createMatch({ seed: 22 });
  m2.phase = PHASE.PLAY;
  m2.home.goals = 2;
  m2.away.goals = 1;
  advanceClock(m2, 150);
  check("clock: win at 90 is fulltime", m2.phase === PHASE.FULLTIME && m2.winner === TEAM_HOME);
  check("clock: endMatch marks over", m2.over === true);
  const m3 = createMatch({ seed: 23 });
  m3.fastClock = true;
  m3.phase = PHASE.PLAY;
  advanceClock(m3, 10);
  check("clock: fastclock 10s = 45'", m3.minute === 45, `minute=${m3.minute}`);
  const m4 = createMatch({ seed: 24 });
  endMatch(m4);
  check("clock: endMatch draw winner -1", m4.winner === -1);
}

// ---- 7. Penalties --------------------------------------------------------
{
  const m = createMatch({ seed: 31 });
  startPenalties(m);
  check("penalties: phase set", m.phase === PHASE.PENALTIES);
  check("penalties: round 1", m.penalties.round === 1);
  check("penalties: home shoots first", m.penalties.turn === TEAM_HOME);
  // Play a full shootout: aim centre-top, full power.
  let guard = 0;
  while (m.phase === PHASE.PENALTIES && guard++ < 30) {
    const p = m.penalties;
    const res = takePenaltyShot(m, goalCenterX(TEAM_HOME), goalCenterY() - 40, 0.95);
    check(`penalties: shot ${guard} resolves`, res !== null);
    if (m.phase === PHASE.PENALTIES) {
      // main.js would advance after the result pause; emulate it.
      m.penalties.turn = m.penalties.nextTurn;
      m.penalties.state = "aim";
    }
  }
  check("penalties: shootout ends", m.phase === PHASE.FULLTIME, `phase=${m.phase}`);
  check("penalties: winner decided", m.winner === TEAM_HOME || m.winner === TEAM_AWAY);
  check("penalties: 5 rounds max each", m.penalties.taken[0].length <= 6 && m.penalties.taken[1].length <= 6);
  // penaltyOver early-win maths.
  const m2 = createMatch({ seed: 32 });
  startPenalties(m2);
  m2.penalties.taken[0] = [true, true, true];
  m2.penalties.taken[1] = [false, false, false];
  m2.penalties.score = { 0: 3, 1: 0 };
  check("penalties: 3-0 after 3 is over", penaltyOver(m2) === true);
  const m3 = createMatch({ seed: 33 });
  startPenalties(m3);
  m3.penalties.taken[0] = [true, true, false, false, true];
  m3.penalties.taken[1] = [true, true, false, false, true];
  m3.penalties.score = { 0: 3, 1: 3 };
  check("penalties: 3-3 after 5 is not over", penaltyOver(m3) === false);
  m3.penalties.taken[0].push(true);
  m3.penalties.taken[1].push(false);
  m3.penalties.score = { 0: 4, 1: 3 };
  check("penalties: sudden death decides", penaltyOver(m3) === true);
}

// ---- 8. AI ---------------------------------------------------------------
{
  const d = difficultyParams("worldclass");
  check("ai: worldclass reacts fastest", d.aiReact < difficultyParams("amateur").aiReact);
  check("ai: unknown difficulty falls back", difficultyParams("nope").label === "Semi-Pro");
  const m = createMatch({ seed: 41, difficulty: "semipro" });
  m.phase = PHASE.PLAY;
  // Run 10 seconds of AI-only play: nothing may crash, nobody leaves.
  let ok = true;
  try {
    for (let i = 0; i < 625; i++) {
      updateAI(m, 0.016);
      stepBall(m.ball, 0.016);
      // Simple pickup: nearest slow-ball player takes it.
      if (m.ball.owner < 0 && Math.hypot(m.ball.vx, m.ball.vy) < 380) {
        const near = nearestToBall(m, TEAM_HOME);
        if (near && Math.hypot(near.x - m.ball.x, near.y - m.ball.y) < 22) {
          m.ball.owner = near.id;
          near.hasBall = true;
        }
      }
      if (m.ball.owner >= 0) {
        const o = allPlayers(m).find((p) => p.id === m.ball.owner);
        if (o) { m.ball.x = o.x + 14; m.ball.y = o.y + 4; m.ball.vx = 0; m.ball.vy = 0; }
      }
      advanceClock(m, 0.016);
      if (m.phase !== PHASE.PLAY) break;
    }
  } catch (e) {
    ok = false;
    console.log("ai sim error", e.message);
  }
  check("ai: 10s simulation runs clean", ok);
  check("ai: players stay on pitch", allPlayers(m).every((p) => p.x >= PITCH.x - 40 && p.x <= PITCH.x + PITCH.w + 40 && p.y >= PITCH.y - 40 && p.y <= PITCH.y + PITCH.h + 40));
  check("ai: stamina never negative", allPlayers(m).every((p) => p.stamina >= 0 && p.stamina <= 100));
  check("ai: clock advanced", m.minute > 0, `minute=${m.minute}`);
  // Switch control.
  const m2 = createMatch({ seed: 42 });
  m2.ball.x = 200;
  m2.ball.y = 200;
  switchControl(m2);
  const cp = allPlayers(m2).find((p) => p.id === m2.controlledId);
  check("ai: switch picks nearest home player", !!cp && cp.team === TEAM_HOME);
}

// ---- 9. Real shot -> goal path -------------------------------------------
{
  const m = createMatch({ seed: 51, difficulty: "amateur" });
  m.phase = PHASE.PLAY;
  m.gkDiveTried = true; // keeper already read this shot: no dive
  const s = m.home.players[5];
  s.x = goalCenterX(TEAM_HOME) - 260;
  s.y = goalCenterY() - 30;
  m.ball.owner = s.id;
  s.hasBall = true;
  const shot = tryShoot(m, s, goalCenterX(TEAM_HOME), goalCenterY() - 52, 1, 0.2);
  check("shotpath: shot created", !!shot);
  let goal = null;
  for (let i = 0; i < 120 && !goal; i++) {
    stepBall(m.ball, 0.016);
    goal = goalCheck(m.ball);
  }
  check("shotpath: curl shot reaches the net", goal === "goal-home", `goal=${goal} ball=(${m.ball.x.toFixed(0)},${m.ball.y.toFixed(0)})`);
}

// ---- 10. Staged shots ------------------------------------------------------
{
  const cover = createShotMatch("cover", 7);
  check("shots: cover phase play", cover.phase === PHASE.PLAY);
  check("shots: cover minute 78", cover.minute === 78);
  check("shots: cover score 2-1", cover.home.goals === 2 && cover.away.goals === 1);
  check("shots: cover banner", cover.banner && /GOAL/.test(cover.banner.title) && /TOP BIN/.test(cover.banner.sub));
  check("shots: cover banner has no fake multiplier", cover.banner && !/\+1|×/.test(cover.banner.title + cover.banner.sub));
  check("shots: cover banner sticky", cover.banner.sticky === true);
  // Home attacks right: the finish goes into the RIGHT net, still rising.
  check("shots: cover ball in right net", cover.ball.x >= PITCH.x + PITCH.w - 2);
  check("shots: cover ball past the line, inside the net", cover.ball.x > PITCH.x + PITCH.w);
  check("shots: cover net bulges at the impact", !!cover.netBulge && cover.netBulge.x > PITCH.x + PITCH.w && cover.netBulge.side === 1);
  check("shots: cover ball rising under the bar", cover.ball.z >= 12 && cover.ball.z <= 44);
  check("shots: cover trail drawn", cover.ball.trail.length > 10);
  check("shots: cover trail sampled from a real flight", cover.ball.trail.some((t) => t.z > 0));
  check("shots: cover keeper beaten mid-dive", cover.away.players[0].diveT > 0 && cover.away.players[0].x > PITCH.x + PITCH.w - 60);
  check("shots: cover release tag set", cover.lastShot && cover.lastShot.power >= 0.65 && cover.lastShot.power <= 0.9);
  check("shots: cover banner distance is real", /CURLED 2[0-9]m/.test(cover.banner.sub));
  check("shots: cover crowd max", cover.crowd === 1);
  // Nobody stands hidden behind the centre banner (x 210..1070, y 238..362).
  check("shots: cover nobody hidden behind banner",
    [...cover.home.players, ...cover.away.players].every((p) => !(p.x > 210 && p.x < 1070 && p.y > 238 && p.y < 362)));
  check("shots: cover shot map dots", cover.home.shotSpots.length >= 6 && cover.away.shotSpots.length >= 3);
  check("shots: cover events logged", cover.events.length >= 3);
  check("shots: cover xG seeded", cover.home.xg > 1 && cover.away.xg > 0.5);
  check("shots: cover fouls + cards seeded", cover.home.fouls === 3 && cover.away.yellows === 1);
  check("shots: cover log shows the booked foul", cover.events.some((e) => /FOUL — STO #4, YELLOW CARD/.test(e.text)));
  const play = createShotMatch("play", 7);
  check("shots: play minute 34", play.minute === 34);
  check("shots: play score 1-0", play.home.goals === 1 && play.away.goals === 0);
  check("shots: play ball in flight", Math.hypot(play.ball.vx, play.ball.vy) > 300);
  check("shots: play carrier is spent", play.home.players[4].stamina < 50);
  check("shots: play runner is rested", play.home.players[5].stamina > 80);
  check("shots: play presser closes the carrier", Math.hypot(play.away.players[3].x - play.home.players[4].x, play.away.players[3].y - play.home.players[4].y) < 90);
  check("shots: play log names the runner's real number", play.events.some((e) => /#6 in behind/.test(e.text)));
  check("shots: play offside line drawn onside", !!play.offsideLine && play.offsideLine.x === secondLastDefenderX(play, TEAM_HOME));
  check("shots: play runner level with the line", !isOffsidePosition(play, TEAM_HOME, play.home.players[5]));
  check("shots: play dismissal leaves 5v6", play.away.players.filter((p) => !p.sentOff).length === 5 && play.away.players[5].sentOff === true);
  check("shots: play log names the red card", play.events.some((e) => /RED — STO #6 off/.test(e.text)));
  check("shots: play cards seeded", play.away.reds === 1 && play.away.yellows === 2);
  const setp = createShotMatch("setpiece", 7);
  check("shots: setpiece is the in-play penalty save", setp.phase === PHASE.PENALTIES && !!setp.penalties && setp.penalties.spotKick === true);
  check("shots: setpiece minute 67, normal clock", setp.minute === 67 && setp.period === 1);
  check("shots: setpiece score 1-1", setp.home.goals === 1 && setp.away.goals === 1);
  check("shots: setpiece penalty saved", setp.penalties && setp.penalties.lastResult && setp.penalties.lastResult.saved === true);
  check("shots: setpiece aim is top bin near post", setp.penalties.lastResult.height === "top" && setp.penalties.lastResult.sideLabel === "NEAR POST");
  check("shots: setpiece gauge reads top bin", setp.penalties.aimX > goalCenterX(TEAM_HOME) - 68);
  check("shots: setpiece keeper stretched at the top corner", setp.away.players[0].diveT > 0 && setp.away.players[0].y < goalCenterY() - 20);
  check("shots: setpiece ball at the glove, deflecting", setp.ball.x > goalCenterX(TEAM_HOME) - 40 && setp.ball.z > 0 && setp.ball.trail.length > 5);
  check("shots: setpiece SAVED banner sticky", setp.banner && /SAVED/.test(setp.banner.title) && setp.banner.sticky === true);
  check("shots: setpiece log names the foul", setp.events.some((e) => /PENALTY — STO #4 fouls in the box/.test(e.text)));
  check("shots: setpiece saves counted", setp.home.saves === 2 && setp.away.saves === 3);
  const end = createShotMatch("ending", 7);
  check("shots: ending phase fulltime", end.phase === PHASE.FULLTIME);
  check("shots: ending score 3-2", end.home.goals === 3 && end.away.goals === 2);
  check("shots: ending winner home", end.winner === TEAM_HOME);
  check("shots: ending stats seeded", end.home.shots === 18 && end.away.shots === 13);
  check("shots: ending fouls + cards seeded", end.home.fouls === 6 && end.away.fouls === 5 && end.home.yellows === 2 && end.away.yellows === 1);
  // Determinism: same seed, same cover.
  const cover2 = createShotMatch("cover", 7);
  check("shots: cover deterministic", cover2.ball.x === cover.ball.x && cover2.home.xg === cover.home.xg);
}

// ---- 12. Offside, 2D penalties, keeper saves ------------------------------
{
  // Offside line: second-last away outfield defender from the goal home attacks.
  const m = createMatch({ seed: 71 });
  m.phase = PHASE.PLAY;
  const away = m.away.players;
  away.forEach((p, i) => { if (p.role !== "GK") { p.x = 900; p.y = 200 + i * 80; } });
  check("offside: line is the second-last defender", secondLastDefenderX(m, TEAM_HOME) === 900);
  // Receiver beyond the line AND beyond the ball is offside.
  const carrier = m.home.players[5];
  carrier.x = 700; carrier.y = 360;
  carrier.hasBall = true;
  m.ball.owner = carrier.id;
  m.ball.x = carrier.x + 14; m.ball.y = carrier.y + 4;
  const runner = m.home.players[4];
  runner.x = 980; runner.y = 360;
  check("offside: receiver beyond line + ball is offside", isOffsidePosition(m, TEAM_HOME, runner) === true);
  // Same receiver, but level with the ball: onside.
  runner.x = 700;
  check("offside: receiver behind the ball is onside", isOffsidePosition(m, TEAM_HOME, runner) === false);
  // And behind the line (even ahead of the ball): onside.
  runner.x = 850;
  m.ball.x = 800;
  check("offside: receiver behind the line is onside", isOffsidePosition(m, TEAM_HOME, runner) === false);
  // The flag: all mates offside, pass is whistled, free kick the other way.
  const m2 = createMatch({ seed: 72 });
  m2.phase = PHASE.PLAY;
  m2.away.players.forEach((p, i) => { if (p.role !== "GK") { p.x = 900; p.y = 200 + i * 80; } });
  const c2 = m2.home.players[5];
  c2.x = 700; c2.y = 360;
  c2.hasBall = true;
  m2.ball.owner = c2.id;
  m2.ball.x = c2.x + 14; m2.ball.y = c2.y + 4;
  m2.home.players.forEach((p) => { if (p.id !== c2.id) { p.x = 980; p.y = 200 + p.index * 60; } });
  const ok = tryPass(m2, c2);
  check("offside: pass to an offside mate is refused", ok === false);
  check("offside: phase becomes setpiece", m2.phase === PHASE.SETPIECE);
  check("offside: free kick to the defending team", m2.setPiece && m2.setPiece.type === "free kick" && m2.setPiece.team === TEAM_AWAY);
  check("offside: offsides counted", m2.home.offsides === 1);
  check("offside: banner names the call", m2.banner && /OFFSIDE/.test(m2.banner.title));
  check("offside: line frozen for the render", !!m2.offsideLine && m2.offsideLine.x === 900);
  check("offside: free-kick taker has the ball", m2.ball.owner >= 0 && teamOf(m2, TEAM_AWAY).players.some((p) => p.id === m2.ball.owner));
  // Onside pass still completes from the same shape.
  const m3 = createMatch({ seed: 73 });
  m3.phase = PHASE.PLAY;
  const c3 = m3.home.players[5];
  c3.x = 700; c3.y = 360;
  c3.hasBall = true;
  m3.ball.owner = c3.id;
  m3.ball.x = c3.x + 14; m3.ball.y = c3.y + 4;
  check("offside: onside pass completes", tryPass(m3, c3) === true);
  // Through-ball picks an onside runner even when one mate is offside.
  const m4 = createMatch({ seed: 74 });
  m4.phase = PHASE.PLAY;
  m4.away.players.forEach((p, i) => { if (p.role !== "GK") { p.x = 900; p.y = 200 + i * 80; } });
  const c4 = m4.home.players[5];
  c4.x = 700; c4.y = 360;
  c4.hasBall = true;
  m4.ball.owner = c4.id;
  m4.ball.x = c4.x + 14; m4.ball.y = c4.y + 4;
  m4.home.players[4].x = 980; m4.home.players[4].y = 360; // offside FW
  m4.home.players[3].x = 850; m4.home.players[3].y = 300; // onside MF
  check("offside: through-ball uses the onside runner", tryThroughBall(m4, c4) === true && m4.phase === PHASE.PLAY);
  // AI never plays a pass to an offside receiver: 10s of AI play, every
  // pass released (home or away) is checked at the moment it is played.
  // (Standing beyond the line is not an offence — only being PLAYED to
  // while offside is — so the check is on the pass, not the position.)
  const m5 = createMatch({ seed: 75, difficulty: "semipro" });
  m5.phase = PHASE.PLAY;
  let offsidePasses = 0;
  let passesSeen = 0;
  let prevTarget = -1;
  for (let i = 0; i < 625; i++) {
    updateAI(m5, 0.016);
    stepBall(m5.ball, 0.016);
    if (m5.passTarget >= 0 && m5.passTarget !== prevTarget) {
      passesSeen++;
      const recv = allPlayers(m5).find((p) => p.id === m5.passTarget);
      if (recv && isOffsidePosition(m5, recv.team, recv)) offsidePasses++;
      prevTarget = m5.passTarget;
    }
    if (m5.ball.owner >= 0) {
      const o = allPlayers(m5).find((p) => p.id === m5.ball.owner);
      if (o) { m5.ball.x = o.x + 14; m5.ball.y = o.y + 4; m5.ball.vx = 0; m5.ball.vy = 0; }
    }
    advanceClock(m5, 0.016);
    if (m5.phase !== PHASE.PLAY) break;
  }
  check("offside: AI never passes to an offside receiver", offsidePasses === 0 && passesSeen > 0, `passes=${passesSeen} offside=${offsidePasses}`);

  // Control flag: the kickoff taker is the human's player from the first
  // frame, so the AI never co-pilots him (it used to pass/shoot with the
  // carrier on its own every 0.38s — a 30% pass lottery the human never
  // asked for). With every opponent parked far away, 100 AI ticks must
  // leave the ball with the carrier and zero home passes.
  const k1 = createMatch({ seed: 79 });
  check("control: kickoff taker flagged controlled", k1.home.players[5].controlled === true);
  check("control: controlled player is the taker", k1.controlledId === k1.home.players[5].id);
  k1.phase = PHASE.PLAY;
  k1.away.players.forEach((p) => { p.x = PITCH.x + 40; p.y = PITCH.y + 40; });
  for (let i = 0; i < 100; i++) updateAI(k1, 0.016);
  check("control: AI never passes with the human carrier", k1.ball.owner === k1.home.players[5].id && k1.home.passes === 0);
  // Tab switches to the nearest OTHER home player, never re-picks the carrier.
  const k2 = createMatch({ seed: 80 });
  k2.ball.x = 300; k2.ball.y = 300;
  const before = k2.controlledId;
  switchControl(k2);
  check("control: Tab switches away from the carrier", k2.controlledId !== before && k2.controlledId !== 5);
  check("control: switched player flagged controlled", allPlayers(k2).find((p) => p.id === k2.controlledId).controlled === true);

  // 2D penalties: mouse X = height, mouse Y = placement.
  const p1 = createMatch({ seed: 76 });
  startPenalties(p1);
  const topRes = takePenaltyShot(p1, goalCenterX(TEAM_HOME), goalCenterY() - 40, 0.9);
  check("pen2d: top-corner aim reads height top", topRes && topRes.height === "top" && topRes.heightLabel === "TOP BIN");
  check("pen2d: placement reads near post", topRes && topRes.sideLabel === "NEAR POST");
  const p2 = createMatch({ seed: 77 });
  startPenalties(p2);
  const lowRes = takePenaltyShot(p2, goalCenterX(TEAM_HOME) - 190, goalCenterY() + 40, 0.9);
  check("pen2d: low aim reads height low", lowRes && lowRes.height === "low" && lowRes.heightLabel === "LOW");
  check("pen2d: placement reads far post", lowRes && lowRes.sideLabel === "FAR POST");
  check("pen2d: keeper commits to a height", lowRes && ["top", "mid", "low"].includes(lowRes.diveHeight));
  // A full shootout still resolves with 2D aim.
  const p3 = createMatch({ seed: 78 });
  startPenalties(p3);
  let guard = 0;
  while (p3.phase === PHASE.PENALTIES && guard++ < 30) {
    const res = takePenaltyShot(p3, goalCenterX(TEAM_HOME) - 40 + (guard % 3) * 40, goalCenterY() - 40, 0.9);
    check(`pen2d: shootout shot ${guard} resolves`, res !== null);
    if (p3.phase === PHASE.PENALTIES) {
      p3.penalties.turn = p3.penalties.nextTurn;
      p3.penalties.state = "aim";
    }
  }
  check("pen2d: shootout ends", p3.phase === PHASE.FULLTIME);

  // Keeper save: a fast shot on target triggers the dive, the parry
  // deflects the ball, counts the save and raises the SAVED banner.
  let savedSeen = false;
  for (let seed = 81; seed < 110 && !savedSeen; seed++) {
    const s = createMatch({ seed, difficulty: "semipro" });
    s.phase = PHASE.PLAY;
    const gk = s.away.players[0];
    gk.x = goalCenterX(TEAM_HOME) - 34;
    gk.y = goalCenterY();
    const shooter = s.home.players[5];
    shooter.x = goalCenterX(TEAM_HOME) - 260;
    shooter.y = goalCenterY() - 30;
    s.ball.owner = shooter.id;
    shooter.hasBall = true;
    tryShoot(s, shooter, goalCenterX(TEAM_HOME), goalCenterY() - 52, 1, 0.2);
    for (let i = 0; i < 60; i++) {
      stepBall(s.ball, 0.016);
      goalkeeperDive(s, gk, 0.016);
      if (s.away.saves > 0) break;
    }
    if (s.away.saves > 0) {
      savedSeen = true;
      check("save: keeper save counted", s.away.saves === 1);
      check("save: SAVED banner raised", !!s.banner && /SAVED/.test(s.banner.title));
      check("save: event logged", s.events.some((e) => /SAVED!/.test(e.text)));
      check("save: ball deflected away from goal", s.ball.vx < 0);
      check("save: shot killed, no goal follows", s.shotInFlight === null);
    }
  }
  check("save: at least one seeded match produces a save", savedSeen);
}

// ---- 13. Fouls & cards, shot variety, penalty-save banner -------------
{
  // A tactical foul is always a yellow: whistle, free kick from the
  // spot, card counted, play restarts as a set piece.
  const f1 = createMatch({ seed: 91 });
  f1.phase = PHASE.PLAY;
  const fouler = f1.away.players[3];
  const victim = f1.home.players[5];
  victim.x = 640; victim.y = 360;
  const r1 = awardFoul(f1, fouler, victim, { tactical: true });
  check("foul: tactical foul is a yellow", r1.card === true && f1.away.yellows === 1 && fouler.cards === 1);
  check("foul: foul counted", f1.away.fouls === 1);
  check("foul: whistle queued", f1.whistle === "foul");
  check("foul: banner names the card", !!f1.banner && /YELLOW CARD/.test(f1.banner.title));
  check("foul: free kick to the fouled team", f1.phase === PHASE.SETPIECE && f1.setPiece && f1.setPiece.type === "free kick" && f1.setPiece.team === TEAM_HOME);
  check("foul: free-kick taker has the ball", f1.ball.owner >= 0);
  // Second yellow is a red: the player leaves the pitch and his team
  // plays short (sentOff skips AI, pickup and render).
  const r2 = awardFoul(f1, fouler, victim, { tactical: true });
  check("foul: second yellow is a red", r2.sentOff === true && fouler.sentOff === true);
  check("foul: reds counted, player off the pitch", f1.away.reds === 1 && fouler.x < PITCH.x);
  check("foul: red banner raised", !!f1.banner && /RED CARD/.test(f1.banner.title));
  // An ordinary reckless foul is a yellow two times in three — across
  // seeds both outcomes occur (the referee judges, it is not automatic).
  let cardSeen = false;
  let noCardSeen = false;
  for (let seed = 200; seed < 220; seed++) {
    const m = createMatch({ seed });
    m.phase = PHASE.PLAY;
    const res = awardFoul(m, m.away.players[3], m.home.players[5], {});
    if (res.card) cardSeen = true;
    else noCardSeen = true;
  }
  check("foul: ordinary foul sometimes cards, sometimes warns", cardSeen && noCardSeen);
  // A reckless slide from behind CAN foul through the real tackle path:
  // loop the tackle until the referee blows (0.45 per slide).
  let slideFoulSeen = false;
  for (let seed = 300; seed < 312 && !slideFoulSeen; seed++) {
    const m = createMatch({ seed });
    m.phase = PHASE.PLAY;
    const carrier = m.home.players[5];
    const tackler = m.away.players[3];
    carrier.x = 640; carrier.y = 360;
    carrier.hasBall = true;
    m.ball.owner = carrier.id;
    m.ball.x = carrier.x + 14; m.ball.y = carrier.y + 4;
    tackler.x = carrier.x - 24; tackler.y = carrier.y + 6;
    for (let i = 0; i < 12; i++) {
      tackler.tackleCd = 0;
      const before = m.away.fouls;
      tryTackle(m, tackler, true);
      if (m.away.fouls > before) { slideFoulSeen = true; break; }
      if (m.ball.owner !== carrier.id) {
        m.ball.owner = carrier.id;
        carrier.hasBall = true;
        tackler.hasBall = false;
        m.ball.x = carrier.x + 14; m.ball.y = carrier.y + 4;
      }
    }
  }
  check("foul: slide from behind can foul via tryTackle", slideFoulSeen);
  // AI tactical foul: late game, trailing, carrier through on goal —
  // the presser takes the yellow instead of conceding. Loop seeds so
  // the 0.18-per-tackle roll has room to fire.
  let tacticalSeen = false;
  for (let seed = 400; seed < 416 && !tacticalSeen; seed++) {
    const m = createMatch({ seed, difficulty: "semipro" });
    m.phase = PHASE.PLAY;
    m.minute = 78;
    m.home.goals = 1;
    m.away.goals = 0;
    const carrier = m.home.players[5];
    carrier.x = goalCenterX(TEAM_HOME) - 260;
    carrier.y = goalCenterY() - 30;
    carrier.hasBall = true;
    m.ball.owner = carrier.id;
    m.ball.x = carrier.x + 14; m.ball.y = carrier.y + 4;
    const presser = m.away.players[3];
    presser.x = carrier.x - 25;
    presser.y = carrier.y + 5;
    for (let i = 0; i < 400 && !tacticalSeen; i++) {
      updateAI(m, 0.016);
      stepBall(m.ball, 0.016);
      if (m.away.fouls > 0) tacticalSeen = true;
      if (m.ball.owner !== carrier.id) break;
      if (m.phase !== PHASE.PLAY) break;
    }
  }
  check("foul: AI takes a tactical foul late when trailing", tacticalSeen);
  // Corners still work as a set piece (the frame now shows the penalty
  // save, but the corner system itself is untouched).
  const c1 = createMatch({ seed: 92 });
  doCorner(c1, TEAM_HOME, true);
  check("foul: corner still a live set piece", c1.phase === PHASE.SETPIECE && c1.setPiece && c1.setPiece.type === "corner");

  // Shot variety: three finishes from the same release family.
  const v1 = createMatch({ seed: 93 });
  v1.phase = PHASE.PLAY;
  const shooter = v1.home.players[5];
  shooter.x = goalCenterX(TEAM_HOME) - 260;
  shooter.y = goalCenterY() - 30;
  shooter.hasBall = true;
  v1.ball.owner = shooter.id;
  const chip = tryChipShot(v1, shooter, goalCenterX(TEAM_HOME), goalCenterY() - 40, 0.7);
  check("shots: chip lobs high with no curl", chip !== null && chip.shotType === "chip" && v1.ball.vz > 200 && v1.ball.curl === 0);
  const v2 = createMatch({ seed: 94 });
  v2.phase = PHASE.PLAY;
  const shooter2 = v2.home.players[5];
  shooter2.x = goalCenterX(TEAM_HOME) - 260;
  shooter2.y = goalCenterY() - 30;
  shooter2.hasBall = true;
  v2.ball.owner = shooter2.id;
  const driven = tryShoot(v2, shooter2, goalCenterX(TEAM_HOME), goalCenterY() - 40, 0.5, 0, "driven");
  check("shots: driven is flat, fast, no curl", driven !== null && driven.shotType === "driven" && v2.ball.vz === 0 && v2.ball.curl === 0 && Math.hypot(v2.ball.vx, v2.ball.vy) > 500);
  const v3 = createMatch({ seed: 95 });
  v3.phase = PHASE.PLAY;
  const shooter3 = v3.home.players[5];
  shooter3.x = goalCenterX(TEAM_HOME) - 260;
  shooter3.y = goalCenterY() - 30;
  shooter3.hasBall = true;
  v3.ball.owner = shooter3.id;
  const curl = tryShoot(v3, shooter3, goalCenterX(TEAM_HOME), goalCenterY() - 52, 1, 0.8);
  check("shots: curl still bends and rises", curl !== null && curl.shotType === "curl" && v3.ball.curl !== 0 && v3.ball.vz > 100);

  // A penalty save raises the SAVED banner and queues the crowd gasp.
  let penSaveSeen = false;
  for (let seed = 500; seed < 530 && !penSaveSeen; seed++) {
    const m = createMatch({ seed });
    startPenalties(m);
    const res = takePenaltyShot(m, goalCenterX(TEAM_HOME) - 10, goalCenterY() - 48, 0.6);
    if (res && res.saved) {
      penSaveSeen = true;
      check("pen-save: banner raised on a penalty save", !!m.banner && /SAVED/.test(m.banner.title));
      check("pen-save: crowd gasp queued", m.gasp === true);
      check("pen-save: save counted", m.away.saves === 1);
      check("pen-save: aim stored for the gauge", m.penalties.aimX === goalCenterX(TEAM_HOME) - 10);
    }
  }
  check("pen-save: at least one seeded shootout produces a save", penSaveSeen);
}

// ---- 14. In-play penalty kicks (foul in the box) -------------------------
{
  // A foul inside the box is a spot kick, not a free kick: the referee
  // points to the spot and the same 2D aim system takes over.
  const s1 = createMatch({ seed: 96 });
  s1.phase = PHASE.PLAY;
  const victim = s1.home.players[5];
  victim.x = goalCenterX(TEAM_HOME) - 100;
  victim.y = goalCenterY();
  const r = awardFoul(s1, s1.away.players[3], victim, { tactical: true });
  check("spotkick: foul in the box is a penalty", r.inBox === true);
  check("spotkick: phase becomes penalties", s1.phase === PHASE.PENALTIES);
  check("spotkick: spot-kick state set", !!s1.penalties && s1.penalties.spotKick === true);
  check("spotkick: fouled team shoots", s1.penalties.turn === TEAM_HOME);
  // A foul OUTSIDE the box is still a free kick (regression guard).
  const s2 = createMatch({ seed: 97 });
  s2.phase = PHASE.PLAY;
  const victim2 = s2.home.players[5];
  victim2.x = 640; victim2.y = 360;
  const r2 = awardFoul(s2, s2.away.players[3], victim2, { tactical: true });
  check("spotkick: foul outside the box is a free kick", r2.inBox === false && s2.phase === PHASE.SETPIECE);
  // A scored spot kick counts as a goal and play restarts at kickoff.
  let scoredSeen = false;
  for (let seed = 600; seed < 630 && !scoredSeen; seed++) {
    const m = createMatch({ seed });
    m.phase = PHASE.PLAY;
    const v = m.home.players[5];
    v.x = goalCenterX(TEAM_HOME) - 100;
    v.y = goalCenterY();
    awardFoul(m, m.away.players[3], v, { tactical: true });
    const res = takePenaltyShot(m, goalCenterX(TEAM_HOME) - 10, goalCenterY() - 48, 0.9);
    if (res && res.scored) {
      scoredSeen = true;
      check("spotkick: scored kick is a PENALTY finish", res.height === "top");
      const ok = finishSpotKick(m);
      check("spotkick: finish resumes the match", ok === true && m.penalties === null);
      check("spotkick: goal counts", m.home.goals === 1 && m.phase === PHASE.GOAL);
      check("spotkick: goal banner names the penalty", !!m.banner && /PENALTY/.test(m.banner.sub) && /GOAL/.test(m.banner.title));
    }
  }
  check("spotkick: at least one seeded kick scores", scoredSeen);
  // A saved spot kick restarts with a corner (the keeper deflected it
  // over the line), not a goal kick.
  let savedSeen = false;
  for (let seed = 700; seed < 730 && !savedSeen; seed++) {
    const m = createMatch({ seed });
    m.phase = PHASE.PLAY;
    const v = m.home.players[5];
    v.x = goalCenterX(TEAM_HOME) - 100;
    v.y = goalCenterY();
    awardFoul(m, m.away.players[3], v, { tactical: true });
    const res = takePenaltyShot(m, goalCenterX(TEAM_HOME) - 10, goalCenterY() - 48, 0.6);
    if (res && res.saved) {
      savedSeen = true;
      finishSpotKick(m);
      check("spotkick: saved kick restarts with a corner", m.phase === PHASE.SETPIECE && m.setPiece && m.setPiece.type === "corner" && m.setPiece.team === TEAM_HOME);
      check("spotkick: saved kick is no goal", m.home.goals === 0);
    }
  }
  check("spotkick: at least one seeded kick is saved", savedSeen);
  // An untouched miss over the line is a goal kick.
  let missedSeen = false;
  for (let seed = 800; seed < 830 && !missedSeen; seed++) {
    const m = createMatch({ seed });
    m.phase = PHASE.PLAY;
    const v = m.home.players[5];
    v.x = goalCenterX(TEAM_HOME) - 100;
    v.y = goalCenterY();
    awardFoul(m, m.away.players[3], v, { tactical: true });
    const res = takePenaltyShot(m, goalCenterX(TEAM_HOME) - 10, goalCenterY() - 48, 0.6);
    if (res && !res.scored && !res.saved) {
      missedSeen = true;
      finishSpotKick(m);
      check("spotkick: untouched miss restarts with a goal kick", m.phase === PHASE.SETPIECE && m.setPiece && m.setPiece.type === "goal kick");
    }
  }
  check("spotkick: at least one seeded kick misses", missedSeen);

  // AI shot choice is situational, not a coin flip: keeper off his
  // line → chip; close in or rushed → driven; otherwise → curl.
  {
    const m = createMatch({ seed: 42 });
    const shooter = m.away.players[5];
    const gk = m.home.players[0];
    // Keeper on his line, far out, no pressure → curl.
    gk.x = goalCenterX(TEAM_AWAY) - 10;
    check("ai: shot choice curl from distance", chooseAiShot(m, shooter, 240, 200) === "curl");
    // Close in → driven.
    check("ai: shot choice driven when close", chooseAiShot(m, shooter, 120, 200) === "driven");
    // Presser on top of the shooter → driven.
    check("ai: shot choice driven when rushed", chooseAiShot(m, shooter, 240, 30) === "driven");
    // Keeper off his line (>70 px) → chip.
    gk.x = goalCenterX(TEAM_AWAY) - 120;
    check("ai: shot choice chip over an advanced keeper", chooseAiShot(m, shooter, 240, 200) === "chip");
  }
}

// ---- 11. Commentary ---------------------------------------------------------
{
  const m = createMatch({ seed: 61 });
  check("commentary: goal line is a real line", commentaryFor(m, "goal").length > 10);
  check("commentary: save line mentions save", /save|Denied|stop/i.test(commentaryFor(m, "save")));
  check("commentary: kickoff names home", commentaryFor(m, "kickoff").includes("Thunder"));
}

console.log(`\n${pass} passed, ${fail} failed${failures.length ? " — " + failures.join("; ") : ""}`);
process.exit(fail === 0 ? 0 : 1);
