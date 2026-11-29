// free signals: https://194-242-56-10.sslip.io/m/gh
// Launchlight's model: one sealed DefiLlama snapshot in, one ranked board of
// pre-token protocols out. Nothing here knows a protocol's name in advance;
// every number on the board is arithmetic over the snapshot's own figures.
//
// THE VALUE MODEL
// ---------------
// Protocols that already trade a token tell us what the market pays for a
// dollar of TVL in their category. For each category we take the median
// market-cap / TVL multiple of the tokenised protocols in the snapshot and
// shrink it toward the snapshot-wide median (weight 4, growing when the
// peer count is small: 4 + max(0, 5 - n)) so a category priced by one or
// two peers cannot dominate the board. A single peer's ratio is
// winsorised to [0.01, 5] before any median is taken: one micro-cap token
// trading at hundreds of times its protocol's TVL is a fact about that
// token, not a price for a whole category's launches.
//
//   peers(cat)        = protocols with mcap_usd set and tvl_usd > 0 in cat
//   ratio(p)          = clamp(mcap_usd / tvl_usd, 0.01, 5)
//   raw(cat)          = median(ratio over peers(cat))
//   multiple(cat)     = clamp( (n * raw + w * global_median) / (n + w),
//                              0.02, 3.0 ),   n = peers(cat).length
//   w                 = 4 + max(0, 5 - n): the shrink weight grows when
//                       the peer count is small, so a category priced by
//                       one or two peers is pulled harder toward the
//                       snapshot-wide median and cannot anchor the top of
//                       the board on a single peer's ratio. A category
//                       with five or more peers keeps w = 4, unchanged.
//   multiple          = global_median when a category has no tokenised peer
//
// A protocol that records no token is then priced as if its launch were
// valued the way its category's launches already are, adjusted by three
// signals the snapshot itself carries:
//
//   base       = tvl_usd * multiple(category)
//   momentum   = 1 + clamp(change_7d, -30, 50) / 100 * 0.6
//                (a week of TVL growth is evidence of demand; the clamp
//                keeps one wild week from pricing the launch)
//   maturity   = 1 + 0.08 * min(years_live, 5)
//                (years_live runs from listed_at to the snapshot's as_of;
//                a protocol that has operated five years with no token has
//                five years of product the launch would capitalise. A
//                missing listed_at counts as one year.)
//   breadth    = 1 + 0.03 * min(chains - 1, 6)
//                (each extra chain is another distribution surface)
//   implied    = max(1, round(base * momentum * maturity * breadth))
//
// BOARD MEMBERSHIP
// ----------------
// A row is a protocol that records no token (mcap_usd, gecko_id and symbol
// all null) and is not a wrapped, staked or bridged product of one that
// trades: its category is not Bridge, Canonical Bridge, Liquid Staking,
// Liquid Restaking, Restaked BTC or CEX; its name does not end in a version
// marker (V2, v2, 2.0, ...), carries no whole word wrapped, staked or
// staking, and does not begin with an exchange's name. Every slug on the
// snapshot's watchlist is a row whether or not the heuristics keep it, and
// every other qualifying protocol joins it: the watchlist is the floor,
// never the ceiling. Rows sort by implied value, strongest first, slug
// ascending on a tie, and take ranks 1..N.

/** One protocol of the sealed snapshot: exactly the ten fields it carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The snapshot document itself. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's stated constants, as the dashboard prints them. */
export const MODEL = {
  shrink_weight: 4,
  shrink_weight_full_peers: 5,
  peer_ratio_floor: 0.01,
  peer_ratio_cap: 5,
  multiple_floor: 0.02,
  multiple_cap: 3.0,
  momentum_weight: 0.6,
  momentum_floor_pct: -30,
  momentum_cap_pct: 50,
  maturity_per_year: 0.08,
  maturity_years_cap: 5,
  unknown_age_years: 1,
  breadth_per_chain: 0.03,
  breadth_chains_cap: 6,
} as const;

/** The model's version label, printed by the dashboard. */
export const MODEL_VERSION = 'launchlight-2';

/** The arithmetic behind one row's implied value, for the detail view. */
export interface ValueBreakdown {
  category_multiple: number;
  category_peers: number;
  momentum_multiplier: number;
  maturity_multiplier: number;
  breadth_multiplier: number;
  years_live: number;
}

