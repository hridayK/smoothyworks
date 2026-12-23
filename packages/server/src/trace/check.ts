import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { PRODUCT_NAME, type StepState } from "@planner/schema";
import {
  acceptedPath,
  PLANS_FOLDER,
  planPath,
  planProblem,
  type Reader,
  readAccepted,
  readerOf,
  readPlanFile,
  type SavedPlan,
} from "./files.ts";
import { git } from "./git.ts";
import { readReport, type TestResult } from "./junit.ts";
import { scanReferences } from "./scan.ts";
import { isAcceptance, type StepReport, stepReports } from "./states.ts";

export type Finding = {
  level: "error" | "warning";
  feature: string;
  message: string;
  place?: { path: string; line: number };
};
export type CheckResult = {
  features: { feature: string; title: string; steps: StepReport[] }[];
  findings: Finding[];
  /** Whether there were test reports to read. */
  hasReport: boolean;
};
export type CheckOptions = {
  /** JUnit reports, in place of the ones named in the project file. */
  reports?: string[];
  /** A commit whose keys are trusted, in place of the ones in the folder. */
  trust?: string;
};

export const PROJECT_FILE = `${PRODUCT_NAME}.json`;

/** What the project file says, which is committed with the code. */
export async function readProjectFile(reader: Reader) {
  const text = await reader(PROJECT_FILE);
  if (text === null) return null;
  let data: { project?: unknown; testReports?: unknown };
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`${PROJECT_FILE} is not valid JSON.`);
  }
  const reports = data.testReports ?? [];
  if (
    !Array.isArray(reports) ||
    !reports.every((path) => typeof path === "string")
  ) {
    throw new Error(
      `"testReports" in ${PROJECT_FILE} must be a list of paths.`,
    );
  }
  return {
    project: typeof data.project === "string" ? data.project : null,
    testReports: reports as string[],
  };
}

