// ============================================================================
// REDWALL COURIER — main.ts (Node 22, no dependencies, no build step)
// Copies game/ and screenshots/ into /output (clearing its contents, never
// deleting the directory itself) and writes dossier.json with the vendored
// make.fun kit. Deterministic: sorted traversal, byte-for-byte copies, so two
// runs produce identical output trees.
// ============================================================================
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const repoRoot = dirname(fileURLToPath(import.meta.url));
const outputDir = process.argv[2] || '/output';

// Empty the output directory's contents without removing the directory.
function clearContents(dir: string): void {
  mkdirSync(dir, { recursive: true });
  for (const entry of readdirSync(dir)) {
    rmSync(join(dir, entry), { recursive: true, force: true });
  }
}

// Copy a tree in sorted order so filesystem state is reproducible.
function copyTree(from: string, to: string): number {
  let files = 0;
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from).sort()) {
    const src = join(from, entry);
    const dst = join(to, entry);
    if (statSync(src).isDirectory()) {
      files += copyTree(src, dst);
    } else {
      copyFileSync(src, dst);
      files++;
    }
  }
  return files;
}

clearContents(outputDir);
const gameFiles = copyTree(join(repoRoot, 'game'), join(outputDir, 'game'));
const shotFiles = copyTree(join(repoRoot, 'screenshots'), join(outputDir, 'screenshots'));
if (!existsSync(join(outputDir, 'game', 'index.html'))) {
  throw new Error('game/index.html missing after copy');
}

// Dossier caps from the bounty gate (see vendor/makefun-game.ts header).
const dossier = buildDossier(outputDir, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
});
writeFileSync(join(outputDir, 'dossier.json'), dossier);
console.log(`REDWALL COURIER: copied ${gameFiles} game files + ${shotFiles} screenshots, dossier ${dossier.length} bytes -> ${outputDir}`);
