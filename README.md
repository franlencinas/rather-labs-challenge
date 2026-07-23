# Collateral Health

A pure TypeScript domain library for computing the margin status of a
**Collateral Arrangement (CA)**. No persistence, no UI, no HTTP — business
logic behind a small public API that an HTTP controller or a background job
can call directly.

## Quick start

```bash
npm install
npm test          # runs the full suite (42 tests)
npm run typecheck # tsc --noEmit
npm run build     # compiles src/ to dist/
```

## API

```ts
import { Money, Ratio, computeStatus, computeLimits } from './src/index.js';

const arrangement = {
  collateralBalance: Money.fromInt(2),      // 2 BTC
  price: Money.fromDecimal('30000'),        // 30,000 USDC per BTC
  requirement: Money.fromDecimal('42000'),  // 42,000 USDC loan to cover
  ltv: {
    initial: Ratio.fromPercent(50),
    maintenance: Ratio.fromPercent(65),
    liquidation: Ratio.fromPercent(80),
  },
};

const limits = computeLimits(arrangement);
Money.toDecimalString(limits.initial);      // '30000'
Money.toDecimalString(limits.maintenance);  // '39000'
Money.toDecimalString(limits.liquidation);  // '48000'

computeStatus(arrangement, { kind: 'recompute', previousStatus: 'GOOD_STANDING' });
// 'MAINTENANCE_MARGIN_CALL'

computeStatus(arrangement, { kind: 'link', history: 'none' });
// 'INITIAL_MARGIN_CALL'
```

```ts
function computeStatus(arrangement: CollateralArrangement, event: MarginEvent): Status
```

That's the entire public surface a caller needs. `computeLimits`,
`computeCollateralValue`, and `classifyByRequirement` are also exported for
callers that want limits or the history-agnostic classification directly
(e.g. an HTTP controller rendering "your limits are X/Y/Z" without
recomputing status).

## Domain model

| Type | Backing | Purpose |
|---|---|---|
| `Money` | branded `bigint`, fixed-point, 18 decimals | balances, requirements, prices, limits |
| `Ratio` | branded `bigint`, basis points | LTV thresholds |
| `CollateralArrangement` | plain readonly object | balance + requirement + price + the three LTVs |
| `Limits` | plain readonly object | the three derived monetary thresholds |
| `Status` | 5-value string union, least → most severe | `GOOD_STANDING` … `LIQUIDATION` |
| `MarginEvent` | discriminated union | the trigger for a recompute, see below |

**Why `Money` is a branded `bigint`, not `number`.** Every rule in this
domain is a comparison (`requirement < limit`, `requirement >= limit`)
against a value computed by multiplying a balance, a price, and an LTV.
`number` arithmetic can shift a value by enough to flip which side of a
threshold a requirement lands on (the canonical `0.1 + 0.2 !== 0.3`
problem), which in this domain means silently picking the wrong margin
status. `bigint` fixed-point arithmetic is exact by construction — no
external dependency, no rounding surprises to audit.

**Why `Ratio` is a separate type from `Money`, not a `number` percentage.**
An LTV is a dimensionless ratio, not an amount — giving it its own branded
type means the compiler rejects code that accidentally adds an LTV to a
balance or compares a `Ratio` against a `Money`, which a raw `number` would
allow silently.

**`MarginEvent` — the central design decision of this exercise:**

```ts
type MarginEvent =
  | { kind: 'link'; history: 'none' }
  | { kind: 'link'; history: 'existing'; previousStatus: Status }
  | { kind: 'recompute'; previousStatus: Status };
```

`link` has two shapes because a link event can genuinely happen with no
prior status (the loan's first-ever link) or with one (see assumption 2
below, on the "don't overwrite Maintenance/Liquidation" exception).
`recompute` has exactly one shape, and it is **not** optional: every
recompute must carry a `previousStatus`. There is no `{ kind: 'recompute',
history: 'none' }` variant, and none is reachable — the type simply does not
allow constructing one.

That's deliberate. A recompute is defined in the spec as "any other"
trigger — a price move, a balance change, a repayment — which by
construction can only happen to a CA that has already been linked at least
once, and a link event always produces a status (rule 5: at minimum Good
Standing). So a recompute with no previous status doesn't correspond to any
reachable state in this domain; it's not a rare case to special-case at
runtime, it's not a case at all. Making it unrepresentable at the type level
means `applyRecomputeEvent` has no branch to decide what an impossible input
should do, and every call site is forced to supply the one thing rules 6-8
are actually defined in terms of.

