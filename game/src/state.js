// THUNDER CURL — match state: teams, players, ball, clock, stats and the
// event log. Pure data + tiny transitions; rendering and AI read it, they
// never rebuild it.
import {
  PITCH, GOAL, PLAYER_R, BALL_R, FORMATIONS, TEAMS, MATCH_SECONDS,
  EXTRA_TIME_SECONDS, TUNE, TEAM_HOME, TEAM_AWAY,
} from "./config.js";
import { createRng } from "./random.js";

export const PHASE = {
  MENU: "menu",
  KICKOFF: "kickoff",
  PLAY: "play",
  GOAL: "goal",
  SETPIECE: "setpiece",
  FULLTIME: "fulltime",
  PENALTIES: "penalties",
};

export function goalCenterX(team) {
  // The goal a team ATTACKS: home attacks right, away attacks left.
  return team === TEAM_HOME ? PITCH.x + PITCH.w : PITCH.x;
}

export function goalCenterY() {
  return PITCH.y + PITCH.h / 2;
}

// The offside line for an attacking team: the x of the second-last
// opponent counting from the goal the team attacks (goalkeeper included,
// as in real football). A receiver beyond this line AND beyond the ball
// is offside when the pass is released.
export function secondLastDefenderX(match, attackingTeam) {
  const dir = attackingTeam === TEAM_HOME ? 1 : -1;
  const defs = teamOf(match, otherTeam(attackingTeam)).players
    .map((p) => p.x)
    // Closest to the goal under attack first: for a team attacking
    // right (dir 1) that is descending x, for a team attacking left
    // ascending x. defs[0] is the last defender (usually the keeper),
    // defs[1] the second-last — the offside line. (An earlier version
    // sorted the other way and returned the second-DEEPEST defender,
    // which flagged onside runners as offside.)
    .sort((a, b) => (b - a) * dir);
  return defs.length > 1 ? defs[1] : goalCenterX(otherTeam(attackingTeam));
}

export function isOffsidePosition(match, team, player) {
  const dir = team === TEAM_HOME ? 1 : -1;
  const lineX = secondLastDefenderX(match, team);
  const beyondLine = (player.x - lineX) * dir > 2;
  const beyondBall = (player.x - match.ball.x) * dir > 2;
  return beyondLine && beyondBall;
}

function otherTeam(t) {
  return t === TEAM_HOME ? TEAM_AWAY : TEAM_HOME;
}

export function formationSpots(team, formation) {
  const spots = FORMATIONS[formation];
  const dir = team === TEAM_HOME ? 1 : -1;
  // The keeper guards his own goal: left for home, right for away. (An
  // earlier version put both keepers on the left; the away keeper then
  // had to shuffle the whole pitch while his goal stood empty.)
  const list = [{ x: dir === 1 ? 0.045 : 0.955, y: 0.5, role: "GK" }];
  spots.forEach(([fx, fy, role]) => {
    const x = dir === 1 ? fx : 1 - fx;
    list.push({ x, y: fy, role });
  });
  return list.map((s) => ({
    x: PITCH.x + s.x * PITCH.w,
    y: PITCH.y + s.y * PITCH.h,
    role: s.role,
  }));
}

export function createPlayer(team, index, spot, teamDef, rng) {
  const skill = 62 + Math.round((teamDef.rating - 70) * 0.9) + rng.int(-4, 4);
  return {
    id: team * 10 + index,
    team,
    index,
    role: spot.role,
    x: spot.x,
    y: spot.y,
    vx: 0,
    vy: 0,
    homeX: spot.x,
    homeY: spot.y,
    stamina: 100,
    skill: Math.max(55, Math.min(96, skill)),
    number: index + 1,
    cards: 0, // yellow cards accumulated; 2 = red, sent off
    sentOff: false,
    sprinting: false,
    tackleCd: 0,
    sliding: 0,
    diveX: 0,
    diveY: 0,
    diveT: 0,
    hasBall: false,
    controlled: false,
    speed: 1,
  };
}

