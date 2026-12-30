// @ts-check
import { test, expect } from "@playwright/test";
import { siteConsistency, primaryNavigationSnapshot } from "../src/index.js";

test.describe("site consistency", () => {
  test("duplicate titles and a navigation outlier, within a cell", () => {
    const findings = siteConsistency([
      { path: "/", cell: "light", title: "Home", nav: "- link Home\n- link Services" },
      { path: "/services", cell: "light", title: "Services", nav: "- link Home\n- link Services" },
      { path: "/contact", cell: "light", title: "Services", nav: "- link Home\n- link Contact" },
      { path: "/", cell: "dark", title: "Home", nav: "- link Home\n- link Services" },
    ]);
    expect(findings.map((f) => `${f.rule} ${f.target}`).sort()).toEqual([
      "duplicate-page-title /contact",
      "duplicate-page-title /services",
      "inconsistent-navigation /contact",
    ]);
    expect(findings.find((f) => f.rule === "duplicate-page-title")?.wcag).toEqual({ criterion: "2.4.2", level: "A", version: "2.0" });
    expect(findings.find((f) => f.rule === "inconsistent-navigation")?.wcag).toEqual({ criterion: "3.2.3", level: "AA", version: "2.0" });
  });

  test("pages without navigation are left out of the comparison", () => {
    expect(siteConsistency([
      { path: "/a", cell: "", title: "A", nav: null },
      { path: "/b", cell: "", title: "B", nav: "- link Home" },
    ])).toEqual([]);
  });
});

test("markdown report neutralises HTML and pipes from page content", async () => {
  const { markdownReport } = await import("../src/cli/report-markdown.js");
  const md = markdownReport({
    generated: "", policy: "wcag-aaa", baseURL: "", states: [], consistency: [], warnings: [], allowlisted: [], baselined: [],
    expiredAllowlist: [], expiredBaseline: [], staleBaseline: [], expiringSoon: [], errors: [], ok: false, baselineWritten: null,
    failing: [{ page: "/x", cell: "", finding: { check: "consistency", rule: "duplicate-page-title", target: "/x", message: 'title "<img src=x onerror=alert(1)> | b" is shared', wcag: { criterion: "2.4.2", level: "A", version: "2.0" } } }],
  });
  expect(md).not.toContain("<img");
  expect(md).toContain("&lt;img src=x onerror=alert(1)&gt; \\| b");
});

test("in-page source menus are local unless explicitly selected", async ({ page }) => {
  await page.setContent('<main><nav aria-label="Sources"><a href="#a">Local</a></nav></main>');
  expect(await primaryNavigationSnapshot(page)).toBeNull();
  expect(await primaryNavigationSnapshot(page, "main nav")).toContain("Local");
});

test("a named site menu takes priority and reordering is still caught", async ({ page }) => {
  const pages = [];
  for (const [path, links] of [["A", "First Second"], ["B", "Second First"]]) {
    await page.setContent('<header><nav>Utility</nav></header><div role="navigation" aria-labelledby="name">' +
      '<span id="name">Primary</span>' +
      links.split(" ").map((l) => '<a href="/' + l + '">' + l + '</a>').join("") + '</div>');
    const nav = await primaryNavigationSnapshot(page);
    expect(nav).toContain("First");
    pages.push({ path, title: path, cell: "light", nav });
  }
  expect(siteConsistency(pages).map((f) => f.rule)).toEqual(["inconsistent-navigation"]);
});

test("prefer the banner to secondary links and skip ambiguous menus", async ({ page }) => {
  await page.setContent('<nav>Extra</nav><header><nav>Site</nav></header>');
  expect(await primaryNavigationSnapshot(page)).toContain("Site");
  await page.setContent('<nav>Extra</nav><nav>More</nav>');
  expect(await primaryNavigationSnapshot(page)).toBeNull();
});