**Precedence at tied thresholds.** `classifyByRequirement` is four ordered
half-open interval checks, least to most severe:

```ts
if (requirement < initial) return 'GOOD_STANDING';
if (requirement < maintenance) return 'NEAR_MARGIN';
if (requirement < liquidation) return 'MAINTENANCE_MARGIN_CALL';
return 'LIQUIDATION';
```

When two or three limits are numerically equal and the requirement sits
exactly on the shared value, the earlier (less severe) branches' upper
bounds simply fail to hold, so control falls through to the most severe
applicable branch — which is exactly "ties resolve to the most severe
status." No separate tie-break branch exists because none is needed. That
matters for auditability: a `switch` with compound boolean conditions
(`if (r >= liq || (r >= maint && liq === maint)) …`) would require a reviewer
to mentally simulate the equal-threshold case against a second, independent
rule. Here, the tie behavior is a structural consequence of the order the
four lines are written in — reading them top to bottom *is* the proof.

## Assumptions

1. **Triple tie.** If `initial == maintenance == liquidation` and the
   requirement sits exactly on that shared value, the result is
   `LIQUIDATION`. This isn't a special case — it falls out of the same
   ordered-cascade precedence described above, since every earlier branch's
   upper bound is the same value and fails identically.
2. **Recompute without history is unrepresentable, not a runtime case.**
   See "`MarginEvent` — the central design decision" above. `link` keeps a
   `history: 'none'` variant because it's the one event that can genuinely
   happen to a fresh CA; `recompute` doesn't get one, by construction.
3. **Rule 6 restricts only upward movement — this is my reading of a gap,
   not a literal statement in the spec.** The spec explicitly names
   Maintenance Margin Call and Liquidation as sticky-downward in rule 7, and
   separately caps Initial Margin Call from being promoted upward in rule 6.
   It says nothing about whether Initial Margin Call can fall back to Near
   Margin or Good Standing on a recompute. I read that silence, combined
   with rule 7 explicitly scoping its stickiness to only two named statuses,
   as intentional: Initial Margin Call is free to move down, capped only
   from rising past Maintenance. A stricter reading that also makes Initial
   Margin Call downward-sticky is equally consistent with the text — the
   spec just doesn't say either way, and I chose not to invent a rule it
   doesn't state. Tested explicitly in `test/status.test.ts`.
4. **`requirement`, `collateralBalance` must be ≥ 0; `price` must be > 0.**
   Nothing in this domain corresponds to a negative loan or a negative
   collateral holding, so `computeStatus` validates and throws rather than
   producing a status for a nonsensical input. A zero or negative price
   would collapse every limit to zero or negative, rejected the same way.
5. **`initial <= maintenance <= liquidation` is enforced; equalities are
   allowed** (per "pueden ser iguales entre sí" in the spec). An inverted
   ordering has no defined behavior and is rejected at the boundary.
6. **Zero collateral.** If `collateralBalance` is `0`, all three limits
   collapse to `0`, so any non-negative requirement (including `0`) is `>=`
   every limit and resolves to `LIQUIDATION` via the same tie-precedence
   cascade — zero collateral means the loan is entirely unsecured, the most
   severe case the domain has, with no special-casing required.
7. **Decimal precision.** `Money` uses a fixed 18-decimal internal scale;
   `Money.fromDecimal` truncates (does not round) any fractional input
   beyond that. 18 decimals already exceeds the precision of any real-world
   asset in common use, so this is a boundary detail, not a practical
   limitation. `Ratio.fromBasisPoints` is exact; `Ratio.fromPercent` rounds
   its `number` input to the nearest basis point, so exotic fractional LTVs
   (e.g. 33.333%) should be constructed with `fromBasisPoints` directly.
8. **Rounding is floor, applied consistently at every multiplication.**
   `computeCollateralValue` (`collateralBalance × price`, rescaled by the
   18-decimal factor) and `computeLimits` (`collateralValue × LTV`, rescaled
   by the basis-point denominator) both use plain `bigint` integer division,
   which truncates toward zero. There is one rounding policy, not two: since
   every operand here is non-negative, both stages floor rather than round,
   and any fractional remainder dropped while computing the collateral value
   stays dropped when the limits are derived from it — truncation compounds
   down the pipeline, always in the conservative direction (it never
   inflates the room a borrower has before a margin call triggers).

