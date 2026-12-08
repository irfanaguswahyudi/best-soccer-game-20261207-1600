// THUNDER CURL — commentary: the ticker line under the pitch and the
// event log. Lines are picked from the moment, never generic filler.
import { TEAM_HOME } from "./config.js";
import { teamOf } from "./state.js";

const GOAL_LINES = [
  "TOP BIN! The keeper flew full stretch — the curl beat him!",
  "WHAT A STRIKE! That ball bent like it owed the net money!",
  "GOAL! The crowd is on its feet — the net is still shaking!",
  "Curl, dip, top corner. The keeper could only watch it fly in!",
  "THUNDER! That one will be replayed all week!",
];
const SAVE_LINES = [
  "What a save! The keeper flew across the goal!",
  "Denied! Fingertips to it — the crowd gasps!",
  "Huge stop! The goalkeeper keeps his side alive!",
];
const NEAR_LINES = [
  "Inches wide! The crowd thought that was in!",
  "Off the woodwork! The post is still ringing!",
  "So close — the keeper was beaten all ends up!",
];

export function commentaryFor(match, kind, detail = "") {
  const rng = match.rng;
  if (kind === "goal") return rng.pick(GOAL_LINES);
  if (kind === "save") return rng.pick(SAVE_LINES);
  if (kind === "near") return rng.pick(NEAR_LINES);
  if (kind === "kickoff") return `${teamOf(match, TEAM_HOME).def.name} get us underway under the floodlights.`;
  if (kind === "fulltime") {
    const h = match.home.goals;
    const a = match.away.goals;
    if (h === a) return "All square at the whistle — we go to extra time!";
    return `${teamOf(match, h > a ? TEAM_HOME : 1).def.name} take it ${h}-${a}. What a night!`;
  }
  if (kind === "penalty") return detail;
  return detail;
}

export function setCommentary(match, text) {
  match.commentary = text;
  match.commentaryT = 0;
}

export function tickCommentary(match, dt) {
  match.commentaryT += dt;
  if (match.commentaryT > 6 && match.phase === "play") {
    // Idle colour: possession and shot counts keep the ticker alive.
    const h = match.home;
    const a = match.away;
    const total = h.passes + a.passes;
    const poss = total > 0 ? Math.round((h.passes / total) * 100) : 50;
    match.commentary = `${h.def.short} ${h.goals}–${a.goals} ${a.def.short} · ${match.minute}' · possession ${poss}%–${100 - poss}% · shots ${h.shots}–${a.shots}`;
    match.commentaryT = 0;
  }
}
