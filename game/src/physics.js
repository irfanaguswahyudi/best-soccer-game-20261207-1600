// THUNDER CURL — ball physics: rolling friction, curl (lateral Magnus
// acceleration), shot rise (z height + gravity), posts, goals and
// ball-out detection. Also the xG model used by stats and the shot map.
import { PITCH, GOAL, BALL_R, PX_PER_M, TUNE, TEAM_HOME, TEAM_AWAY } from "./config.js";
import { goalCenterX, goalCenterY } from "./state.js";

export function distToGoalM(x, y, team) {
  const gx = goalCenterX(team);
  const gy = goalCenterY();
  return Math.hypot(gx - x, gy - y) / PX_PER_M;
}

export function angleToGoalDeg(x, y, team) {
  const gx = goalCenterX(team);
  const gy = goalCenterY();
  // 0 when dead centre in front of goal, up to ~90 from the byline.
  const a = Math.abs(Math.atan2(y - gy, gx - x));
  return (a * 180) / Math.PI;
}

// Simple xG: distance decay × angle × shot-type multiplier, capped 0.97.
export function computeXg(x, y, team, shotType = "curl") {
  const d = distToGoalM(x, y, team);
  const ang = angleToGoalDeg(x, y, team);
  const angleFactor = Math.max(0.12, 1 - ang / 110);
  const mult = { curl: 1.15, driven: 0.95, chip: 0.85, volley: 0.8, header: 0.7, penalty: 0.76 }[shotType] || 1;
  return Math.min(0.97, 0.95 * Math.exp(-d / 17) * angleFactor * mult);
}

export function kickBall(ball, tx, ty, speed, opts = {}) {
  const dx = tx - ball.x;
  const dy = ty - ball.y;
  const len = Math.hypot(dx, dy) || 1;
  ball.vx = (dx / len) * speed;
  ball.vy = (dy / len) * speed;
  ball.curl = opts.curl || 0;
  ball.spin = opts.curl || 0;
  ball.vz = opts.rise || 0;
  ball.owner = -1;
  ball.loose = true;
  ball.trail = [];
}

// Charged curl shot: power 0..1 sets speed + rise; curlDir -1..1 bends the
// ball sideways (Magnus), strongest just after the kick.
export function chargedCurlShot(ball, tx, ty, power, curlDir) {
  const speed = 380 + power * 560;
  const rise = power * TUNE.shotRise;
  const curl = curlDir * power * TUNE.curlMax;
  kickBall(ball, tx, ty, speed, { curl, rise });
  return { speed, rise, curl };
}

// Chip shot: a delicate lob over the keeper — slower, much higher, no
// curl. Same release, different ball: rise beats the keeper's reach
// instead of bending around him.
export function chipShot(ball, tx, ty, power) {
  const speed = 300 + power * 320;
  const rise = 120 + power * 220;
  kickBall(ball, tx, ty, speed, { curl: 0, rise });
  return { speed, rise, curl: 0 };
}

// Driven shot: a quick low tap — no charge, no curl, flat and fast.
// tryShoot picks it when the release is a tap (power < 0.35).
export function drivenShot(ball, tx, ty, power) {
  const speed = 520 + power * 420;
  kickBall(ball, tx, ty, speed, { curl: 0, rise: 0 });
  return { speed, rise: 0, curl: 0 };
}

