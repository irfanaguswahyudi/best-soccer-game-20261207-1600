// THUNDER CURL — config: pitch geometry, league database, formations,
// skills and difficulty tuning. One job: constants the rest of the game
// reads, never mutates.
export const VIEW_W = 1280;
export const VIEW_H = 720;

// Pitch rect (stands sit above and below it).
export const PITCH = { x: 64, y: 84, w: 1152, h: 552 };
export const GOAL = { mouth: 132, depth: 30, post: 6 };
export const PLAYER_R = 13;
export const BALL_R = 6;
// Pixels per metre: the pitch is 105 m long, so distances in metres read
// like real soccer (a 24 m curl is a real long-range strike).
export const PX_PER_M = PITCH.w / 105;

// Match clock: 90 game-minutes in 150 real seconds.
export const MATCH_SECONDS = 150;
export const EXTRA_TIME_SECONDS = 30;

export const TEAM_HOME = 0;
export const TEAM_AWAY = 1;

// 24-team league database: name, shirt colour, trim, rating (70-92).
export const TEAMS = [
  { name: "Thunder FC", short: "THU", color: "#ffb020", trim: "#1a1a22", rating: 88 },
  { name: "Storm City", short: "STO", color: "#22d3ee", trim: "#0b2233", rating: 86 },
  { name: "Royal Oaks", short: "RYL", color: "#e8e8f0", trim: "#7a1020", rating: 84 },
  { name: "Iron Harbor", short: "IRN", color: "#94a3b8", trim: "#111827", rating: 83 },
  { name: "Golden Coast", short: "GLD", color: "#facc15", trim: "#14532d", rating: 85 },
  { name: "Red Falcons", short: "FAL", color: "#ef4444", trim: "#ffffff", rating: 82 },
  { name: "Blue Comets", short: "COM", color: "#3b82f6", trim: "#ffffff", rating: 81 },
  { name: "Green Vipers", short: "VIP", color: "#22c55e", trim: "#052e16", rating: 80 },
  { name: "Purple Reign", short: "PUR", color: "#a855f7", trim: "#ffffff", rating: 79 },
  { name: "Orange Blaze", short: "BLZ", color: "#f97316", trim: "#1c1917", rating: 78 },
  { name: "Silver Wolves", short: "WLF", color: "#cbd5e1", trim: "#334155", rating: 84 },
  { name: "Black Panthers", short: "PAN", color: "#18181b", trim: "#fbbf24", rating: 87 },
  { name: "White Sharks", short: "SHK", color: "#f8fafc", trim: "#0ea5e9", rating: 77 },
  { name: "Crimson Tide", short: "TID", color: "#dc2626", trim: "#111827", rating: 83 },
  { name: "Emerald Rovers", short: "ROV", color: "#10b981", trim: "#ffffff", rating: 76 },
  { name: "Sky Eagles", short: "EAG", color: "#38bdf8", trim: "#0c4a6e", rating: 81 },
  { name: "Desert Foxes", short: "FOX", color: "#d97706", trim: "#451a03", rating: 75 },
  { name: "Northern Lights", short: "NOR", color: "#2dd4bf", trim: "#134e4a", rating: 82 },
  { name: "Southern Stars", short: "STR", color: "#f472b6", trim: "#3b0764", rating: 74 },
  { name: "Metro United", short: "MET", color: "#6366f1", trim: "#ffffff", rating: 85 },
  { name: "Coastal Kings", short: "KNG", color: "#eab308", trim: "#1e3a8a", rating: 80 },
  { name: "Valley Hammers", short: "HAM", color: "#a16207", trim: "#fef3c7", rating: 73 },
  { name: "Riverside Athletic", short: "RIV", color: "#0d9488", trim: "#ffffff", rating: 78 },
  { name: "Highlanders", short: "HIG", color: "#7c3aed", trim: "#fde68a", rating: 79 },
];