export function createTeamState(team, teamIndex, formation, rng) {
  const def = TEAMS[teamIndex];
  const spots = formationSpots(team, formation);
  return {
    def,
    formation,
    players: spots.map((s, i) => createPlayer(team, i, s, def, rng)),
    goals: 0,
    shots: 0,
    shotsOnTarget: 0,
    xg: 0,
    passes: 0,
    passesDone: 0,
    tackles: 0,
    saves: 0, // keeper parries that kill a shot on target
    offsides: 0, // times this side was caught beyond the line
    fouls: 0, // fouls committed (free kicks conceded)
    yellows: 0, // yellow cards shown to this side
    reds: 0, // red cards shown to this side
    possession: 0,
    shotSpots: [], // {x, y, scored} for the shot map
  };
}

export function createMatch(opts = {}) {
  const rng = createRng(opts.seed ?? 7);
  const homeIdx = opts.homeTeam ?? 0;
  const awayIdx = opts.awayTeam ?? 1;
  const match = {
    seed: opts.seed ?? 7,
    rng,
    difficulty: opts.difficulty ?? "semipro",
    home: createTeamState(TEAM_HOME, homeIdx, opts.homeFormation ?? "2-2-1", rng),
    away: createTeamState(TEAM_AWAY, awayIdx, opts.awayFormation ?? "1-3-1", rng),
    ball: {
      x: PITCH.x + PITCH.w / 2, y: PITCH.y + PITCH.h / 2,
      vx: 0, vy: 0, z: 0, vz: 0, curl: 0, spin: 0,
      owner: -1, lastTouch: -1, loose: true, trail: [],
    },
    phase: PHASE.MENU,
    phaseT: 0,
    clock: 0, // real seconds elapsed in the current period
    minute: 0, // displayed game minute (0..90, then 91..120)
    period: 1, // 1 = regulation, 2 = extra time
    extraTime: false,
    goldenGoal: false,
    kickoffTeam: TEAM_HOME,
    controlledId: 1, // home outfield player nearest the ball at kickoff
    charge: 0,
    charging: false,
    aimX: PITCH.x + PITCH.w,
    aimY: goalCenterY(),
    banner: null, // {title, sub, t, kind}
    events: [], // {minute, text, kind}
    commentary: "",
    commentaryT: 0,
    crowd: 0, // 0..1 excitement, drives particles + wave
    crowdWave: 0,
    winner: -1,
    penalties: null,
    stats: { homePoss: 0, awayPoss: 0 },
    fastClock: !!opts.fastClock,
    over: false,
    muted: false,
    paused: false,
    helpOpen: false,
  };
  resetKickoff(match, TEAM_HOME, true);
  match.phase = PHASE.MENU; // resetKickoff poses the teams; the menu shows them
  match.phaseT = 0;
  return match;
}

export function teamOf(match, team) {
  return team === TEAM_HOME ? match.home : match.away;
}

export function allPlayers(match) {
  return match.home.players.concat(match.away.players);
}

export function controlledPlayer(match) {
  return allPlayers(match).find((p) => p.id === match.controlledId) || match.home.players[1];
}