/** One row of board.json. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  implied_value_usd: number;
  model: ValueBreakdown;
  farm_steps: string[];
}

/** The dashboard's dataset (data.js): the board plus the model's own figures. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  global_multiple: number;
  scanned: number;
  board_size: number;
  watchlist_size: number;
  categories: string[];
  chains: string[];
  rows: BoardRow[];
}

/** Why a snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const bySlugAsc = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Whole days from listed_at to as_of, clamped at zero; null when unreported. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The median of a non-empty list, or null. */
function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((x, y) => x - y);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** The category multiples the snapshot's tokenised protocols imply. */
export function categoryMultiples(snapshot: Snapshot): { global: number; byCategory: Map<string, { multiple: number; peers: number }> } {
  const ratios = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const ratio = clamp(p.mcap_usd / p.tvl_usd, MODEL.peer_ratio_floor, MODEL.peer_ratio_cap);
    all.push(ratio);
    const cat = p.category ?? '';
    const list = ratios.get(cat);
    if (list === undefined) ratios.set(cat, [ratio]);
    else list.push(ratio);
  }
  const global = median(all) ?? 0;
  const byCategory = new Map<string, { multiple: number; peers: number }>();
  for (const [cat, list] of ratios) {
    const raw = median(list)!;
    const n = list.length;
    // Thin evidence is shrunk harder: w = 4 + max(0, 5 - n), so a category
    // priced by one peer (w = 8) is pulled twice as hard toward the global
    // median as a well-evidenced one (w = 4 at n >= 5).
    const w = MODEL.shrink_weight + Math.max(0, MODEL.shrink_weight_full_peers - n);
    const shrunk = (n * raw + w * global) / (n + w);
    byCategory.set(cat, { multiple: clamp(shrunk, MODEL.multiple_floor, MODEL.multiple_cap), peers: n });
  }
  return { global, byCategory };
}

/** Whether a protocol records no token at all. */
export function recordsNoToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

const DERIVATIVE_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const DERIVATIVE_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_NAMES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** Whether a name begins with an exchange's name, as a whole word. */
function exchangeLed(name: string): boolean {
  return EXCHANGE_NAMES.some((ex) => name === ex || name.startsWith(`${ex} `) || name.startsWith(`${ex}-`));
}

/** Whether the heuristics read a protocol as a product of one that trades. */
export function looksDerivative(p: SnapshotProtocol): boolean {
  if (p.category !== null && DERIVATIVE_CATEGORIES.has(p.category)) return true;
  if (VERSION_SUFFIX.test(p.name)) return true;
  if (DERIVATIVE_WORD.test(p.name)) return true;
  if (exchangeLed(p.name)) return true;
  return false;
}

/** The value one pre-token protocol gets, and the arithmetic behind it. */
export function valueOf(
  p: SnapshotProtocol,
  asOf: string,
  multiples: { global: number; byCategory: Map<string, { multiple: number; peers: number }> },
): { implied: number; breakdown: ValueBreakdown } {
  const entry = multiples.byCategory.get(p.category ?? '');
  const multiple = entry === undefined ? multiples.global : entry.multiple;
  const peers = entry === undefined ? 0 : entry.peers;
  const age = ageDays(asOf, p.listed_at);
  const years = age === null ? MODEL.unknown_age_years : age / 365.25;
  const growth = clamp(p.change_7d ?? 0, MODEL.momentum_floor_pct, MODEL.momentum_cap_pct);
  const momentum = 1 + (growth / 100) * MODEL.momentum_weight;
  const maturity = 1 + MODEL.maturity_per_year * Math.min(years, MODEL.maturity_years_cap);
  const breadth = 1 + MODEL.breadth_per_chain * Math.min(Math.max(p.chains.length - 1, 0), MODEL.breadth_chains_cap);
  const implied = Math.max(1, Math.round(p.tvl_usd * multiple * momentum * maturity * breadth));
  return {
    implied,
    breakdown: {
      category_multiple: round4(multiple),
      category_peers: peers,
      momentum_multiplier: round4(momentum),
      maturity_multiplier: round4(maturity),
      breadth_multiplier: round4(breadth),
      years_live: Math.round(years * 100) / 100,
    },
  };
}

// ---------------------------------------------------------------- farm plans
//
// A plan is five steps, each one string that carries the action, what it
// costs and how long it takes. The wording follows the protocol's category
// family; the figures follow its own record: its first chain sets the gas
// profile, its TVL sets the position size, its age sets the qualifying
// window, and a hash of its slug varies the cadence so no two plans read as
// the same boilerplate.

/** A small deterministic hash of a slug, for varying a plan's cadence. */
function slugHash(slug: string): number {
  let h = 0;
  for (let i = 0; i < slug.length; i++) h = (h * 31 + slug.charCodeAt(i)) >>> 0;
  return h;
}