// 8 formations: each lists the 5 outfield spots as fractions of the pitch
// (x runs 0..1 from the team's own goal to the opponent's, y 0..1 top to
// bottom). Goalkeeper is always added at x 0.04.
// 8 real 6v6 formations: each lists 5 outfield spots as [x, y, role] and
// its name states the true shape (defenders-midfielders-forwards add to 5,
// plus the goalkeeper). A 6v6 side has no 4-4-2: five outfield players
// cannot play four defenders and four midfielders.
export const FORMATIONS = {
  "2-2-1": [[0.30, 0.22, "DF"], [0.30, 0.78, "DF"], [0.52, 0.18, "MF"], [0.52, 0.82, "MF"], [0.72, 0.5, "FW"]],
  "1-3-1": [[0.28, 0.5, "DF"], [0.52, 0.15, "MF"], [0.52, 0.85, "MF"], [0.55, 0.5, "MF"], [0.76, 0.5, "FW"]],
  "2-1-2": [[0.30, 0.22, "DF"], [0.30, 0.78, "DF"], [0.55, 0.5, "MF"], [0.74, 0.16, "FW"], [0.74, 0.84, "FW"]],
  "3-1-1": [[0.28, 0.18, "DF"], [0.28, 0.82, "DF"], [0.28, 0.5, "DF"], [0.52, 0.5, "MF"], [0.76, 0.5, "FW"]],
  "1-2-2": [[0.28, 0.5, "DF"], [0.50, 0.18, "MF"], [0.50, 0.82, "MF"], [0.74, 0.16, "FW"], [0.74, 0.84, "FW"]],
  "3-2-0": [[0.26, 0.18, "DF"], [0.26, 0.82, "DF"], [0.26, 0.5, "DF"], [0.48, 0.3, "MF"], [0.48, 0.7, "MF"]],
  "2-3-0": [[0.30, 0.22, "DF"], [0.30, 0.78, "DF"], [0.50, 0.18, "MF"], [0.50, 0.82, "MF"], [0.52, 0.5, "MF"]],
  "1-1-3": [[0.28, 0.5, "DF"], [0.52, 0.5, "MF"], [0.72, 0.16, "FW"], [0.72, 0.5, "FW"], [0.72, 0.84, "FW"]],
};
export const FORMATION_NAMES = Object.keys(FORMATIONS);

// 12 skills every player carries: named in code and on the help panel.
export const SKILLS = [
  "pass", "through ball", "lob", "curl shot", "chip shot", "driven shot",
  "sprint", "tackle", "slide tackle", "header", "first-time volley", "dummy",
];

// Difficulty: AI reaction time, press speed, GK save chance, shot error.
export const DIFFICULTY = {
  amateur: { label: "Amateur", aiReact: 0.55, pressSpeed: 0.82, gkSave: 0.30, shotError: 26, aiShoot: 0.25 },
  semipro: { label: "Semi-Pro", aiReact: 0.38, pressSpeed: 0.95, gkSave: 0.45, shotError: 16, aiShoot: 0.45 },
  worldclass: { label: "World Class", aiReact: 0.22, pressSpeed: 1.08, gkSave: 0.58, shotError: 8, aiShoot: 0.65 },
};
export const DIFFICULTY_ORDER = ["amateur", "semipro", "worldclass"];

// Movement + stamina tuning.
export const TUNE = {
  walkSpeed: 168,
  sprintSpeed: 238,
  aiSpeed: 178,
  accel: 1400,
  friction: 2.1,
  ballFriction: 1.15,
  ballMaxSpeed: 980,
  passSpeed: 520,
  tackleRange: 34,
  tackleCooldown: 0.9,
  staminaDrain: 26, // per second of sprinting
  staminaRegen: 9, // per second while not sprinting
  staminaLow: 30, // below this, passes and shots lose power
  chargeTime: 0.9, // seconds to full charge
  curlMax: 420, // px/s^2 lateral acceleration at full curl
  shotRise: 190, // px/s initial vertical speed at full power: a full-power
  // curl from ~24m arrives under the bar (z<46) instead of over it
  gravity: 520,
  goalCelebrate: 2.6,
  kickoffPause: 0.8,
};