/** Reads the reports that are there. A missing one means no tests ran yet. */
export async function readReports(root: string, paths: string[]) {
  const tests: TestResult[] = [];
  let found = 0;
  for (const path of paths) {
    let text: string;
    try {
      text = await readFile(resolve(root, path), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
      throw error;
    }
    found += 1;
    tests.push(...readReport(text));
  }
  return { tests, hasReport: found > 0 };
}

const commitReader =
  (root: string, commit: string): Reader =>
  (path) =>
    git(root, "show", `${commit}:${path}`);

/** The features with a plan, from the names of their files. */
const featuresIn = (names: string[]) =>
  names
    .filter((name) => /^[a-z][a-z0-9-]*\.yaml$/.test(name))
    .map((name) => name.slice(0, -".yaml".length))
    .filter((feature) => feature !== "glossary")
    .sort();

const signedAt = ({ approvals }: SavedPlan) =>
  approvals.map(({ approvedAt }) => approvedAt).sort()[0] ?? "";

// trace.CHECK.1
/** Compares the code with the approved plans, using only the repository. */
export async function checkRepository(
  root: string,
  { reports, trust }: CheckOptions = {},
): Promise<CheckResult> {
  const findings: Finding[] = [];
  const here = readerOf(root);
  let trusted = here;
  if (trust !== undefined) {
    const commit = await git(
      root,
      "rev-parse",
      "--verify",
      `${trust}^{commit}`,
    );
    if (!commit) throw new Error(`The commit "${trust}" was not found.`);
    trusted = commitReader(root, commit);
  }
  const settings = await readProjectFile(here);
  // The project is trusted like the keys, so a plan of another project that
  // was signed with the same key does not count.
  const project = ((await readProjectFile(trusted)) ?? settings)?.project;
  const { tests, hasReport } = await readReports(
    root,
    reports ?? settings?.testReports ?? [],
  );
  if (reports && !hasReport) {
    throw new Error(`No test report was found at ${reports.join(", ")}.`);
  }

  const features = featuresIn(
    await readdir(join(root, PLANS_FOLDER)).catch(() => []),
  );
  const references = features.length
    ? await scanReferences(root, features)
    : [];
  const result: CheckResult = { features: [], findings, hasReport };

  for (const feature of features) {
    const report = (
      level: Finding["level"],
      message: string,
      place?: Finding["place"],
    ) => findings.push({ level, feature, message, ...(place && { place }) });
    let saved: SavedPlan | null;
    try {
      saved = await readPlanFile(here, feature);
    } catch (error) {
      report("error", (error as Error).message);
      continue;
    }
    if (!saved) continue;
    const { plan } = saved;
    if (plan.feature !== feature) {
      report(
        "error",
        `${planPath(feature)} holds the plan of "${plan.feature}".`,
      );
      continue;
    }
    if (project && plan.project !== project) {
      report("error", "The plan belongs to another project.");
    }
    const problem = await planProblem(saved, trusted);
    if (problem) report("error", problem);
    if (trust !== undefined) {
      const before = await readPlanFile(trusted, feature).catch(() => null);
      if (before && signedAt(before) > signedAt(saved)) {
        report(
          "error",
          `This is an older plan than the one on the main branch, revision ${before.revision}.`,
        );
      }
    }

    const mine = references.filter(({ id }) => id.startsWith(`${feature}.`));
    let accepted = await readAccepted(here, feature).catch((error: Error) => {
      report("error", error.message);
      return [];
    });
    const valid = await Promise.all(
      accepted.map((one) => isAcceptance(plan, one, trusted)),
    );
    accepted = accepted.filter((one, index) => {
      if (valid[index]) return true;
      report(
        "error",
        `${acceptedPath(feature)} has no valid signature for ${one.id}.`,
      );
      return false;
    });
    const steps = stepReports(plan, mine, tests, accepted);
    result.features.push({ feature, title: plan.title, steps });

    for (const step of steps) {
      const first = step.references.find(({ kind }) => kind === "comment");
      if (step.state === "planned") {
        report("error", `${step.id} is missing in the code: ${step.text}`);
      } else if (step.state === "needs-review") {
        report("warning", `${step.id} changed after it was accepted.`, first);
      } else if (step.state === "tagged") {
        report("warning", `${step.id} ${whyTagged(step, hasReport)}`, first);
      }
    }
    for (const reference of mine) {
      const known = plan.steps.find((step) => step.id === reference.id);
      if (known && !known.retired) continue;
      const why = known ? "was removed from the plan" : "is not in the plan";
      report("error", `${reference.id} ${why}.`, reference);
    }
  }

  if (trust !== undefined) {
    const listed = await git(
      root,
      "ls-tree",
      "--name-only",
      `${trust}:${PLANS_FOLDER}`,
    );
    for (const feature of featuresIn(listed?.split("\n") ?? [])) {
      if (features.includes(feature)) continue;
      findings.push({
        level: "warning",
        feature,
        message: "The plan is on the main branch, but was removed here.",
      });
    }
  }
  return result;
}

function whyTagged(step: StepReport, hasReport: boolean): string {
  if (!step.hasCode) return "is only a name so far, with no code in it.";
  if (!hasReport) return "has code, but there is no test report.";
  return step.tests.some(({ outcome }) => outcome === "failed")
    ? "has a test that fails."
    : "has code, but no passing test names it.";
}

export const STATE_LABELS: Record<StepState, string> = {
  planned: "Missing",
  tagged: "Tagged",
  tested: "Tested",
  accepted: "Accepted",
  "needs-review": "Needs review",
};

/** What the check found, for a terminal. */
export function asText({ features, findings }: CheckResult): string[] {
  if (features.length === 0 && findings.length === 0) {
    return [`There are no plans in ${PLANS_FOLDER} yet, so nothing to check.`];
  }
  const lines = features.map(({ feature, steps }) => {
    const counts = Object.entries(STATE_LABELS)
      .map(([state, label]) => ({
        label,
        count: steps.filter((step) => step.state === state).length,
      }))
      .filter(({ count }) => count > 0)
      .map(({ label, count }) => `${label.toLowerCase()} ${count}`);
    return `${feature}: ${counts.join(", ") || "no steps"}`;
  });
  for (const { level, feature, message, place } of findings) {
    const at = place ? ` (${place.path}:${place.line})` : "";
    lines.push(
      `${level === "error" ? "ERROR  " : "WARNING"} ${feature}: ${message}${at}`,
    );
  }
  return lines;
}

/** Words from a plan, which must not turn into a table or a link. */
const plain = (text: string) =>
  text
    .replace(/[\\`*_{}[\]()#+!|<>~&@:]/g, (sign) => `&#${sign.charCodeAt(0)};`)
    .replace(/\s+/g, " ");

// trace.CHECK.2
/** The same as a Markdown page, with links to the code. */
export function asMarkdown(
  { features, findings }: CheckResult,
  /** Where the files can be read, such as "https://host/repo/blob/commit". */
  codeAt: string | null,
): string {
  const linkTo = ({ path, line }: { path: string; line: number }) =>
    codeAt
      ? `[${plain(path)}:${line}](${codeAt}/${path.split("/").map(encodeURIComponent).join("/")}#L${line})`
      : `${plain(path)}:${line}`;
  const parts = ["## Plan check"];
  if (features.length === 0 && findings.length === 0) {
    parts.push("There are no plans yet.");
  }
  const problems = findings.map(
    ({ level, feature, message, place }) =>
      `- **${level === "error" ? "Error" : "Warning"}** in ${plain(feature)}: ${plain(message)}${place ? ` ${linkTo(place)}` : ""}`,
  );
  if (problems.length > 0) parts.push(problems.join("\n"));
  for (const { title, feature, steps } of features) {
    parts.push(
      `### ${plain(title)} (${plain(feature)})`,
      [
        "| Step | State | What it says | Code |",
        "| --- | --- | --- | --- |",
        ...steps.map(
          (step) =>
            `| ${plain(step.id)} | ${STATE_LABELS[step.state]} | ${plain(step.text)} | ${step.references.map(linkTo).join("<br>")} |`,
        ),
      ].join("\n"),
    );
  }
  return `${parts.join("\n\n")}\n`;
}
