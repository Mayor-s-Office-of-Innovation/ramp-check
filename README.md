# ramp-check

This is an experimental tool. Still identifying and filtering out false positives.

<!-- Decorative: the H1 above carries the name, so assistive tech skips this. -->
<pre aria-hidden="true">
  ____      _    __  __ ____     ____ _   _ _____ ____ _  __
 |  _ \    / \  |  \/  |  _ \   / ___| | | | ____/ ___| |/ /
 | |_) |  / _ \ | |\/| | |_) | | |   | |_| |  _|| |   | ' /
 |  _ <  / ___ \| |  | |  __/  | |___|  _  | |__| |___| . \
 |_| \_\/_/   \_\_|  |_|_|      \____|_| |_|_____\____|_|\_\
</pre>

Automated accessibility checks for Playwright, easy to add to CI.

Everything axe checks, plus the things axe structurally cannot: motion
(does the page honor reduced motion?), keyboard (can you reach everything?),
reflow (does it fit a narrow screen?), reading level (can most people read
the main text?), and consistency across pages.

Status: 0.1.0. The checks, the Playwright fixtures, the patterns module, the
config-driven CLI with reports and a baseline ratchet, and the GitHub Action
are built. 1.0 follows the first outside adopters. See [Roadmap](#roadmap).

## Is this a replacement for manual accessibility testing?

No. This helps increase automated coverage but you still need to test your applications with a screenreader and get feedback from real people that depend on assistive technologies.

## Quickstart (teams with no test harness)

A URL, a config file, one command. No spec code.

```sh
npm install --save-dev ramp-check @playwright/test
npx playwright install chromium
npx ramp-check init          # writes ramp-check.config.js and a11y-allowlist.json
```

```js
// ramp-check.config.js
export default {
  baseURL: "http://localhost:3000",
  pages: ["/", "/services", "/contact", { path: "/apply", waitFor: "form" }],
  matrix: { colorScheme: ["light", "dark"], reducedMotion: ["reduce"], viewport: ["mobile", "desktop"] },
  policy: "wcag-aaa",
  allowlist: "./a11y-allowlist.json",
  baseline: "./a11y-baseline.json",
};
```

```sh
npx ramp-check               # visits every page in every matrix cell; exit 1 on findings
npx ramp-check baseline      # adopting with existing debt: record it, fail only on new findings
```

Reports go to `ramp-check-report/` as JSON, as a Markdown summary sized
for a pull-request comment, and as one screenshot per page state with every
finding boxed and numbered (the `[n]` before a finding is its box). Full walkthrough: [docs/quickstart.md](docs/quickstart.md).
Every option: [docs/config.md](docs/config.md).

### In CI

```yaml
      - uses: Mayor-s-Office-of-Innovation/ramp-check/action@main
        with:
          config: ramp-check.config.js   # or base-url: ${{ steps.deploy.outputs.url }}
```

Uploads the JSON report, writes the summary to the job, and posts one
pull-request comment that later runs update in place. See
[action/README.md](action/README.md) and the
[example site](examples/minimal-static-site/).

## Quickstart (teams with Playwright specs)

```sh
npm install --save-dev ramp-check
```

```js
import { test, expect } from "ramp-check/test";

test("checkout dialog", async ({ page, a11y }) => {
  await page.goto("/cart");
  await page.getByRole("button", { name: "Checkout" }).click();
  await a11y.check("checkout dialog");
});
```

`a11y.check(label)` waits for animations to settle, runs axe, checks
reflow at 320 px, and runs the keyboard audit (a full Tab traversal; see
[docs/keyboard.md](docs/keyboard.md) for how it decides and
[docs/keyboard-limitations.md](docs/keyboard-limitations.md) for what it
cannot catch).
Under `reducedMotion: "reduce"` it also runs the motion audit. Blocking findings fail the test with one line each; warnings are
recorded as test annotations; the full result is attached as JSON, next to
a screenshot of the state with every finding boxed and numbered. The `[n]`
that starts a failure line is its box, so someone who does not read
selectors can still see which element is meant. Open Playwright's HTML
report to view it; `a11yConfig: { screenshot: { mode: "off" } }` turns it
off ([docs/config.md](docs/config.md#screenshots)).

To cover both color schemes and reduced motion in one file, let `a11yMatrix`
generate the describe blocks. Each cell gets its own correctly scoped
`test.use()`, so the last-value-wins pitfall of repeated file-level
`test.use()` calls cannot happen.

```js
import { test, a11yMatrix } from "ramp-check/test";

a11yMatrix(
  { colorScheme: ["light", "dark"], reducedMotion: ["reduce"], viewport: ["mobile", "desktop"] },
  (cell) => {
    test(`home (${cell.name})`, async ({ page, a11y }) => {
      await page.goto("/");
      await a11y.check("home");
    });
  },
);
```

### You already have fixtures or a login flow

Extend ramp-check's `test`, not Playwright's, and keep your `page` override.
Pass your extended test to `matrix()`; `a11yMatrix` is the shortcut for the
plain-page case.

```js
import { test as base, matrix } from "ramp-check/test";
import { login } from "./helpers/app.js";

export const test = base.extend({
  page: async ({ page }, use) => {
    await login(page);
    await use(page);
  },
});

test.use({ a11yConfig: { policy: "wcag22-aa", allowlist: "./a11y-allowlist.json" } }); // one call covers every cell

matrix({ colorScheme: ["light", "dark"], reducedMotion: ["reduce"] }, (cell) => {
  test(`dashboard (${cell.name})`, async ({ page, a11y }) => {
    await a11y.check("dashboard");
  });
}, { test });
```

If a test fails with **"Test has unknown parameter 'a11y'"**, the spec extended
Playwright's `test` instead of ramp-check's. Change the import.

Warnings never fail a test, but a passing run prints them as
`[ramp-check] warn:` lines so findings above your policy stay visible. Set
`a11yConfig: { reportWarnings: "quiet" }` to keep them in annotations only.

## Patterns: dialogs, focus, announcements, form errors

Some checks need an action only a spec author knows. `ramp-check/patterns`
has four:

```js
import { dialogAudit, focusAfter, expectAnnouncement, formErrorAudit } from "ramp-check/patterns";

test("checkout dialog", async ({ page, a11y }) => {
  await page.goto("/cart");
  const result = await dialogAudit(page, () => page.getByRole("button", { name: "Checkout" }).click());
  await a11y.assert("checkout dialog", result.findings);
});
```

`dialogAudit` checks focus moves in, Tab stays in, Escape closes, focus
returns. `focusAfter` checks where focus lands after any action.
`expectAnnouncement` checks a live region received the text. `formErrorAudit`
checks errors are identified, described, and focused. See
[docs/patterns.md](docs/patterns.md), and [docs/recipes.md](docs/recipes.md)
for composing with a login harness and other common setups.

## Lint rules

```js
// eslint.config.js
import { rampCheck } from "ramp-check/eslint";
export default [...rampCheck({ viewTransitionsIn: ["src/router.js"] })];
```

Catches `behavior: "smooth"` and stray `startViewTransition()` calls, the two
motion mistakes CSS reduced-motion guards cannot fix.

## Choosing your conformance level

The default policy is WCAG AAA. Stepping down is one line:

```js
test.use({ a11yConfig: { policy: "wcag22-aa" } });
```

| Policy | Blocks | Warns |
| --- | --- | --- |
| `wcag-aaa` (default) | every WCAG 2.2 A, AA and AAA finding, and this tool's own checks | nothing |
| `wcag22-aa` | WCAG 2.2 A and AA | AAA findings, including the motion audit (2.3.3) |
| `wcag21-aa` | WCAG 2.1 A and AA | everything WCAG 2.2 added, and AAA |

Warnings are always reported. Per-check
overrides let you keep one thing stricter than the policy, for example
`checks: { motion: "block" }` under an AA policy.

In
practice, AAA with axe-core 4.13 means the 7:1 enhanced contrast rule, two
rarely-triggered rules, and this tool's motion audit becoming blocking.

Legal context: the DOJ's ADA Title II rule holds state and local governments
to WCAG 2.1 AA, with compliance dates in April 2026 for large entities and
April 2027 for the rest.

Details and the ADA references: [docs/conformance-level.md](docs/conformance-level.md).

## What each check enforces

| Check | Criterion | Level | What it catches |
| --- | --- | --- | --- |
| axe | per rule | per rule | everything axe-core 4.13 checks, tagged by criterion and level |
| motion: `reduced-motion-ignored` | 2.3.3 | AAA | finite animations and transitions still running under `prefers-reduced-motion: reduce`, including inside shadow roots |
| motion: `infinite-animation` | 2.2.2 | A | looping animations (spinners) not stopped under reduced motion |
| motion: `view-transition-animates` | 2.3.3 | AAA | `document.startViewTransition()` cross-fades, which the API does not skip under reduced motion and a `*` CSS rule cannot reach |
| reflow: `reflow-horizontal-scroll` | 1.4.10 | AA | horizontal scrolling at 320 px, naming the elements that stick out |
| keyboard: `keyboard-unreachable` | 2.1.1 | A | interactive elements (controls, `[role]` widgets, `[onclick]`) a full Tab traversal never reaches, following focus into shadow roots |
| keyboard: `keyboard-trap` | 2.1.2 | A | Tab stops moving focus (native date and time inputs get a repeat budget for their fields first) |
| keyboard: `positive-tabindex` | 2.4.3 | A | `tabindex` above zero overrides document order |
| keyboard: `focus-not-visible` | 2.4.7 | AA | no computed-style or pixel change when an element takes focus, or the element paints nothing while focused (clipped to nothing, 1×1, opacity 0, off-screen) |
| keyboard: `focus-indicator-thin` | 2.4.13 | AAA | the only indicator is an outline under 2 px (heuristic) |
| keyboard: `focus-obscured`, `focus-partially-obscured` | 2.4.11, 2.4.12 | AA, AAA | the focused element is behind a sticky header, banner or overlay |
| keyboard: `focus-changes-context` | 3.2.1 | A | receiving focus navigates the page |
| keyboard: `skip-link-broken` | 2.4.1 | A | a skip link whose activation goes nowhere (no "missing skip link" rule: axe's `bypass` covers it, and first-stop heuristics misread consent banners) |
| textSpacing: `text-spacing-clipped` | 1.4.12 | AA | text that a confirmed glyph-range crossing (or a new ellipsis) shows is cut once line height, letter, word and paragraph spacing are raised to the WCAG values; box surplus from decoration or padding, and by-design-hidden text, do not count (warns by default) |
| textResize: `text-resize-locked` | 1.4.4 | AA | text whose computed font size does not change when the default font size doubles — the font-size preference is ignored for it (px/pt-locked); full-page zoom still magnifies |
| readingLevel: `reading-level-advanced` | 3.1.5 | AAA | main text whose Automated Readability Index rounds above grade 9, the end of lower secondary education, after dropping headings, navigation, asides, controls, hidden text and mid-sentence capitalized words (the criterion's "proper names and titles"); English pages with at least 100 body words. A simpler supplemental version satisfies the criterion and a formula cannot see one, so this warns by default. See [docs/reading-level.md](docs/reading-level.md) |
| consistency: `duplicate-page-title`, `inconsistent-navigation` | 2.4.2, 3.2.3 | A, AA | runner only: titles shared across pages, primary navigation that differs between pages |

Every check has a seeded defect page under [fixtures/](fixtures/) and a spec
under [test/](test/) proving it fires.

Before a check earns adopter-facing trust it runs against a 100-origin
[web corpus](docs/test-corpus.md) and every finding class is manually
adjudicated; per-check records and validation status:
[docs/audit-status.md](docs/audit-status.md).

## Adopting with existing debt: the baseline

`npx ramp-check baseline` records every current failure with a 180-day
expiry. Later runs fail only on new findings and report how much debt
remains. Expired entries fail by name until fixed or consciously renewed.
See [docs/baseline.md](docs/baseline.md).

## Consistency across pages

The runner also checks what single-page tools cannot: every page title is
distinct (2.4.2), and the primary navigation's accessible structure is the
same on every page within a matrix cell (3.2.3).

The runner prefers a single navigation landmark named Main, Primary, Global,
Site or Sitewide (optionally followed by Navigation or Menu). It then tries
a single menu in the banner, then a single menu outside main content,
articles, sidebars and footers. Ambiguous or missing menus are skipped.
Set `consistency: { nav: "#site-links" }` to choose a menu explicitly.
Programmatic callers can use `await primaryNavigationSnapshot(page)` for
the same selection logic. It returns a snapshot or `null`.

## Exceptions: the allowlist

Every exception is an entry with a rule, a
target, a reason, and an expiry date. An expired entry fails the run by
name until removed.

```json
[
  {
    "rule": "color-contrast-enhanced",
    "target": "p.muted",
    "reason": "Secondary text tokens are being raised to 7:1 in the design system refresh.",
    "expires": "2027-03-31"
  }
]
```

```js
test.use({ a11yConfig: { allowlist: "./a11y-allowlist.json" } });
```

See [docs/allowlist.md](docs/allowlist.md).

## Using the checks directly

Every check is a plain function that takes a Playwright `page` at the state
to test and returns findings.

```js
import { axeScan, motionAudit, reflowCheck, runChecks, failures } from "ramp-check";
import { expectClean } from "ramp-check/test";

const { findings } = await motionAudit(page);          // needs reducedMotion: "reduce"
const result = await runChecks(page, { policy: "wcag22-aa" }, { reducedMotion: true });
expectClean(result, "checkout");                       // or: expect(failures(result)).toEqual([])
```

`failures(result)` returns one line per blocking finding and per expired
allowlist entry; empty means clean. `expectClean` wraps it in a Playwright
assertion.

The motion audit only sees animations still running when it is called, so
call it right after the action you want to audit. View transitions are the
exception: the fixtures install a page init script that records every
`startViewTransition` call regardless of timing.

## What this does not catch

Automated tools find a fraction of accessibility problems. This tool
covers axe's share plus motion, reflow, reading level, and keyboard
reachability and focus visibility. The reading level check scores a formula,
not comprehension, and cannot see a plain-language summary that would satisfy
3.1.5. It does not test screen-reader output, content quality, timing,
arrow-key or Enter/Space operation of custom widgets, or whether a flow makes
sense. The keyboard audit's blind spots are listed in
[docs/keyboard-limitations.md](docs/keyboard-limitations.md). Most government accessibility standards require manual
testing and testing with people with disabilities as well; a green run here
is a prerequisite, not compliance.

## Roadmap

| Phase | Deliverable |
| --- | --- |
| 0 | axe, motion, reflow, allowlist, policy, fixtures, `a11yMatrix` |
| 1 | keyboard audit: reachability, visible focus, not obscured, no trap, skip link |
| 2 | config-driven runner and CLI for teams without specs; JSON and Markdown reports; baseline ratchet; site consistency |
| 3 | GitHub Action with PR comment |
| 4 (now) | 0.1.0 published; 1.0 after the Action is seen on a real PR and an outside team adopts in under ten minutes |
| 5 | text spacing check; patterns module; ESLint preset; recipes (built; shipping with 0.1.0) |
| later | opt-in keyboard extensions listed in [docs/keyboard-limitations.md](docs/keyboard-limitations.md) |

## Requirements

Node 22+, Playwright 1.50+, Chromium. Runtime dependencies are
`@playwright/test` (peer) and `@axe-core/playwright` only.

## Contributing

```sh
npm install
npx playwright install chromium
npm test
npm run typecheck
```

A check without a seeded defect page in `fixtures/` and a spec in `test/` is
not done.

## License

MIT

## Screenshot-first HTML reports

Add the optional reporter alongside your existing Playwright reporters:

```js
export default {
  reporter: [
    ["list"],
    ["ramp-check/reporter", { outputFolder: "ramp-check-report" }],
  ],
};
```

Use `test` from `ramp-check/test` and `a11y.check()` (or `a11y.assert()`) to
attach scan results. After testing, open `ramp-check-report/index.html` directly,
or run `npx playwright show-report ramp-check-report`. The reporter writes on
passing and failing runs and does not change test outcomes. It does not open a
browser automatically. `outputFolder` resolves relative to the process working
directory and defaults to `ramp-check-report`; ignore that folder in Git.

CLI runs also write `index.html` beside the JSON and Markdown reports, using the
same renderer. `--no-report` disables all report files.

Screenshots come first, with a compact coverage summary underneath. Green checks
mean no findings in a check category; warnings show their WCAG level and why they
are warnings under the effective settings. Readability skipped for short, absent,
or non-English text is shown neutrally as **Not measured**, never a green pass.
Measured readability includes the estimated ARI grade in the details. Coverage
counts categories, not individual axe rules; the description of axe coverage is
not a claim that every possible rule applied to the page. Unused-exception notes
appear last. Expired exceptions remain failures.

The report is a self-contained HTML file with embedded screenshots and scan data.
It contains the tested page's text, selectors, and screenshots: treat generated
reports as test artifacts and review them before sharing publicly.