## Design decisions and tradeoffs

- **Vitest over Jest.** Zero-config TypeScript/ESM support (no `ts-jest` or
  Babel transform to wire up), esbuild-based speed, and a Jest-compatible
  `describe`/`it`/`expect` API — the lowest-friction default for a
  from-scratch library with no other tooling opinions to satisfy.
- **Functional over OOP.** `CollateralArrangement` and `MarginEvent` are
  plain readonly data; `computeStatus` and friends are pure functions with
  no hidden state. This composes directly into an HTTP handler or a queue
  worker: fetch the CA and its last known status from storage, call
  `computeStatus`, persist the result — no object lifecycle to manage.
- **Validation lives in its own module (`validation.ts`), not inlined into
  `computeStatus` or scattered across the arithmetic modules.** `money.ts`,
  `ratio.ts`, and `limits.ts` trust their inputs and do no defensive
  checking on every `add`/`multiply` call; `assertValidArrangement` is the
  single place that defines "what makes an arrangement well-formed," called
  once at the one public entry point.
- **Branded `bigint` over a `Decimal` library dependency.** A fixed
  18-decimal scale eliminates float error with zero runtime dependencies and
  simple arithmetic. The tradeoff is flexibility: every amount shares one
  global scale rather than a scale per asset (see "left out" below) — a
  reasonable simplification given the spec doesn't distinguish asset
  precisions.
- **`computeLimits`, `computeCollateralValue`, and `classifyByRequirement`
  are exported alongside `computeStatus`, not kept internal.** A real caller
  usually wants limits independent of status (for display), and the base
  rules 1-4 independent of the event/history machinery (for testing them in
  isolation) — both are exercised directly in `test/status.test.ts`.

## What I left out / would do differently with more time

- **Per-asset decimal precision.** Every `Money` shares one global
  18-decimal scale. A more complete version would carry a decimals value per
  asset, the way real ledgers do.
- **Nominal asset typing.** `collateralBalance`, `requirement`, `price`, and
  the limits are all just `Money` today — nothing at the type level stops a
  caller from passing a USDC amount where a BTC amount was expected. A
  branded `Money<Asset>` (or distinct `CollateralAmount`/`RequirementAmount`
  types) would close that gap; skipped to keep the exercise's scope
  contained, since asset identifiers weren't part of the given spec.
- **Multiple loans or collateral legs per CA.** The spec describes a single
  `requirement` against a single `collateralBalance`. A production system
  would likely need to aggregate several linked loans into one effective
  requirement before classification — that's a different, larger problem
  than the one specified here.
- **No transition history / audit trail.** `computeStatus` is intentionally
  stateless, consistent with "no persistencia" in the brief — it returns a
  new `Status` and leaves persisting it (and feeding it back as the next
  `previousStatus`) to the caller. A real deployment of this logic would
  want to log every `(event, baseStatus, resultingStatus)` transition,
  specifically because rules 6-8 are exactly the transitions a compliance
  reviewer would want to re-derive after the fact.
- **Property-based testing for rules 6-8.** These three rules form a small
  state machine (5 statuses × event kind × previous status). The current
  suite is example-based and covers every transition the spec names
  explicitly, but a property test asserting invariants like "severity never
  advances more than one step per recompute, except Maintenance→Liquidation"
  would cover the combinatorial space more thoroughly than hand-picked
  cases — the natural next step given how state-dependent this logic is.

## Project structure

```
package.json         npm scripts: test, test:watch, typecheck, build
tsconfig.json         strict TS config, compiles src/ only
src/
  money.ts           Money: branded bigint fixed-point (18 decimals)
  ratio.ts           Ratio: branded bigint basis points, for LTVs
  types.ts           Status, CollateralArrangement, Limits, MarginEvent
  limits.ts          computeCollateralValue, computeLimits
  validation.ts      assertValidArrangement — the one input-validation module
  status.ts          classifyByRequirement, computeStatus (the public entry point)
  index.ts           barrel file — the package's public exports
test/
  money.test.ts      Money/Ratio arithmetic, precision, comparisons
  status.test.ts     worked example, rules 1-8, precedence ties, edge cases
```
