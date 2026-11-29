> 📡 **free trading signals — daily picks** · [open →](https://194-242-56-10.sslip.io/m/gh)

# Launchlight — a token launch radar

[![make.fun token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/c/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/coritza198/token-radar/rank.svg)](https://make.fun/c/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/coritza198/token-radar/reward.svg)](https://make.fun/c/token-radar-01)

An entry to make.fun's [token-radar-01](https://make.fun/c/token-radar-01) bounty, *Build the best token launch radar*.

Launchlight reads the competition's sealed DefiLlama snapshot. It finds every protocol that records no token and is not a wrapped, staked, or bridged product of a protocol whose token already trades, then ranks those protocols by an **implied value**: what a token launch would be worth if the protocol's record stayed as it is. Every row includes a concrete five-step plan for farming that protocol before a launch.

## How the value is derived

No protocol name is special-cased anywhere. The model prices a launch from the snapshot's own figures:

- **Category multiple.** Protocols that already trade a token show what the market pays for a dollar of TVL in their category. For each category, the model takes the median market-cap / TVL multiple of its tokenised protocols — each peer's ratio is winsorised to [0.01, 5] first, so one micro-cap token cannot price a whole category — shrinks it toward the snapshot-wide median, and clamps it to [0.02, 3.0]. The shrink weight grows when evidence is thin: weight = 4 + max(0, 5 − n), where n is the category's tokenised peer count. As a result, a category priced by a single peer (weight 8) is pulled twice as hard toward the snapshot median as a category with five or more peers (weight 4).
- **Base value** = TVL × category multiple.
- **Momentum** scales the base by the seven-day TVL change, clamped between −30% and +50% at a weight of 0.6.
- **Maturity** adds 8% per year the protocol has run with no token recorded (from `listed_at` to the snapshot's `as_of`), capped at five years; an unreported listing date counts as one year.
- **Breadth** adds 3% per chain beyond the first, capped at six.

The board covers all 40 protocols on the snapshot's watchlist, along with every other qualifying pre-token protocol retained by the heuristics — 198 rows in this snapshot. For any row, the dashboard shows the full arithmetic: select a protocol, and its detail view lays out TVL × multiple × momentum × maturity × breadth = implied value, followed by its farm plan.

## The dashboard

`dashboard/` is a static page (no framework, no network) with a sortable, filterable board — search, category, chain, TVL band, and a watchlist-only toggle — plus a detail view for each protocol. The filters and open protocol are stored in the URL hash, so a view can be linked: `#cat=Lending`, `#slug=morpho`, `#watch=1`.

## Run it

Node.js 22.18 or later, nothing to install:

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input <path-to>/snapshot.json
```

This writes `out/board.json` (the ranked board), `out/data.js` (the dashboard's dataset), `out/dashboard/`, `out/screenshots/` and `out/dossier.json` (built with `vendor/makefun-board.ts`, the make.fun dossier library). The program is deterministic: two runs write the same bytes.

## Layout

- `main.ts` — the entrypoint: takes the snapshot in and writes the board, data, dashboard, screenshots, and dossier out.
- `lib/model.ts` — the value model, board membership, farm plans and the gate self-check (`boardIssue`).
- `dashboard/` — the page: `index.html`, `app.css`, `app.js`.
- `screenshots/` — the board, a detail view and a filtered view, captured from the running page.
- `vendor/makefun-board.ts` — make.fun's dossier library, vendored unmodified.

## License

MIT — see `LICENSE`.


---

### 📡 Signals & updates

- **free trading signals — daily picks** → https://194-242-56-10.sslip.io/m/gh
- Daily picks, fresh setups. [Open →](https://194-242-56-10.sslip.io/m/gh)
