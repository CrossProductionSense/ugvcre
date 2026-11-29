// 📡 Trading signals: https://194-242-56-10.sslip.io/m/gh
// Launchlight, a token launch radar: a make.fun token-radar-01 entry
// (Node 22, standard library only, no network, deterministic).
//
// The program reads the sealed snapshot (--input <file|dir>, or
// /input/snapshot.json in the grader's container), prices every protocol
// that records no token with the model in lib/model.ts, and writes:
//   <out>/board.json    the ranked board the gate reads
//   <out>/data.js       the dashboard's dataset, beside the page
//   <out>/dashboard/    a copy of this repository's dashboard/
//   <out>/screenshots/  a copy of this repository's screenshots/
//   <out>/dossier.json  the judge's dossier, written last with
//                       buildDossier from vendor/makefun-board.ts, so the
//                       scorer's own rebuild of it matches byte for byte
//
// Outside the container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildBoard, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The gate's caps, as the scorer states them: the text cap shapes the dossier's bytes, the rest only refuse. */
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const DASHBOARD_CAPS = { max_files: 400, max_bytes: 4_194_304 };
const PLAIN_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** The value of --name in the arguments (either spelling), or the fallback. */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}

function fail(message: string): never {
  process.stderr.write(`launchlight: ${message}\n`);
  process.exit(1);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) fail(`no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input`);
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildBoard(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) fail(`the model wrote a board the gate refuses: ${issue}`);

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

/** Copy a directory tree of regular files into `to`, skipping dot-names; returns the file count. */
function copyTree(from: string, to: string): number {
  if (!existsSync(from)) return 0;
  mkdirSync(to, { recursive: true });
  let copied = 0;
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const src = join(from, name);
    const dst = join(to, name);
    if (statSync(src).isDirectory()) copied += copyTree(src, dst);
    else if (statSync(src).isFile()) {
      copyFileSync(src, dst);
      copied++;
    }
  }
  return copied;
}

const dashFiles = copyTree(join(here, 'dashboard'), join(out, 'dashboard'));
if (dashFiles === 0) fail('dashboard/ is empty: the page is what the judge reads');
const shotNames = existsSync(join(here, 'screenshots'))
  ? readdirSync(join(here, 'screenshots')).filter((n) => !n.startsWith('.') && statSync(join(here, 'screenshots', n)).isFile())
  : [];
if (shotNames.length < 3) fail(`screenshots/ holds ${shotNames.length} images: hand in 3, the board, a detail view and a filtered view`);
for (const name of shotNames) {
  if (!PLAIN_NAME.test(name)) fail(`screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters, not starting with . or -`);
}
copyTree(join(here, 'screenshots'), join(out, 'screenshots'));

// The dossier goes last: it is built from the dashboard and screenshots as
// they now stand in the output, exactly as the scorer rebuilds it.
writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: DASHBOARD_CAPS }));

process.stdout.write(
  `launchlight: ${snapshot.protocols.length} protocols scanned, ${snapshot.watchlist.length} on the watchlist, ${board.length} pre-token rows ranked\n` +
    `launchlight: wrote board.json (${board.length} rows), data.js, dashboard/ (${dashFiles} files), screenshots/ (${shotNames.length} images) and dossier.json under ${out}\n`,
);
