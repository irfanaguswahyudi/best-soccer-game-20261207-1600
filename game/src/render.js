// THUNDER CURL — render: pitch, stands + crowd, players, ball, HUD
// (scoreboard, stamina, shot map, event log, stats, footer count strip),
// GOAL banner, menu, penalties and the full-time screen. Pure drawing:
// takes ctx + match + a small view bag, returns nothing.
import { VIEW_W, VIEW_H, PITCH, GOAL, PLAYER_R, BALL_R, TEAMS, SKILLS, FORMATION_NAMES, DIFFICULTY, TUNE, TEAM_HOME, TEAM_AWAY } from "./config.js";
import { PHASE, goalCenterX, goalCenterY, teamOf, allPlayers, controlledPlayer } from "./state.js";
import { createRng } from "./random.js";

const STAND_H = 78;
const FOOTER_Y = 686;

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function panel(ctx, x, y, w, h, alpha = 0.86) {
  ctx.fillStyle = `rgba(8, 14, 28, ${alpha})`;
  rr(ctx, x, y, w, h, 8);
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 176, 32, 0.45)";
  ctx.lineWidth = 1;
  ctx.stroke();
}

function text(ctx, s, x, y, size, color, weight = "bold", align = "left", font = "Arial") {
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  ctx.fillText(s, x, y);
}

// ---- Crowd ------------------------------------------------------------
// Home end (left third) waves amber, away end (right third) waves cyan,
// the middle is mixed — the stands read as two ends, not one noise field.
const HOME_FAN = ["#ffb020", "#facc15", "#f97316", "#fde68a"];
const AWAY_FAN = ["#22d3ee", "#38bdf8", "#67e8f9", "#a5f3fc"];
const CROWD_COLORS = ["#f87171", "#fbbf24", "#34d399", "#60a5fa", "#f472b6", "#e2e8f0", "#f97316", "#a78bfa"];
function crowdDots(seed) {
  const rng = createRng(seed * 7919 + 13);
  const dots = [];
  for (let zone = 0; zone < 2; zone++) {
    const y0 = zone === 0 ? 6 : VIEW_H - 34;
    const y1 = zone === 0 ? STAND_H - 8 : VIEW_H - 8;
    for (let x = 8; x < VIEW_W - 8; x += 9) {
      if (rng.next() < 0.12) continue; // empty seats
      const palette = x < VIEW_W / 3 ? HOME_FAN : x > (VIEW_W * 2) / 3 ? AWAY_FAN : CROWD_COLORS;
      dots.push({ x: x + rng.range(-2, 2), y: rng.range(y0, y1), c: palette[Math.floor(rng.next() * palette.length)], ph: rng.next() * 6.28 });
    }
  }
  return dots;
}