export function stepBall(ball, dt) {
  // Curl bends the ball sideways, perpendicular to travel, decaying.
  if (ball.curl !== 0) {
    const sp = Math.hypot(ball.vx, ball.vy);
    if (sp > 60) {
      const px = -ball.vy / sp;
      const py = ball.vx / sp;
      ball.vx += px * ball.curl * dt;
      ball.vy += py * ball.curl * dt;
      ball.curl *= Math.exp(-1.4 * dt);
    } else {
      ball.curl = 0;
    }
  }
  const fr = Math.exp(-TUNE.ballFriction * dt);
  ball.vx *= fr;
  ball.vy *= fr;
  // Stop dead below a crawl so a loose ball settles instead of creeping.
  if (Math.hypot(ball.vx, ball.vy) < 8) {
    ball.vx = 0;
    ball.vy = 0;
  }
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;
  // Vertical flight: rise, gravity, bounce once on landing.
  if (ball.z > 0 || ball.vz !== 0) {
    ball.vz -= TUNE.gravity * dt;
    ball.z += ball.vz * dt;
    if (ball.z <= 0) {
      ball.z = 0;
      ball.vz = Math.abs(ball.vz) > 120 ? -ball.vz * 0.35 : 0;
    }
  }
  // Trail for the curl arc (rendered as a fading ribbon).
  ball.trail.push({ x: ball.x, y: ball.y, z: ball.z });
  if (ball.trail.length > 26) ball.trail.shift();
  // Keep the ball inside the stands; goals handle their own depth.
  const top = PITCH.y - 6;
  const bottom = PITCH.y + PITCH.h + 6;
  if (ball.y < top) { ball.y = top; ball.vy = Math.abs(ball.vy) * 0.5; }
  if (ball.y > bottom) { ball.y = bottom; ball.vy = -Math.abs(ball.vy) * 0.5; }
}

// Returns "goal-home" | "goal-away" | null. Goal mouth is the middle
// 132 px of each end line; posts deflect, the net catches.
export function goalCheck(ball) {
  const cy = goalCenterY();
  const half = GOAL.mouth / 2;
  const inMouth = Math.abs(ball.y - cy) < half - 2;
  if (ball.x < PITCH.x - GOAL.depth) {
    if (inMouth && ball.z < 46) return "goal-away"; // left net is home's goal: away scores
    ball.x = PITCH.x - GOAL.depth;
    ball.vx = Math.abs(ball.vx) * 0.4;
  }
  if (ball.x > PITCH.x + PITCH.w + GOAL.depth) {
    if (inMouth && ball.z < 46) return "goal-home"; // right net is away's goal: home scores
    ball.x = PITCH.x + PITCH.w + GOAL.depth;
    ball.vx = -Math.abs(ball.vx) * 0.4;
  }
  // Post clang: ball near a post tip bounces back hard.
  for (const px of [PITCH.x, PITCH.x + PITCH.w]) {
    for (const py of [cy - half, cy + half]) {
      const d = Math.hypot(ball.x - px, ball.y - py);
      if (d < BALL_R + GOAL.post && d > 0.01) {
        const nx = (ball.x - px) / d;
        const ny = (ball.y - py) / d;
        const dot = ball.vx * nx + ball.vy * ny;
        if (dot < 0) {
          ball.vx -= 2 * dot * nx;
          ball.vy -= 2 * dot * ny;
          ball.vx *= 0.7;
          ball.vy *= 0.7;
        }
      }
    }
  }
  return null;
}

// Where did the ball leave play? Returns null while in play.
export function ballOutStatus(ball) {
  const cy = goalCenterY();
  const half = GOAL.mouth / 2;
  const inMouth = Math.abs(ball.y - cy) < half;
  if (ball.x < PITCH.x && !inMouth) return { type: "throw", side: "left", y: ball.y };
  if (ball.x > PITCH.x + PITCH.w && !inMouth) return { type: "throw", side: "right", y: ball.y };
  if (ball.y < PITCH.y) return { type: "throw", side: "top", y: ball.y };
  if (ball.y > PITCH.y + PITCH.h) return { type: "throw", side: "bottom", y: ball.y };
  return null;
}

export function clampToPitch(p, margin = 4) {
  p.x = Math.max(PITCH.x + margin, Math.min(PITCH.x + PITCH.w - margin, p.x));
  p.y = Math.max(PITCH.y + margin, Math.min(PITCH.y + PITCH.h - margin, p.y));
}

export function moveToward(p, tx, ty, speed, dt) {
  const dx = tx - p.x;
  const dy = ty - p.y;
  const d = Math.hypot(dx, dy);
  if (d < 1) return true;
  const step = Math.min(d, speed * dt);
  p.x += (dx / d) * step;
  p.y += (dy / d) * step;
  return d - step < 2;
}
