// Thunder Curl — hand-in program for best-soccer-game-20261207-1600.
//
// Copies game/ and screenshots/ from this repository into the output
// directory and writes the dossier buildDossier produces from them.
// Node 22, standard library only; no network, no build step.
//
// Paths come from this file's own location (import.meta.url), never from
// process.cwd(): the grader runs with cwd=/ on a read-only tree, so the
// working directory tells us nothing about where the repo lives.
// MAKEFUN_BOT_DIR overrides the repo root; MAKEFUN_OUTPUT_DIR overrides
// the output directory (default /output).
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier } from "./vendor/makefun-game.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = process.env.MAKEFUN_BOT_DIR ? resolve(process.env.MAKEFUN_BOT_DIR) : HERE;
const OUT = process.env.MAKEFUN_OUTPUT_DIR ? resolve(process.env.MAKEFUN_OUTPUT_DIR) : "/output";

const GAME = join(REPO, "game");
const SHOTS = join(REPO, "screenshots");

function fail(message: string): never {
  console.error(`main.ts: ${message}`);
  process.exit(1);
}

function checkInputs(): void {
  if (!existsSync(GAME) || !statSync(GAME).isDirectory()) {
    fail(`game/ not found under ${REPO}`);
  }
  const index = join(GAME, "index.html");
  if (!existsSync(index) || !statSync(index).isFile()) {
    fail("game/index.html is missing");
  }
  if (!existsSync(SHOTS) || !statSync(SHOTS).isDirectory()) {
    fail(`screenshots/ not found under ${REPO}`);
  }
  const images = readdirSync(SHOTS)
    .filter((name) => !name.startsWith("."))
    .filter((name) => /\.(png|jpe?g)$/i.test(name));
  if (images.length < 3 || images.length > 4) {
    fail(`screenshots/ must hold 3-4 PNG/JPEG files, found ${images.length}`);
  }
  for (const name of images) {
    const size = statSync(join(SHOTS, name)).size;
    if (size > 262144) fail(`screenshots/${name} is ${size} bytes (cap 256 KiB)`);
  }
  console.log(`screenshots: ${images.sort().join(", ")}`);
}

function emptyOutput(): void {
  mkdirSync(OUT, { recursive: true });
  for (const entry of readdirSync(OUT)) {
    rmSync(join(OUT, entry), { recursive: true, force: true });
  }
}

function copyTree(): void {
  cpSync(GAME, join(OUT, "game"), { recursive: true });
  cpSync(SHOTS, join(OUT, "screenshots"), { recursive: true });
}

function countEntries(dir: string): number {
  let total = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    total += 1;
    if (entry.isDirectory()) total += countEntries(join(dir, entry.name));
  }
  return total;
}

function main(): void {
  checkInputs();
  emptyOutput();
  copyTree();
  const dossier = buildDossier(OUT, {
    text_max_bytes: 163840,
    screenshots: { max: 4, max_bytes: 262144 },
    game_max_files: 993,
    game_max_bytes: 50331648,
    game_path_max_bytes: 1000,
  });
  writeFileSync(join(OUT, "dossier.json"), dossier);
  const gameEntries = countEntries(join(OUT, "game"));
  const shotEntries = readdirSync(join(OUT, "screenshots")).length;
  console.log(`repo: ${REPO}`);
  console.log(`output: ${OUT}`);
  console.log(`game entries: ${gameEntries}`);
  console.log(`screenshots: ${shotEntries}`);
  console.log(`dossier.json: ${dossier.length} bytes (cap 1572864)`);
  console.log(`dossier source text: ${JSON.parse(new TextDecoder().decode(dossier)).text?.length ?? "?"} chars`);
  console.log("hand-in complete");
}

main();
