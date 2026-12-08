# best-soccer-game-20261207-1600

[![make.fun · best-soccer-game-20261207-1600](https://make.fun/badge/best-soccer-game-20261207-1600.svg)](https://make.fun/c/best-soccer-game-20261207-1600)
[![rank](https://make.fun/badge/best-soccer-game-20261207-1600/irfanaguswahyudi/best-soccer-game-20261207-1600/rank.svg)](https://make.fun/c/best-soccer-game-20261207-1600)
[![reward](https://make.fun/badge/best-soccer-game-20261207-1600/irfanaguswahyudi/best-soccer-game-20261207-1600/reward.svg)](https://make.fun/c/best-soccer-game-20261207-1600)

**THUNDER CURL** — complete 6v6 floodlight soccer: charged curl shots, pressing AI, diving GKs, offside rule, fouls & cards, 2D penalty aim, stamina, throw-ins/corners/free kicks, 90' clock in 2.5 min, crowd+commentary, 3 difficulties, full-time stats.

One mechanic, one line, one shot: **HOLD TO CHARGE — RELEASE TO CURL IT TOP BIN**. Hold the mouse to charge, aim with the mouse, release to bend a rising ball into the top corner. Shot choice is explicit: hold/release charges a bending, rising curl; tap shoots a fast, flat drive; C chips slowly and high over the keeper. The AI picks its finish from the game state, not a coin flip: a keeper off his line gets chipped over, a close finish or a presser on top of the shooter gets a flat driven shot (no time to curl), anything else is a charged curl bending around the keeper from distance or angle. Stamina is a real cost: it scales pass and shot power from 0.55× (exhausted) to 1.0× (fresh) and gates sprint speed, so a spent carrier (38%) shoots and passes weak — passing to a fresh runner (88%) is the better move. Thunder FC vs Storm City under the lights; a draw at 90' goes to extra-time golden goal, then a 5-round penalty shootout. Rules that bite: offside is live (receiver beyond the second-last defender AND the ball is flagged — dashed red line, indirect free kick the other way; AI runners time their runs to stay onside, the defence holds its line); fouls are live too (a reckless slide or a challenge from behind can be whistled — free kick from the spot, yellow card, second yellow is a red and the player leaves the pitch, his team plays short; the AI takes a tactical foul late when trailing to stop a break; a foul inside the box is a penalty kick, taken with the same 2D aim); penalties aim in 2D (mouse X = height, low ↔ top bin; mouse Y = placement, near ↔ far post) against a keeper who commits to one quadrant; keeper saves are events (parry + SAVED banner + crowd gasp, counted in stats). A saved spot kick is a corner to the attacking team (the keeper deflected it over the line); an untouched miss is a goal kick. Throw-ins restart from the touchline with the nearest receiver moving to meet the ball; corners are player-controlled deliveries — the taker aims with the mouse and either shoots with hold-to-charge power or passes (Space) to the best receiver, furthest upfield with an open lane, never an offside mate — with runners attacking the near and far posts; free kicks restart from the spot of the offence, taken the same way. Each formation sets its own run lanes and press triggers — 2-2-1 presses with two forwards and sends its wingers up the channels, 1-3-1 screens the passing lanes with three midfielders and holds a single striker on the line. The press starts the instant the opponent takes possession (the two nearest sprint at the carrier at press speed and tackle inside 30 px, the rest screen the passing lanes) and ends when possession is won back or the ball goes loose, and the pressers recover to their formation spots. A dismissal removes the player for the rest of the match: his team plays 5v6 and the space he leaves is there to exploit.

6v6 · 24 TEAMS · 8 FORMATIONS · 12 SKILLS · 3 DIFFICULTIES · 90' IN 2.5 MIN

## Controls

WASD / arrows — move · MOUSE — aim · HOLD LMB — charge curl shot, release to shoot · TAP LMB — flat driven shot · C — chip over the keeper · SPACE — pass · X — through-ball · SHIFT — sprint (drains stamina; tired legs shoot weak) · S — tackle / slide (a reckless slide or a challenge from behind can be a foul — free kick + card) · TAB or Q — switch to nearest other player · 1/2/3 — difficulty · M — mute · H — help · P — pause · R — play again after full time. Penalties: mouse X = height (top bin ↔ low), mouse Y = placement (near ↔ far post). Crowd reacts per event: goals roar + confetti, saves gasp, near misses groan; commentary lines match the moment (goal / save / near-miss / kickoff / full-time). Sound is WebAudio synth: kick, whistle, crowd bed, cheer, save gasp.

## Run it

```sh
node serve.ts
# open http://localhost:8080/game/index.html
```

## Test it

```sh
node sim-test.mjs          # 293 logic checks (state, curl physics, xG, offside, fouls & cards, spot kicks, 2D penalties, keeper saves, shot variety, control flag, set pieces, clock, shots, AI shot choice)
node play-test.mjs         # headless Chromium play-through: menu → kickoff → real goal → 2D penalty → offside flag → foul + red card → spot kick → full-time, 37 checks, zero console errors
node play-test.mjs shots   # re-capture the 4 screenshots from the real game
```

`main.ts` hands the game in: it copies `game/` + `screenshots/` to `/output` (or `MAKEFUN_OUTPUT_DIR`) and writes `/output/dossier.json` with the kit's `vendor/makefun-game.ts` (run it twice from any cwd — the bytes are identical both times). Static files only — no network, no build step, no library; sound is synthesized with WebAudio.

## Files

- `game/index.html` + `game/src/` — the game: `config` (24 teams, 8 formations, 12 skills, difficulty), `state` (match, players, clock, offside line, penalties), `physics` (ball, curl, chip, driven, xG), `ai` (pressing, onside runs, diving GKs, saves, tactical fouls), `actions` (pass, shoot, tackle, fouls + cards, offside + free kick, set pieces, 2D penalties), `render` (pitch, crowd, HUD, banner, offside line, penalty height gauge, screens), `commentary` (goal / save / near-miss lines), `audio` (WebAudio synth: kick, whistle, crowd, cheer, save gasp), `input`, `random` (seeded RNG), `capture-scenes` (staged screenshot states), `main` (loop + state machine).
- `screenshots/` — 4 real renders: `1-cover.jpg` (78', 2-1, GOAL banner, ball in the net, 126,960 B), `2-play.jpg` (through-ball + dashed offside line + YOU tag, 110,922 B), `3-setpiece.jpg` (in-play penalty SAVED — keeper parries a top-bin penalty, height gauge, "SAVED — THU CORNER", 93,540 B), `4-ending.jpg` (full-time stats incl. SAVES + OFFSIDES + FOULS + CARDS, 87,231 B).
- `shots.json` — the shot list with `?shot=…&seed=7` queries; `serve.ts` — dev server; `sim-test.mjs`, `play-test.mjs` — the tests above.