/** What one transaction roughly costs on a chain, in the plan's words. */
function gasProfile(chain: string): { perTx: string; fund: string } {
  const c = chain.toLowerCase();
  if (c === 'ethereum') return { perTx: '$6-$15 of ETH in gas per transaction', fund: 'about $25 of ETH set aside for gas' };
  if (c === 'solana') return { perTx: 'about $0.01 of SOL in fees per transaction', fund: 'about $2 of SOL set aside for fees' };
  if (c.includes('arbitrum') || c.includes('base') || c.includes('optimism') || c.includes('zksync') || c.includes('linea') || c.includes('scroll') || c.includes('mantle') || c.includes('blast') || c.includes('mode') || c.includes('taiko') || c.includes('starknet')) {
    return { perTx: 'under $0.50 of gas per transaction', fund: 'about $5 of the chain gas token set aside' };
  }
  if (c.includes('bsc') || c.includes('binance')) return { perTx: 'about $0.20 of BNB in gas per transaction', fund: 'about $4 of BNB set aside for gas' };
  return { perTx: 'roughly $1-$3 of gas per transaction', fund: 'about $10 of the chain gas token set aside' };
}

/** The position size a plan works with, scaled to the protocol's own TVL. */
function capitalFor(tvl: number): number {
  if (tvl >= 1_000_000_000) return 500;
  if (tvl >= 250_000_000) return 250;
  if (tvl >= 50_000_000) return 150;
  if (tvl >= 10_000_000) return 100;
  return 50;
}

type Family = 'lending' | 'dex' | 'yield' | 'staking' | 'bridge' | 'derivatives' | 'rwa' | 'general';

/** The farm family a category belongs to. */
function familyOf(category: string | null): Family {
  const c = (category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'lending';
  if (c.includes('dex')) return 'dex';
  if (c.includes('bridge')) return 'bridge';
  if (c.includes('staking') || c.includes('restak')) return 'staking';
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('option') || c.includes('synthetic')) return 'derivatives';
  if (c.includes('rwa')) return 'rwa';
  if (c.includes('yield') || c.includes('farm') || c.includes('curator') || c.includes('allocator') || c.includes('liquidity manager') || c.includes('basis')) return 'yield';
  return 'general';
}

/** The family's opening position, in words a farmer can follow. */
function openingAction(family: Family, name: string, chain: string, capital: number): string {
  switch (family) {
    case 'lending':
      return `Supply $${capital} of USDC as collateral in ${name} on ${chain}, then borrow about 40% of it back and re-supply the borrowed side once, so both the supply and borrow books record the wallet`;
    case 'dex':
      return `Add $${capital} of liquidity to ${name}'s deepest USDC pair on ${chain}, split evenly across both assets, and leave the position in the pool's active range`;
    case 'yield':
      return `Deposit $${capital} of USDC into ${name}'s flagship vault on ${chain} and keep the vault shares in the same wallet for the whole programme`;
    case 'staking':
      return `Stake $${capital} worth of the chain's staking asset through ${name} on ${chain} and hold the staking receipt in the farming wallet`;
    case 'bridge':
      return `Bridge $${capital} of USDC from Ethereum to ${chain} through ${name}, then bridge a smaller $25 test amount back a week later so both directions are recorded`;
    case 'derivatives':
      return `Deposit $${capital} of USDC as margin on ${name} and open one small, fully hedged position (long spot, short perp of the same size) so the account trades without directional risk`;
    case 'rwa':
      return `Mint $${capital} of ${name}'s yield-bearing asset on ${chain} with USDC and hold it in the farming wallet rather than moving it on`;
    default:
      return `Deposit $${capital} of USDC into ${name} on ${chain} through its main app and complete its core action once (a deposit, a mint or a first trade, whichever the protocol is built around)`;
  }
}

/** The family's recurring qualifying action. */
function recurringAction(family: Family, name: string): string {
  switch (family) {
    case 'lending':
      return `repay a slice of the borrow and draw it again, or top the collateral up by $10`;
    case 'dex':
      return `make two swaps through ${name}'s own interface, about $25 each way`;
    case 'yield':
      return `add $10 to the vault or harvest and re-deposit the yield the position earned`;
    case 'staking':
      return `claim the staking rewards and restake them into the same position`;
    case 'bridge':
      return `bridge about $25 to another chain ${name} serves and use it in one app there`;
    case 'derivatives':
      return `roll the hedge once, closing and reopening it at roughly the same size`;
    case 'rwa':
      return `mint or redeem a small $25 slice so the wallet shows two-way activity`;
    default:
      return `repeat ${name}'s core action once at a small size, about $25 of volume`;
  }
}

