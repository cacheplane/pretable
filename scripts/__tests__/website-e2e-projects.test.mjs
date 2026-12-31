import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { parse } from "yaml";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/** Every website e2e test Playwright would run, as `{ project, file, title }`. */
function plannedTests() {
  const env = { ...process.env };
  delete env.PRETABLE_FIREFOX_ALL;
  const report = JSON.parse(
    execFileSync(
      join(repoRoot, "node_modules/.bin/playwright"),
      ["test", "--list", "--reporter=json"],
      {
        cwd: join(repoRoot, "apps/website"),
        encoding: "utf8",
        env,
        maxBuffer: 64 * 1024 * 1024,
      },
    ),
  );
  const planned = [];
  const visit = (suite) => {
    for (const spec of suite.specs ?? [])
      for (const { projectName } of spec.tests)
        planned.push({
          project: projectName,
          file: spec.file,
          title: spec.title,
        });
    (suite.suites ?? []).forEach(visit);
  };
  report.suites.forEach(visit);
  return planned;
}

const planned = plannedTests();
const inProject = (name) => planned.filter(({ project }) => project === name);

// A project whose filter matches nothing runs nothing, and Playwright still
// exits 0 because the other projects ran.
test("Firefox runs clipboard, editing and keyboard tests, and only a few", () => {
  const firefox = inProject("firefox");
  for (const [area, file] of [
    ["clipboard", /clipboard|paste/],
    ["editing", /edit/],
    ["keyboard", /keyboard|tab/],
  ])
    assert.ok(
      firefox.some((entry) => file.test(entry.file)),
      `no ${area} test has @firefox in its title`,
    );
  assert.ok(
    firefox.length <= inProject("chromium").length / 5,
    `${firefox.length} Firefox tests is no longer a small subset`,
  );
});

test("Chromium and WebKit run every test", () => {
  const titles = (name) =>
    inProject(name)
      .map(({ file, title }) => `${file} ${title}`)
      .sort();
  const all = [
    ...new Set(planned.map(({ file, title }) => `${file} ${title}`)),
  ];
  assert.ok(all.length > 0);
  assert.deepEqual([...new Set(titles("chromium"))], all.sort());
  assert.deepEqual(titles("webkit"), titles("chromium"));
});

test("every CI job that runs the whole suite installs every browser it uses", () => {
  const { jobs } = parse(
    readFileSync(join(repoRoot, ".github/workflows/ci.yml"), "utf8"),
  );
  const projects = [...new Set(planned.map(({ project }) => project))].sort();
  const smokeJobs = Object.entries(jobs).filter(([, { steps = [] }]) =>
    steps.some(
      ({ run }) => run === "pnpm --filter @pretable/app-website smoke",
    ),
  );
  assert.deepEqual(smokeJobs.map(([name]) => name).sort(), [
    "deploy-prod",
    "smoke-preview",
  ]);
  for (const [name, { steps }] of smokeJobs) {
    const install = steps.find(({ run }) =>
      run?.startsWith("pnpm exec playwright install --with-deps "),
    );
    assert.ok(install, `${name} installs no browsers`);
    assert.deepEqual(
      install.run.split(" ").slice(5).sort(),
      projects,
      `${name} must install the browser of every project`,
    );
  }
});