export function nearestToBall(match, team, excludeId = -1) {
  let best = null;
  let bestD = Infinity;
  for (const p of teamOf(match, team).players) {
    if (p.id === excludeId) continue;
    const d = (p.x - match.ball.x) ** 2 + (p.y - match.ball.y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

export function resetKickoff(match, team, first = false) {
  // Put both teams on their formation spots, ball dead centre.
  for (const t of [TEAM_HOME, TEAM_AWAY]) {
    const spots = formationSpots(t, teamOf(match, t).formation);
    teamOf(match, t).players.forEach((p, i) => {
      p.x = spots[i].x;
      p.y = spots[i].y;
      p.vx = 0;
      p.vy = 0;
      p.stamina = Math.min(100, p.stamina + (first ? 0 : 6));
      p.sliding = 0;
      p.diveT = 0;
      p.hasBall = false;
    });
  }
  const b = match.ball;
  b.x = PITCH.x + PITCH.w / 2;
  b.y = PITCH.y + PITCH.h / 2;
  b.vx = 0; b.vy = 0; b.z = 0; b.vz = 0; b.curl = 0; b.spin = 0;
  b.trail = [];
  b.loose = false;
  b.owner = -1;
  b.lastTouch = -1;
  // The kickoff team's centre forward takes the ball.
  const taker = teamOf(match, team).players[5];
  taker.x = b.x - (team === TEAM_HOME ? 16 : -16);
  taker.y = b.y;
  taker.hasBall = true;
  b.owner = taker.id;
  match.kickoffTeam = team;
  match.controlledId = team === TEAM_HOME ? taker.id : match.controlledId;
  if (team === TEAM_HOME) {
    // The taker is the human's player: mark him controlled so the AI
    // never co-pilots him. (Before this, the flag stayed false and
    // aiWithBall passed/shot with the carrier on its own every 0.38s.)
    for (const p of teamOf(match, TEAM_HOME).players) p.controlled = false;
    taker.controlled = true;
  }
  match.phase = PHASE.KICKOFF;
  match.phaseT = 0;
}

export function advanceClock(match, dt) {
  if (match.phase !== PHASE.PLAY && match.phase !== PHASE.GOAL && match.phase !== PHASE.SETPIECE) return;
  const total = match.period === 1 ? MATCH_SECONDS : EXTRA_TIME_SECONDS;
  const span = match.period === 1 ? 90 : 30;
  const rate = match.fastClock ? span / 20 : span / total;
  match.clock += dt;
  match.minute = Math.min(span, Math.floor(match.clock * rate)) + (match.period === 1 ? 0 : 90);
  if (match.clock >= total) {
    if (match.period === 1) {
      if (match.home.goals === match.away.goals) {
        match.period = 2;
        match.clock = 0;
        match.extraTime = true;
        match.goldenGoal = true;
        pushEvent(match, "FULL TIME — level. Extra time, GOLDEN GOAL.", "info");
        resetKickoff(match, TEAM_HOME);
      } else {
        endMatch(match);
      }
    } else {
      // Extra time ended level: penalties.
      startPenalties(match);
    }
  }
}

export function endMatch(match) {
  match.phase = PHASE.FULLTIME;
  match.phaseT = 0;
  match.over = true;
  match.winner = match.home.goals > match.away.goals ? TEAM_HOME
    : match.away.goals > match.home.goals ? TEAM_AWAY : -1;
  pushEvent(match, `FULL TIME — ${match.home.def.short} ${match.home.goals}-${match.away.goals} ${match.away.def.short}`, "goal");
}

export function pushEvent(match, text, kind = "info") {
  match.events.unshift({ minute: match.minute, text, kind });
  if (match.events.length > 7) match.events.length = 7;
}

export function setBanner(match, title, sub, kind = "goal") {
  match.banner = { title, sub, t: 0, kind };
}

export function applyStamina(player, dt, sprinting) {
  if (sprinting && player.stamina > 0) {
    player.stamina = Math.max(0, player.stamina - TUNE.staminaDrain * dt);
  } else {
    player.stamina = Math.min(100, player.stamina + TUNE.staminaRegen * dt);
  }
}

// Stamina factor 0.55..1 scales pass and shot power.
export function staminaFactor(player) {
  return 0.55 + 0.45 * (player.stamina / 100);
}

export function recordShot(match, team, x, y, xg, scored, onTarget) {
  const t = teamOf(match, team);
  t.shots += 1;
  t.xg += xg;
  if (onTarget) t.shotsOnTarget += 1;
  t.shotSpots.push({ x, y, scored });
  if (t.shotSpots.length > 24) t.shotSpots.shift();
}

export function startPenalties(match) {
  match.penalties = {
    round: 1, // 1..5, then sudden death
    turn: TEAM_HOME, // who shoots next
    taken: { 0: [], 1: [] }, // booleans per round
    score: { 0: 0, 1: 0 },
    shooter: null,
    aimX: 0, aimY: 0,
    state: "aim", // aim -> runup -> result -> done
    stateT: 0,
    message: "PENALTY SHOOTOUT — mouse X sets height, mouse Y sets placement · hold to charge, release to shoot",
    winner: -1,
  };
  match.phase = PHASE.PENALTIES;
  match.phaseT = 0;
  pushEvent(match, "PENALTIES — 5 rounds each. Golden nerve wins.", "info");
}

export function penaltyOver(match) {
  const p = match.penalties;
  if (!p) return false;
  const h = p.taken[0].length;
  const a = p.taken[1].length;
  if (h >= 5 && a >= 5) return p.score[0] !== p.score[1];
  if (h >= 3 && a >= 3) {
    const hLeft = 5 - h;
    const aLeft = 5 - a;
    if (p.score[0] > p.score[1] + aLeft) return true;
    if (p.score[1] > p.score[0] + hLeft) return true;
  }
  return false;
}

export { PITCH, GOAL, PLAYER_R, BALL_R, TUNE };