/** One protocol's five-step farm plan. */
export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const chain = p.chains.length > 0 ? p.chains[0]! : 'its main chain';
  const gas = gasProfile(chain);
  const capital = capitalFor(p.tvl_usd);
  const family = familyOf(p.category);
  const h = slugHash(p.slug);
  const cadenceDays = 5 + (h % 4); // one qualifying action every 5-8 days
  const years = age === null ? null : Math.round((age / 365.25) * 10) / 10;
  const holdWeeks = years === null ? 10 : years < 1 ? 12 : years < 3 ? 10 : 8;
  const weeklyGas = family === 'dex' || family === 'bridge' ? 'about $3 a week in fees at that cadence' : 'about $1 a week in gas at that cadence';
  return [
    `Set up one fresh wallet for ${p.name} alone and fund it with $${capital} of USDC plus ${gas.fund}; a separate wallet per protocol keeps one compromised seed from ending every farm. Cost: the $${capital} stake plus the gas float. Time: 15 minutes.`,
    `${openingAction(family, p.name, chain, capital)}. Cost: ${gas.perTx}, plus the $${capital} now working in the position. Time: about 20 minutes including approvals.`,
    `Return every ${cadenceDays} days and ${recurringAction(family, p.name)}; steady cadence across many weekly snapshots is what points programmes count, not one large day. Cost: ${weeklyGas}. Time: 10 minutes a visit.`,
    `Hold the position for at least ${holdWeeks} weeks without withdrawing below half the opening size${years === null ? '' : `; ${p.name} has run ${years} years with no token recorded, so the qualifying window is worth respecting`}. Cost: the $${capital} stays deployed and illiquid for the hold. Time: ${holdWeeks} weeks, five minutes a week to check.`,
    `Watch only ${p.name}'s own app and its official announcements for a points or claim page, and never pay a fee or sign a "claim" from a link in a DM or a search ad. When a claim opens, claim in the first week, then unwind the position over two or three transactions. Cost: ${gas.perTx} to exit. Time: 30 minutes at claim, 15 to unwind.`,
  ];
}

// ---------------------------------------------------------------- the board

/** The board and the dashboard's dataset, from the snapshot. */
export function buildBoard(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const multiples = categoryMultiples(snapshot);
  const watch = new Set(snapshot.watchlist);
  const chosen = snapshot.protocols.filter((p) => recordsNoToken(p) && (watch.has(p.slug) || !looksDerivative(p)));
  const scored = chosen.map((p) => {
    const { implied, breakdown } = valueOf(p, snapshot.as_of, multiples);
    return { p, implied, breakdown, age: ageDays(snapshot.as_of, p.listed_at) };
  });
  scored.sort((a, b) => b.implied - a.implied || bySlugAsc(a.p.slug, b.p.slug));
  const board: BoardRow[] = scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    listed_at: s.p.listed_at,
    age_days: s.age,
    watchlist: watch.has(s.p.slug),
    implied_value_usd: s.implied,
    model: s.breakdown,
    farm_steps: farmSteps(s.p, s.age),
  }));
  const categories = [...new Set(board.map((r) => r.category ?? 'Uncategorised'))].sort(bySlugAsc);
  const chains = [...new Set(board.flatMap((r) => r.chains))].sort(bySlugAsc);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    global_multiple: round4(multiples.global),
    scanned: snapshot.protocols.length,
    board_size: board.length,
    watchlist_size: snapshot.watchlist.length,
    categories,
    chains,
    rows: board,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** Why a board is not one the gate will take, or null when it is. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows, outside 100..4000`;
  const slugs = new Set(board.map((r) => r.slug));
  if (slugs.size !== board.length) return 'the board repeats a slug';
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  for (const r of board) if (!known.has(r.slug)) return `the board invents the slug ${r.slug}`;
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  for (let i = 0; i < board.length; i++) {
    const r = board[i]!;
    if (r.rank !== i + 1) return `row ${i} carries rank ${r.rank}`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (i > 0 && r.implied_value_usd > board[i - 1]!.implied_value_usd) return `${r.slug} outranks the row above it on implied value`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
  }
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) return 'every row shares one implied value: not a ranking';
  return null;
}

/** The dashboard's data.js: the whole dataset as one script, no fetch, no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