let crowdCache = { seed: -1, dots: [] };
export function drawCrowd(ctx, match, now) {
  if (crowdCache.seed !== match.seed) crowdCache = { seed: match.seed, dots: crowdDots(match.seed) };
  ctx.fillStyle = "#0b1220";
  ctx.fillRect(0, 0, VIEW_W, STAND_H);
  ctx.fillRect(0, PITCH.y + PITCH.h + 6, VIEW_W, VIEW_H - PITCH.y - PITCH.h - 6);
  const wave = match.crowdWave > 0 ? Math.sin(now * 9) * 5 * match.crowdWave : 0;
  for (const d of crowdCache.dots) {
    const bob = match.crowd > 0.4 ? Math.abs(Math.sin(now * 6 + d.ph)) * 3 * match.crowd : 0;
    const wob = d.y < 100 ? Math.sin(now * 9 + d.x * 0.02) * wave : 0;
    ctx.fillStyle = d.c;
    ctx.fillRect(d.x, d.y - bob + wob, 4, 4);
  }
  // Floodlight glow + stand banners: each end flies its own colours.
  const g = ctx.createLinearGradient(0, 0, 0, STAND_H);
  g.addColorStop(0, "rgba(255,255,220,0.10)");
  g.addColorStop(1, "rgba(255,255,220,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, VIEW_W, STAND_H);
  text(ctx, "★ THUNDER CURL ★", 14, 22, 15, "#ffd166", "bold", "left", "Arial Black");
  text(ctx, "FLOODLIGHT NIGHT · 6v6", 14, 44, 11, "#94a3b8");
  text(ctx, "CROWD 24,318", VIEW_W - 14, 22, 13, "#e2e8f0", "bold", "right");
  text(ctx, match.crowd > 0.7 ? "THE STANDS ARE ROARING!" : "THE STANDS ARE BUZZING", VIEW_W - 14, 44, 11, match.crowd > 0.7 ? "#ffb020" : "#94a3b8", "bold", "right");
  text(ctx, `◀ ${match.home.def.short} END`, 14, 66, 10, match.home.def.color, "bold", "left");
  text(ctx, `${match.away.def.short} END ▶`, VIEW_W - 14, 66, 10, match.away.def.color, "bold", "right");
}

// ---- Pitch ------------------------------------------------------------
export function drawPitch(ctx) {
  const { x, y, w, h } = PITCH;
  ctx.fillStyle = "#12351f";
  ctx.fillRect(x - 10, y - 10, w + 20, h + 20);
  // Mowing stripes.
  for (let i = 0; i < 12; i++) {
    ctx.fillStyle = i % 2 === 0 ? "#1d7a35" : "#1a6b2f";
    ctx.fillRect(x + (i * w) / 12, y, w / 12, h);
  }
  ctx.strokeStyle = "rgba(255,255,255,0.85)";
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, w, h);
  // Halfway line + centre circle + spot.
  ctx.beginPath();
  ctx.moveTo(x + w / 2, y);
  ctx.lineTo(x + w / 2, y + h);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x + w / 2, y + h / 2, 62, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(x + w / 2, y + h / 2, 4, 0, Math.PI * 2);
  ctx.fill();
  // Boxes, six-yard boxes, penalty spots, corner arcs.
  for (const side of [0, 1]) {
    const bx = side === 0 ? x : x + w;
    const dir = side === 0 ? 1 : -1;
    ctx.strokeRect(Math.min(bx, bx + dir * 150), y + h / 2 - 150, 150, 300);
    ctx.strokeRect(Math.min(bx, bx + dir * 62), y + h / 2 - 88, 62, 176);
    ctx.beginPath();
    ctx.arc(bx + dir * 104, y + h / 2, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(bx + dir * 104, y + h / 2, 52, side === 0 ? -0.9 : Math.PI - 0.9, side === 0 ? 0.9 : Math.PI + 0.9);
    ctx.stroke();
  }
  for (const [cx, cy, a0] of [[x, y, 0], [x + w, y, Math.PI / 2], [x, y + h, -Math.PI / 2], [x + w, y + h, Math.PI]]) {
    ctx.beginPath();
    ctx.arc(cx, cy, 14, a0, a0 + Math.PI / 2);
    ctx.stroke();
  }
  // Floodlight tint at each end: the goalmouths glow in the home
  // team's amber (right) and the away team's cyan (left).
  for (const [gx, color] of [[x, "34, 211, 238"], [x + w, "255, 176, 32"]]) {
    const glow = ctx.createRadialGradient(gx, y + h / 2, 10, gx, y + h / 2, 170);
    glow.addColorStop(0, `rgba(${color}, 0.16)`);
    glow.addColorStop(1, `rgba(${color}, 0)`);
    ctx.fillStyle = glow;
    ctx.fillRect(gx - 170, y + h / 2 - 170, 340, 340);
  }
  // Goals: white frame + net hatching, drawn outside the pitch.
  const cy = y + h / 2;
  for (const side of [0, 1]) {
    const gx = side === 0 ? x : x + w;
    const dir = side === 0 ? -1 : 1;
    ctx.strokeStyle = "#f8fafc";
    ctx.lineWidth = 4;
    ctx.strokeRect(Math.min(gx, gx + dir * GOAL.depth), cy - GOAL.mouth / 2, GOAL.depth, GOAL.mouth);
    ctx.strokeStyle = "rgba(255,255,255,0.35)";
    ctx.lineWidth = 1;
    for (let i = 1; i < 5; i++) {
      ctx.beginPath();
      ctx.moveTo(gx + dir * ((i * GOAL.depth) / 5), cy - GOAL.mouth / 2);
      ctx.lineTo(gx + dir * ((i * GOAL.depth) / 5), cy + GOAL.mouth / 2);
      ctx.stroke();
    }
    for (let i = 1; i < 6; i++) {
      ctx.beginPath();
      ctx.moveTo(gx, cy - GOAL.mouth / 2 + (i * GOAL.mouth) / 6);
      ctx.lineTo(gx + dir * GOAL.depth, cy - GOAL.mouth / 2 + (i * GOAL.mouth) / 6);
      ctx.stroke();
    }
  }
}

// ---- Players + ball ----------------------------------------------------
function drawPlayer(ctx, p, match, now) {
  if (p.sentOff) return; // sent off: off the pitch entirely
  const team = teamOf(match, p.team);
  const isControlled = p.id === match.controlledId;
  const sliding = p.sliding > 0;
  const diving = p.diveT > 0;
  ctx.save();
  ctx.translate(p.x, p.y);
  if (diving) ctx.rotate(p.diveX * 0.9);
  // Shadow.
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.beginPath();
  ctx.ellipse(2, 4, PLAYER_R, PLAYER_R * 0.45, 0, 0, Math.PI * 2);
  ctx.fill();
  // Body: a diving keeper stretches out sideways; a sliding player goes low.
  const bodyRx = diving ? PLAYER_R + 9 : sliding ? PLAYER_R + 5 : PLAYER_R;
  const bodyRy = diving ? PLAYER_R * 0.62 : sliding ? PLAYER_R * 0.7 : PLAYER_R;
  ctx.beginPath();
  ctx.ellipse(0, 0, bodyRx, bodyRy, 0, 0, Math.PI * 2);
  ctx.fillStyle = team.def.color;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = p.role === "GK" ? "#facc15" : team.def.trim;
  ctx.stroke();
  // Kit stripe across the shirt (trim colour) — the kits are not flat
  // discs: each side reads by colour AND by its stripe.
  ctx.strokeStyle = team.def.trim;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-bodyRx + 2, -1);
  ctx.lineTo(bodyRx - 2, -1);
  ctx.stroke();
  // Number — large enough to read at contact-sheet scale.
  text(ctx, String(p.number), 0, 0.5, 12, team.def.trim === "#ffffff" ? "#111827" : "#ffffff", "bold", "center");
  ctx.restore();
  // Diving keeper's glove at the end of the stretch, on the dive side.
  if (diving && p.role === "GK") {
    const ga = p.diveX * 0.9;
    const gx = p.x + Math.cos(ga) * (PLAYER_R + 11);
    const gy2 = p.y + Math.sin(ga) * (PLAYER_R + 11);
    ctx.fillStyle = "#facc15";
    ctx.beginPath();
    ctx.arc(gx, gy2, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  // Facing tick: a small boot wedge showing which way the player faces
  // (velocity when moving, else toward the ball), so runs and presses read.
  {
    const spd = Math.hypot(p.vx || 0, p.vy || 0);
    const ang = spd > 20
      ? Math.atan2(p.vy, p.vx)
      : Math.atan2(match.ball.y - p.y, match.ball.x - p.x);
    const fx = p.x + Math.cos(ang) * (PLAYER_R + 2);
    const fy = p.y + Math.sin(ang) * (PLAYER_R + 2);
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.beginPath();
    ctx.moveTo(fx + Math.cos(ang) * 6, fy + Math.sin(ang) * 6);
    ctx.lineTo(fx + Math.cos(ang + 2.5) * 5, fy + Math.sin(ang + 2.5) * 5);
    ctx.lineTo(fx + Math.cos(ang - 2.5) * 5, fy + Math.sin(ang - 2.5) * 5);
    ctx.closePath();
    ctx.fill();
  }
  // Stamina bar under the player.
  const bw = 28;
  const bx = p.x - bw / 2;
  const by = p.y + PLAYER_R + 5;
  ctx.fillStyle = "rgba(0,0,0,0.6)";
  ctx.fillRect(bx, by, bw, 4);
  ctx.fillStyle = p.stamina > 50 ? "#4ade80" : p.stamina > 25 ? "#facc15" : "#ef4444";
  ctx.fillRect(bx, by, bw * (p.stamina / 100), 4);
  // Controlled ring + arrow + YOU tag: the human's player is
  // unmistakable at contact-sheet scale. On the staged cover the
  // release tag already marks the shooter, so the YOU tag stays out
  // of its way there.
  if (isControlled && match.phase === PHASE.PLAY && !match.lastShot) {
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(p.x, p.y, PLAYER_R + 5, 0, Math.PI * 2);
    ctx.stroke();
    const bobY = p.y - PLAYER_R - 12 + Math.sin(now * 5) * 2;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.moveTo(p.x, bobY + 6);
    ctx.lineTo(p.x - 6, bobY - 2);
    ctx.lineTo(p.x + 6, bobY - 2);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#ffb020";
    rr(ctx, p.x - 17, bobY - 20, 34, 13, 4);
    ctx.fill();
    text(ctx, "YOU", p.x, bobY - 13, 9, "#111827", "bold", "center");
  }
  // Sprint puff.
  if (p.sprinting) {
    ctx.fillStyle = "rgba(255,255,255,0.25)";
    ctx.beginPath();
    ctx.arc(p.x - 8, p.y + 8, 3, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function drawBall(ctx, ball) {
  // Curl trail ribbon.
  if (ball.trail.length > 2) {
    for (let i = 1; i < ball.trail.length; i++) {
      const t = ball.trail[i];
      const a = (i / ball.trail.length) * 0.5;
      ctx.fillStyle = `rgba(255, 200, 60, ${a})`;
      ctx.beginPath();
      ctx.arc(t.x, t.y - t.z * 0.4, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Shadow on the ground, shrinking as the ball rises.
  const shScale = Math.max(0.4, 1 - ball.z / 260);
  ctx.fillStyle = "rgba(0,0,0,0.4)";
  ctx.beginPath();
  ctx.ellipse(ball.x, ball.y + 4, BALL_R * shScale, BALL_R * 0.45 * shScale, 0, 0, Math.PI * 2);
  ctx.fill();
  const by = ball.y - ball.z * 0.55;
  // Bright ball, heavy outline: it must read at speed and at small scale.
  ctx.strokeStyle = "rgba(255, 255, 255, 0.45)";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(ball.x, by, BALL_R + 1, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "#f8fafc";
  ctx.beginPath();
  ctx.arc(ball.x, by, BALL_R, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.fillStyle = "#0f172a";
  ctx.beginPath();
  ctx.arc(ball.x - 1.5, by - 1, 1.8, 0, Math.PI * 2);
  ctx.fill();
  if (ball.z > 15) {
    text(ctx, "▲ RISING", ball.x, by - 16, 10, "#ffd166", "bold", "center");
  }
}

// ---- HUD ---------------------------------------------------------------
// Team crest: a small shield in the team's shirt colour with its first
// letter — the two sides are identifiable by mark, not just by text.
function drawCrest(ctx, def, cx, cy, s = 11) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  ctx.moveTo(0, -s);
  ctx.lineTo(s * 0.85, -s * 0.55);
  ctx.lineTo(s * 0.7, s * 0.6);
  ctx.lineTo(0, s);
  ctx.lineTo(-s * 0.7, s * 0.6);
  ctx.lineTo(-s * 0.85, -s * 0.55);
  ctx.closePath();
  ctx.fillStyle = def.color;
  ctx.fill();
  ctx.strokeStyle = def.trim;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  text(ctx, def.short[0], 0, 0.5, s, def.trim === "#ffffff" ? "#111827" : "#ffffff", "bold", "center");
  ctx.restore();
}

export function drawScoreboard(ctx, match) {
  const h = match.home;
  const a = match.away;
  const cx = VIEW_W / 2;
  panel(ctx, cx - 250, 6, 500, 46, 0.92);
  drawCrest(ctx, h.def, cx - 262, 29);
  text(ctx, h.def.short, cx - 238, 29, 20, h.def.color, "bold", "left", "Arial Black");
  text(ctx, `${h.goals} - ${a.goals}`, cx, 29, 26, "#ffffff", "bold", "center", "Arial Black");
  text(ctx, a.def.short, cx + 238, 29, 20, a.def.color, "bold", "right", "Arial Black");
  drawCrest(ctx, a.def, cx + 262, 29);
  const min = match.period === 2 ? `${match.minute}' ET` : `${match.minute}'`;
  text(ctx, min, cx - 118, 29, 15, "#ffd166", "bold", "center");
  text(ctx, DIFFICULTY[match.difficulty].label.toUpperCase(), cx + 118, 29, 12, "#94a3b8", "bold", "center");
  // Headline mechanic, one big line under the scoreboard.
  text(ctx, "HOLD TO CHARGE — RELEASE TO CURL IT TOP BIN", cx, 66, 19, "#ffb020", "bold", "center", "Arial Black");
}

export function drawShotMap(ctx, match) {
  panel(ctx, PITCH.x + 8, PITCH.y + 8, 172, 118);
  text(ctx, "SHOT MAP · xG", PITCH.x + 20, PITCH.y + 22, 11, "#ffd166");
  const mx = PITCH.x + 22;
  const my = PITCH.y + 34;
  const mw = 144;
  const mh = 78;
  ctx.strokeStyle = "rgba(255,255,255,0.7)";
  ctx.lineWidth = 1;
  ctx.strokeRect(mx, my, mw, mh);
  ctx.beginPath();
  ctx.moveTo(mx + mw / 2, my);
  ctx.lineTo(mx + mw / 2, my + mh);
  ctx.stroke();
  // Goals at both ends of the mini pitch.
  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(mx - 3, my + mh / 2 - 12, 3, 24);
  ctx.fillRect(mx + mw, my + mh / 2 - 12, 3, 24);
  for (const t of [match.home, match.away]) {
    for (const s of t.shotSpots) {
      const sx = mx + ((s.x - PITCH.x) / PITCH.w) * mw;
      const sy = my + ((s.y - PITCH.y) / PITCH.h) * mh;
      ctx.fillStyle = s.scored ? "#facc15" : t.def.color;
      ctx.beginPath();
      ctx.arc(sx, sy, s.scored ? 6 : 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }
  text(ctx, `xG ${match.home.def.short} ${match.home.xg.toFixed(2)} — ${match.away.xg.toFixed(2)} ${match.away.def.short}`,
    PITCH.x + 94, PITCH.y + 120, 10, "#e2e8f0", "bold", "center");
}

export function drawStaminaPanel(ctx, match) {
  panel(ctx, PITCH.x + 8, PITCH.y + PITCH.h - 118, 172, 110);
  text(ctx, `STAMINA · ${match.home.def.short} ${match.home.formation}`, PITCH.x + 20, PITCH.y + PITCH.h - 104, 10, "#ffd166");
  match.home.players.forEach((p, i) => {
    const y = PITCH.y + PITCH.h - 88 + i * 14;
    text(ctx, `${p.role} ${p.number}`, PITCH.x + 20, y, 10, "#e2e8f0", "bold", "left");
    ctx.fillStyle = "rgba(255,255,255,0.2)";
    ctx.fillRect(PITCH.x + 62, y - 4, 96, 7);
    ctx.fillStyle = p.stamina > 50 ? "#4ade80" : p.stamina > 25 ? "#facc15" : "#ef4444";
    ctx.fillRect(PITCH.x + 62, y - 4, 96 * (p.stamina / 100), 7);
    text(ctx, `${Math.round(p.stamina)}`, PITCH.x + 162, y, 10, "#e2e8f0", "bold", "right");
  });
}

export function drawEventLog(ctx, match) {
  panel(ctx, PITCH.x + PITCH.w - 208, PITCH.y + 8, 200, 132);
  text(ctx, "EVENT LOG", PITCH.x + PITCH.w - 196, PITCH.y + 22, 11, "#ffd166");
  ctx.font = "bold 10px Arial";
  match.events.slice(0, 6).forEach((e, i) => {
    const y = PITCH.y + 42 + i * 16;
    const color = e.kind === "goal" ? "#facc15" : e.kind === "pass" ? "#7dd3fc" : "#e2e8f0";
    let line = `${e.minute}' ${e.text}`;
    while (line.length > 4 && ctx.measureText(line).width > 186) line = line.slice(0, -1);
    if (line.length < `${e.minute}' ${e.text}`.length) line = line.slice(0, -1) + "…";
    text(ctx, line, PITCH.x + PITCH.w - 196, y, 10, color, "bold", "left");
  });
}

export function drawStatsPanel(ctx, match) {
  const h = match.home;
  const a = match.away;
  panel(ctx, PITCH.x + PITCH.w - 208, PITCH.y + PITCH.h - 118, 200, 110);
  text(ctx, "MATCH STATS", PITCH.x + PITCH.w - 196, PITCH.y + PITCH.h - 104, 10, "#ffd166");
  const totalPass = h.passes + a.passes;
  const poss = totalPass > 0 ? Math.round((h.passes / totalPass) * 100) : 50;
  const rows = [
    [`SHOTS`, `${h.shots} — ${a.shots}`],
    [`ON TARGET`, `${h.shotsOnTarget} — ${a.shotsOnTarget}`],
    [`xG`, `${h.xg.toFixed(2)} — ${a.xg.toFixed(2)}`],
    [`POSSESSION`, `${poss}% — ${100 - poss}%`],
    [`TACKLES`, `${h.tackles} — ${a.tackles}`],
    [`SAVES`, `${h.saves} — ${a.saves}`],
    [`FOULS · CARDS`, `${h.fouls}—${a.fouls} · Y${h.yellows} R${h.reds}—Y${a.yellows} R${a.reds}`],
  ];
  rows.forEach(([label, val], i) => {
    const y = PITCH.y + PITCH.h - 92 + i * 12;
    text(ctx, label, PITCH.x + PITCH.w - 196, y, 10, "#94a3b8", "bold", "left");
    text(ctx, val, PITCH.x + PITCH.w - 20, y, 10, "#e2e8f0", "bold", "right");
  });
}

export function drawTicker(ctx, match) {
  ctx.fillStyle = "#0b1220";
  ctx.fillRect(0, PITCH.y + PITCH.h + 6, VIEW_W, 34);
  ctx.fillStyle = "#ffb020";
  ctx.fillRect(0, PITCH.y + PITCH.h + 6, VIEW_W, 2);
  text(ctx, "▸ " + (match.commentary || "Welcome to Thunder Curl — hold the mouse to charge your curl shot."),
    16, PITCH.y + PITCH.h + 24, 14, "#f1f5f9", "bold", "left");
  const you = controlledPlayer(match);
  text(ctx, `YOU #${you ? you.number : 6} · TAB SWITCH · ${match.home.formation} vs ${match.away.formation}`, VIEW_W - 16, PITCH.y + PITCH.h + 24, 12, "#94a3b8", "bold", "right");
}

export function drawFooter(ctx, match) {
  ctx.fillStyle = "#05080f";
  ctx.fillRect(0, FOOTER_Y, VIEW_W, VIEW_H - FOOTER_Y);
  ctx.fillStyle = "#ffb020";
  ctx.fillRect(0, FOOTER_Y, VIEW_W, 2);
  const items = [
    ["6v6", "FLOODLIGHT SOCCER"],
    ["24", "TEAMS"],
    ["8", "FORMATIONS"],
    ["12", "SKILLS"],
    ["3", "DIFFICULTIES"],
    ["90'", "IN 2.5 MIN"],
  ];
  const step = VIEW_W / items.length;
  items.forEach(([num, label], i) => {
    const cx = step * i + step / 2;
    text(ctx, num, cx, FOOTER_Y + 11, 17, "#ffb020", "bold", "center", "Arial Black");
    text(ctx, label, cx, FOOTER_Y + 26, 10, "#e2e8f0", "bold", "center");
  });
}

export function drawChargeBar(ctx, match, view) {
  // After a release (cover shot): keep the release setting visible next
  // to the shooter, so the charge decision itself is on screen, not just
  // the headline. Live play never sets lastShot, so this is staged only.
  if (match.lastShot && match.phase === PHASE.PLAY) {
    const s = match.lastShot;
    ctx.fillStyle = "rgba(0,0,0,0.65)";
    rr(ctx, s.x - 88, s.y - 62, 176, 20, 8);
    ctx.fill();
    text(ctx, `RELEASED · POWER ${Math.round(s.power * 100)}% · CURL ${s.curl > 0 ? "↷" : "↶"}`, s.x, s.y - 48, 11, "#ffd166", "bold", "center");
  }
  if (!view.charging || match.ball.owner !== match.controlledId) return;
  const p = controlledPlayer(match);
  const cx = p.x;
  const cy = p.y - 46;
  ctx.fillStyle = "rgba(0,0,0,0.65)";
  rr(ctx, cx - 52, cy - 10, 104, 16, 6);
  ctx.fill();
  const grad = ctx.createLinearGradient(cx - 50, 0, cx + 50, 0);
  grad.addColorStop(0, "#4ade80");
  grad.addColorStop(0.6, "#facc15");
  grad.addColorStop(1, "#ef4444");
  ctx.fillStyle = grad;
  ctx.fillRect(cx - 50, cy - 8, 100 * view.charge, 12);
  text(ctx, `POWER ${Math.round(view.charge * 100)}%${view.charge > 0.85 ? " · TOP BIN!" : ""}`, cx, cy - 20, 11, "#ffffff", "bold", "center");
  // Curl indicator: an arrow bending toward the aim.
  const dir = view.aimX >= p.x ? 1 : -1;
  ctx.strokeStyle = "#ffd166";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(p.x + dir * 20, p.y - 18);
  ctx.quadraticCurveTo(p.x + dir * 44, p.y - 34, p.x + dir * 30, p.y - 52);
  ctx.stroke();
  // Aim reticle at the mouse.
  ctx.strokeStyle = "rgba(255,255,255,0.9)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(view.aimX, view.aimY, 12, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(view.aimX - 18, view.aimY);
  ctx.lineTo(view.aimX + 18, view.aimY);
  ctx.moveTo(view.aimX, view.aimY - 18);
  ctx.lineTo(view.aimX, view.aimY + 18);
  ctx.stroke();
}

export function drawBanner(ctx, match) {
  const b = match.banner;
  if (!b) return;
  // The big score event stays big, but it clears fast (~1.8 s) so the
  // action is never hidden behind it for long.
  const alpha = Math.min(1, b.t * 4) * (b.t > 1.2 ? Math.max(0, 1 - (b.t - 1.2) / 0.6) : 1);
  if (alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  const cx = VIEW_W / 2;
  const cy = 300;
  ctx.fillStyle = "rgba(5, 8, 15, 0.88)";
  rr(ctx, cx - 430, cy - 62, 860, 124, 14);
  ctx.fill();
  ctx.strokeStyle = "#ffb020";
  ctx.lineWidth = 3;
  ctx.stroke();
  text(ctx, b.title, cx, cy - 26, 40, "#facc15", "bold", "center", "Arial Black");
  text(ctx, b.sub, cx, cy + 26, 20, "#ffffff", "bold", "center");
  ctx.restore();
}

// ---- Screens ------------------------------------------------------------
export function drawMenu(ctx, match, view) {
  drawCrowd(ctx, match, view.now);
  drawPitch(ctx);
  ctx.fillStyle = "rgba(5, 8, 15, 0.72)";
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  text(ctx, "THUNDER CURL", VIEW_W / 2, 150, 64, "#ffb020", "bold", "center", "Arial Black");
  text(ctx, "6v6 FLOODLIGHT SOCCER · CHARGED CURL SHOTS · 90' IN 2.5 MIN", VIEW_W / 2, 205, 20, "#e2e8f0", "bold", "center");
  text(ctx, "HOLD TO CHARGE — RELEASE TO CURL IT TOP BIN", VIEW_W / 2, 245, 22, "#facc15", "bold", "center", "Arial Black");
  const diffs = ["amateur", "semipro", "worldclass"];
  diffs.forEach((d, i) => {
    const x = VIEW_W / 2 - 330 + i * 220;
    const sel = match.difficulty === d;
    ctx.fillStyle = sel ? "#ffb020" : "rgba(255,255,255,0.1)";
    rr(ctx, x, 290, 200, 56, 10);
    ctx.fill();
    text(ctx, DIFFICULTY[d].label.toUpperCase(), x + 100, 312, 18, sel ? "#111827" : "#e2e8f0", "bold", "center");
    text(ctx, `press ${i + 1}`, x + 100, 334, 11, sel ? "#111827" : "#94a3b8", "bold", "center");
  });
  text(ctx, `${match.home.def.name} (${match.home.formation})  vs  ${match.away.def.name} (${match.away.formation})`, VIEW_W / 2, 385, 16, "#e2e8f0", "bold", "center");
  text(ctx, "WASD move · MOUSE aim · HOLD LMB charge shot · SPACE pass · X through-ball", VIEW_W / 2, 425, 14, "#cbd5e1", "bold", "center");
  text(ctx, "TAP LMB driven shot · C chip over the keeper · SHIFT sprint (stamina) · S tackle · TAB switch player · M mute · H help", VIEW_W / 2, 450, 14, "#cbd5e1", "bold", "center");
  text(ctx, "12 SKILLS: " + SKILLS.join(" · "), VIEW_W / 2, 480, 12, "#94a3b8", "bold", "center");
  text(ctx, "CLICK TO KICK OFF", VIEW_W / 2, 545, 26, Math.sin(view.now * 4) > 0 ? "#ffffff" : "#ffb020", "bold", "center", "Arial Black");
  drawFooter(ctx, match);
}

export function drawHelp(ctx, match) {
  ctx.fillStyle = "rgba(5, 8, 15, 0.9)";
  rr(ctx, VIEW_W / 2 - 330, 130, 660, 430, 14);
  ctx.fill();
  ctx.strokeStyle = "#ffb020";
  ctx.lineWidth = 2;
  ctx.stroke();
  text(ctx, "HOW TO PLAY — THUNDER CURL", VIEW_W / 2, 165, 22, "#ffb020", "bold", "center", "Arial Black");
  const lines = [
    "WASD / ARROWS — move your player (white ring)",
    "MOUSE — aim your shot · HOLD LEFT BUTTON to charge",
    "RELEASE — curl shot: power + bend to the top corner",
    "TAP LEFT BUTTON — flat driven shot · C — chip over the keeper",
    "SPACE — pass · X — through-ball into space",
    "SHIFT — sprint (drains stamina; tired legs shoot weak)",
    "S — tackle / slide · TAB or Q — switch to nearest player",
    "SLIDE or tackle from behind can be a FOUL — free kick + card",
    "OFFSIDE is live: a receiver beyond the last defender is flagged",
    "PENALTIES: mouse X = height (top bin ↔ low), mouse Y = placement",
    "1 / 2 / 3 — difficulty · M — mute · H — close this help",
    "",
    "12 SKILLS: " + SKILLS.join(", "),
    "8 FORMATIONS: " + FORMATION_NAMES.join(", "),
    "24 TEAMS in the league — pick your side from the menu.",
  ];
  lines.forEach((l, i) => text(ctx, l, VIEW_W / 2, 196 + i * 24, 14, "#e2e8f0", "bold", "center"));
}

export function drawPenalties(ctx, match, view) {
  drawCrowd(ctx, match, view.now);
  drawPitch(ctx);
  const p = match.penalties;
  const gy = goalCenterY();
  const gx = PITCH.x + PITCH.w;
  // Penalty spot + shooter + keeper.
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(gx - 130, gy, 4, 0, Math.PI * 2);
  ctx.fill();
  const shooter = teamOf(match, p.turn).players[5];
  const gk = teamOf(match, p.turn === TEAM_HOME ? TEAM_AWAY : TEAM_HOME).players[0];
  drawPlayer(ctx, { ...shooter, x: gx - 130, y: gy }, match, view.now);
  // On the result the keeper is drawn where he actually dove to (the
  // staged save poses him stretched at the top corner); while aiming he
  // holds the line.
  drawPlayer(ctx, { ...gk, x: p.state === "result" ? gk.x : gx - 30, y: p.state === "result" ? gk.y : gy }, match, view.now);
  // The ball: on the spot while aiming, at the glove on a staged save.
  if (p.state === "aim") {
    drawBall(ctx, { ...match.ball, x: gx - 130, y: gy, z: 0, trail: [] });
  } else {
    drawBall(ctx, match.ball);
  }
  // The ball: on the spot while aiming, at the glove on a staged save.
  // On the result the aim reticle is hidden — the shot is over; the
  // banner and the header already name the corner picked.
  const aimY = Math.max(gy - 60, Math.min(gy + 60, p.aimY ?? view.aimY));
  const aimXv = p.aimX ?? view.aimX;
  const hFrac = Math.max(0, Math.min(1, (aimXv - (gx - 200)) / 200));
  const heightLabel = hFrac > 0.66 ? "TOP BIN" : hFrac > 0.33 ? "MID" : "LOW";
  if (p.state === "aim") {
    ctx.strokeStyle = "#facc15";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(gx - 6, aimY, 14, 0, Math.PI * 2);
    ctx.stroke();
    text(ctx, "AIM", gx - 60, aimY, 12, "#facc15", "bold", "center");
    text(ctx, heightLabel, gx - 60, aimY + 20, 11, "#ffd166", "bold", "center");
  }
  // Height gauge: a vertical bar clear of the net, marker at the height.
  // Labels are right-anchored at the frame edge so none of them clips.
  ctx.fillStyle = "rgba(255,255,255,0.18)";
  ctx.fillRect(gx + 36, gy - 60, 8, 120);
  ctx.fillStyle = hFrac > 0.66 ? "#ef4444" : hFrac > 0.33 ? "#facc15" : "#4ade80";
  ctx.fillRect(gx + 36, gy + 60 - 120 * hFrac - 6, 8, 12);
  text(ctx, "HEIGHT", VIEW_W - 6, gy - 74, 10, "#e2e8f0", "bold", "right");
  text(ctx, "TOP", VIEW_W - 6, gy - 60, 9, "#94a3b8", "bold", "right");
  text(ctx, "LOW", VIEW_W - 6, gy + 72, 9, "#94a3b8", "bold", "right");
  // Score dots. On the result the header names the outcome (saved /
  // scored / missed) instead of "to shoot".
  panel(ctx, VIEW_W / 2 - 260, 90, 520, 74);
  const res = p.lastResult;
  const defTeam = p.turn === TEAM_HOME ? TEAM_AWAY : TEAM_HOME;
  const headline = p.state === "result" && res
    ? res.saved
      ? `PENALTY SAVED — ${teamOf(match, defTeam).def.short} KEEPER READS ${res.heightLabel}`
      : res.scored
        ? `PENALTY SCORED — ${teamOf(match, p.turn).def.short} ${res.heightLabel} ${res.sideLabel}`
        : "PENALTY MISSED — OFF TARGET"
    : p.spotKick
      ? `PENALTY! — ${teamOf(match, p.turn).def.short} TO SHOOT · FOUL IN THE BOX`
      : `PENALTIES — ROUND ${Math.min(p.round, 5)} · ${teamOf(match, p.turn).def.short} TO SHOOT`;
  text(ctx, headline, VIEW_W / 2, 112, 16, "#ffb020", "bold", "center");
  text(ctx, p.spotKick
    ? `${match.home.def.short} ${match.home.goals} - ${match.away.goals} ${match.away.def.short}`
    : `${match.home.def.short} ${p.taken[0].map((s) => (s ? "●" : "○")).join(" ")}   ${p.score[0]} - ${p.score[1]}   ${p.taken[1].map((s) => (s ? "●" : "○")).join(" ")} ${match.away.def.short}`,
    VIEW_W / 2, 142, 18, "#ffffff", "bold", "center");
  // A spot kick names the foul that caused it, from the event log.
  if (p.spotKick && match.events.length) {
    text(ctx, `${match.events[0].minute}' ${match.events[0].text}`, VIEW_W / 2, 596, 13, "#facc15", "bold", "center");
  }
  // The lower message follows the penalty phase: aiming instructions
  // before release, the outcome after contact — never instructions
  // surviving past the save they describe.
  let statusLine = p.message;
  if (p.state === "result" && p.lastResult) {
    const att = teamOf(match, p.turn).def.short;
    const def = teamOf(match, p.turn === TEAM_HOME ? TEAM_AWAY : TEAM_HOME).def.short;
    statusLine = p.lastResult.scored
      ? `PENALTY SCORED — ${att} +1`
      : p.lastResult.saved
        ? p.spotKick ? `SAVED — ${att} CORNER` : `SAVED — NEXT SHOOTER`
        : p.spotKick ? `MISSED — GOAL KICK TO ${def}` : `MISSED — NEXT SHOOTER`;
  }
  text(ctx, statusLine, VIEW_W / 2, 620, 15, "#e2e8f0", "bold", "center");
  if (view.charging) {
    ctx.fillStyle = "rgba(0,0,0,0.65)";
    rr(ctx, VIEW_W / 2 - 110, 560, 220, 20, 8);
    ctx.fill();
    ctx.fillStyle = view.charge > 0.85 ? "#ef4444" : "#facc15";
    ctx.fillRect(VIEW_W / 2 - 108, 562, 216 * view.charge, 16);
  }
  // A saved penalty raises the SAVED banner over the shootout frame.
  drawBanner(ctx, match);
  drawFooter(ctx, match);
}

export function drawFullTime(ctx, match) {
  drawCrowd(ctx, match, 0);
  drawPitch(ctx);
  ctx.fillStyle = "rgba(5, 8, 15, 0.62)";
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  const cx = VIEW_W / 2;
  panel(ctx, cx - 420, 96, 840, 520, 0.96);
  const h = match.home;
  const a = match.away;
  const winner = match.winner >= 0 ? teamOf(match, match.winner).def.name : "Nobody — a draw";
  text(ctx, "FULL TIME", cx, 140, 44, "#ffb020", "bold", "center", "Arial Black");
  text(ctx, `${h.def.name}  ${h.goals} - ${a.goals}  ${a.def.name}`, cx, 190, 30, "#ffffff", "bold", "center", "Arial Black");
  text(ctx, match.penalties ? `Decided on penalties ${match.penalties.score[0]}-${match.penalties.score[1]}` : `${winner} win${match.winner >= 0 ? "s" : ""} the night`,
    cx, 224, 16, "#facc15", "bold", "center");
  // Squad stamina columns flank the stat table: real end-of-match legs.
  // Left column reads label | bar | number; right column mirrors it.
  for (const [team, x0, align] of [[h, cx - 400, "left"], [a, cx + 400, "right"]]) {
    text(ctx, `${team.def.short} SQUAD · STAMINA`, x0, 268, 11, "#ffd166", "bold", align);
    team.players.forEach((p, i) => {
      const y = 292 + i * 26;
      const barX = align === "left" ? x0 + 46 : x0 - 118;
      const numX = align === "left" ? x0 + 124 : x0 - 124;
      const numAlign = align === "left" ? "left" : "right";
      text(ctx, `${p.role} ${p.number}`, x0, y, 12, "#e2e8f0", "bold", align);
      ctx.fillStyle = "rgba(255,255,255,0.2)";
      ctx.fillRect(barX, y - 4, 72, 8);
      ctx.fillStyle = p.stamina > 50 ? "#4ade80" : p.stamina > 25 ? "#facc15" : "#ef4444";
      ctx.fillRect(barX, y - 4, 72 * (p.stamina / 100), 8);
      text(ctx, `${Math.round(p.stamina)}`, numX, y, 11, "#e2e8f0", "bold", numAlign);
    });
  }
  const totalPass = h.passes + a.passes;
  const poss = totalPass > 0 ? Math.round((h.passes / totalPass) * 100) : 50;
  const rows = [
    ["SHOTS", `${h.shots}`, `${a.shots}`],
    ["SHOTS ON TARGET", `${h.shotsOnTarget}`, `${a.shotsOnTarget}`],
    ["xG", h.xg.toFixed(2), a.xg.toFixed(2)],
    ["POSSESSION", `${poss}%`, `${100 - poss}%`],
    ["PASSES", `${h.passes}`, `${a.passes}`],
    ["TACKLES", `${h.tackles}`, `${a.tackles}`],
    ["SAVES", `${h.saves}`, `${a.saves}`],
    ["OFFSIDES", `${h.offsides}`, `${a.offsides}`],
    ["FOULS", `${h.fouls}`, `${a.fouls}`],
    ["CARDS", `Y${h.yellows} R${h.reds}`, `Y${a.yellows} R${a.reds}`],
  ];
  text(ctx, h.def.short, cx - 150, 268, 18, h.def.color, "bold", "center", "Arial Black");
  text(ctx, a.def.short, cx + 150, 268, 18, a.def.color, "bold", "center", "Arial Black");
  rows.forEach(([label, hv, av], i) => {
    const y = 292 + i * 24;
    text(ctx, label, cx, y, 13, "#94a3b8", "bold", "center");
    text(ctx, hv, cx - 150, y, 15, "#ffffff", "bold", "center");
    text(ctx, av, cx + 150, y, 15, "#ffffff", "bold", "center");
  });
  // Shot map strip.
  text(ctx, "SHOT MAP — ● goal  ○ shot", cx, 534, 13, "#ffd166", "bold", "center");
  const mx = cx - 180;
  const my = 546;
  ctx.strokeStyle = "rgba(255,255,255,0.7)";
  ctx.strokeRect(mx, my, 360, 60);
  for (const t of [h, a]) {
    for (const s of t.shotSpots) {
      const sx = mx + ((s.x - PITCH.x) / PITCH.w) * 360;
      const sy = my + ((s.y - PITCH.y) / PITCH.h) * 60;
      ctx.fillStyle = s.scored ? "#facc15" : t.def.color;
      ctx.beginPath();
      ctx.arc(sx, sy, s.scored ? 6 : 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  text(ctx, "PRESS R TO PLAY AGAIN", cx, 640, 16, "#ffffff", "bold", "center");
  drawFooter(ctx, match);
}

// ---- Top-level ----------------------------------------------------------
export function drawMatch(ctx, match, view) {
  ctx.clearRect(0, 0, VIEW_W, VIEW_H);
  ctx.fillStyle = "#0b1220";
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  if (match.phase === PHASE.MENU) {
    drawMenu(ctx, match, view);
    return;
  }
  if (match.phase === PHASE.PENALTIES) {
    drawPenalties(ctx, match, view);
    return;
  }
  if (match.phase === PHASE.FULLTIME) {
    drawFullTime(ctx, match);
    return;
  }
  drawCrowd(ctx, match, view.now);
  drawPitch(ctx);
  for (const p of allPlayers(match)) drawPlayer(ctx, p, match, view.now);
  drawBall(ctx, match.ball);
  // Offside line: dashed red, while the flag is up after a call.
  if (match.offsideLine) {
    ctx.strokeStyle = "rgba(239, 68, 68, 0.9)";
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(match.offsideLine.x, PITCH.y);
    ctx.lineTo(match.offsideLine.x, PITCH.y + PITCH.h);
    ctx.stroke();
    ctx.setLineDash([]);
    // Label at the BOTTOM of the line: the top of the pitch carries the
    // scoreboard headline and the two would collide.
    text(ctx, "OFFSIDE LINE", match.offsideLine.x, PITCH.y + PITCH.h - 8, 11, "#ef4444", "bold", "center");
  }
  // Goal cheer: confetti + rising dots from both stands while the crowd roars.
  if (match.crowd > 0.6) {
    for (let i = 0; i < 42; i++) {
      const px = (i * 97 + 53) % VIEW_W;
      const top = ((view.now * 60 + i * 37) % 90);
      const py = (i % 2 === 0 ? STAND_H - top : VIEW_H - 40 + top * 0.4);
      ctx.fillStyle = ["#facc15", "#ffb020", "#f8fafc", "#22d3ee"][i % 4];
      ctx.fillRect(px, py, 4, 4);
    }
  }
  // The net bulges where the ball struck it: strands pulled toward
  // the impact point, so a goal reads as physical, not diagrammatic.
  if (match.netBulge) {
    const nb = match.netBulge;
    const alpha = Math.max(0, Math.min(1, nb.t / 1.2));
    const side = nb.side || 1;
    const gx = side === 1 ? PITCH.x + PITCH.w : PITCH.x;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = "rgba(255,255,255,0.55)";
    ctx.lineWidth = 1.5;
    for (const dy of [-34, -17, 0, 17, 34]) {
      ctx.beginPath();
      ctx.moveTo(gx + side * 26, nb.y + dy);
      ctx.quadraticCurveTo(gx + side * 8, nb.y + dy * 0.4, nb.x, nb.y);
      ctx.stroke();
    }
    ctx.strokeStyle = "rgba(255,255,255,0.35)";
    const a0 = side === 1 ? -1.1 : Math.PI - 1.1;
    for (const r of [10, 20]) {
      ctx.beginPath();
      ctx.arc(nb.x, nb.y, r, a0, a0 + 2.2);
      ctx.stroke();
    }
    ctx.restore();
  }
  drawScoreboard(ctx, match);
  drawShotMap(ctx, match);
  drawStaminaPanel(ctx, match);
  drawEventLog(ctx, match);
  drawStatsPanel(ctx, match);
  drawTicker(ctx, match);
  drawFooter(ctx, match);
  drawChargeBar(ctx, match, view);
  drawBanner(ctx, match);
  if (match.helpOpen) drawHelp(ctx, match);
  if (match.paused) {
    ctx.fillStyle = "rgba(5,8,15,0.6)";
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    text(ctx, "PAUSED — press P to resume", VIEW_W / 2, VIEW_H / 2, 30, "#ffffff", "bold", "center", "Arial Black");
  }
}
