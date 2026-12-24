import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  type ApprovalAnswer,
  acceptanceMessage,
  activeSteps,
  type CodePlace,
  type PlanTrace,
  type RepositoryView,
} from "@planner/schema";
import { eq } from "drizzle-orm";
import { stringify } from "yaml";
import { type Actor, change } from "./audit.ts";
import type { Database } from "./database.ts";
import { listTerms } from "./glossary.ts";
import { approvedRevision, approveRevision, getRevision } from "./plans.ts";
import { conflict, forbidden, notFound, Problem } from "./problem.ts";
import { getProject } from "./projects.ts";
import { findPlan } from "./removal.ts";
import type { Signer } from "./signing.ts";
import { repositories, signingKeys } from "./tables.ts";
import { PROJECT_FILE, readProjectFile, readReports } from "./trace/check.ts";
import {
  isReserved,
  keyName,
  keyPath,
  type Reader,
  readAccepted,
  readerOf,
  readPlanFile,
  writeAccepted,
  writeGlossary,
  writeKey,
  writePlan,
} from "./trace/files.ts";
import { visibilityOf } from "./trace/git.ts";
import { type Reference, scanReferences } from "./trace/scan.ts";
import { isAcceptance, stepReports } from "./trace/states.ts";

// trace.EXPORT.1
/** Remembers where the repository of a project is on this computer. */
export function connectFolder(
  db: Database,
  actor: Actor,
  projectId: string,
  folder: string,
) {
  return change(db, actor, async (tx) => {
    await getProject(tx, projectId);
    await tx
      .insert(repositories)
      .values({ projectId, folder })
      .onConflictDoUpdate({ target: repositories.projectId, set: { folder } });
    return {
      result: { id: projectId, folder },
      event: {
        action: "project.connect",
        subjectId: projectId,
        projectId,
        detail: { folder },
      },
    };
  });
}

async function folderOf(db: Database, projectId: string) {
  const [found] = await db
    .select({ folder: repositories.folder })
    .from(repositories)
    .where(eq(repositories.projectId, projectId));
  return found?.folder ?? null;
}

/** Makes sure the folder still holds this project, before using it. */
async function openFolder(db: Database, projectId: string) {
  const folder = await folderOf(db, projectId);
  if (!folder) return null;
  const settings = await readProjectFile(readerOf(folder)).catch(() => null);
  if (settings?.project !== projectId) {
    throw conflict(
      `${folder} no longer has the ${PROJECT_FILE} of this project. If the repository was moved, run "planner init" in it again.`,
    );
  }
  return { folder, settings };
}

/** Where approving will write, and whether strangers could read it there. */
export async function describeRepository(
  db: Database,
  planId: string,
): Promise<RepositoryView> {
  const folder = await folderOf(db, (await findPlan(db, planId)).projectId);
  return {
    folder,
    visibility: folder ? await visibilityOf(folder) : "local",
  };
}

/** Writes the approved plan and the glossary into the repository. */
export async function savePlan(db: Database, planId: string) {
  const { projectId, feature } = await findPlan(db, planId);
  const at = await openFolder(db, projectId);
  if (!at) return null;
  const approved = await approvedRevision(db, planId);
  if (!approved) throw conflict("This plan has no approved revision yet.");
  if (isReserved(feature)) {
    throw conflict(
      `A file cannot be called "${feature}", so it was not saved.`,
    );
  }
  const files = await writePlan(at.folder, approved);
  files.push(await writeGlossary(at.folder, await listTerms(db, projectId)));
  return { folder: at.folder, files, revision: approved.revision };
}

/** Approves a revision, then saves it. A failed save does not undo it. */
export async function approveAndSave(
  db: Database,
  actor: Actor,
  signer: Signer,
  revisionId: string,
): Promise<ApprovalAnswer> {
  const { id } = await approveRevision(db, actor, signer, revisionId);
  try {
    const { planId } = await getRevision(db, revisionId);
    const saved = await savePlan(db, planId);
    return { id, files: saved?.files ?? [], problem: null };
  } catch (error) {
    if (!(error instanceof Problem)) console.error(error);
    return { id, files: [], problem: (error as Error).message };
  }
}

export function exportPlan(db: Database, actor: Actor, planId: string) {
  return change(db, actor, async (tx) => {
    const { projectId } = await findPlan(tx, planId);
    const saved = await savePlan(tx, planId);
    if (!saved) {
      throw conflict(
        'No repository is connected to this project. Run "planner init" in it.',
      );
    }
    return {
      result: saved,
      event: {
        action: "plan.export",
        subjectId: planId,
        projectId,
        planId,
        detail: { revision: saved.revision },
      },
    };
  });
}

/** The keys this computer knows. A key that is only in a file is not trusted. */
async function knownKeys(db: Database): Promise<Reader> {
  const rows = await db.select().from(signingKeys);
  const files = new Map(
    rows.map(({ personId, publicKey }) => [
      keyPath(keyName(publicKey)),
      stringify({
        format: "planner-key",
        version: 1,
        approver: personId,
        publicKey,
      }),
    ]),
  );
  return async (path) => files.get(path) ?? null;
}

const MOST_LINES = 40;

async function placeOf(
  folder: string,
  { path, line, kind, block }: Reference,
): Promise<CodePlace> {
  const text = await readFile(join(folder, path), "utf8").catch(() => "");
  const lines = text.split(/\r?\n/);
  const [from, to] = block?.lines ?? [line, line];
  const shown = lines.slice(from - 1, Math.min(to, from - 1 + MOST_LINES));
  if (to - from >= MOST_LINES) shown.push("...");
  return { path, line, kind, code: shown.join("\n") };
}

async function readTrace(db: Database, planId: string) {
  const { projectId, feature } = await findPlan(db, planId);
  const approved = await approvedRevision(db, planId);
  const at = await openFolder(db, projectId);
  if (!approved || !at) return { approved, at, reports: [] };
  const reader = readerOf(at.folder);
  const [references, { tests }, all, keys] = await Promise.all([
    scanReferences(at.folder, [feature]),
    readReports(at.folder, at.settings.testReports),
    readAccepted(reader, feature),
    knownKeys(db),
  ]);
  const valid = await Promise.all(
    all.map((one) => isAcceptance(approved.plan, one, keys)),
  );
  const accepted = all.filter((_, index) => valid[index]);
  const reports = stepReports(approved.plan, references, tests, accepted);
  return { approved, at, reports };
}

// trace.VIEW.1
/** How far each step of the approved plan is, read from the code. */
export async function tracePlan(
  db: Database,
  planId: string,
): Promise<PlanTrace> {
  const { projectId, feature } = await findPlan(db, planId);
  const none = { revision: null, saved: false, steps: {} };
  try {
    const { approved, at, reports } = await readTrace(db, planId);
    const folder = at?.folder ?? null;
    if (!approved || !folder) return { ...none, folder, problem: null };
    const file = await readPlanFile(readerOf(folder), feature).catch(
      () => null,
    );
    const steps = await Promise.all(
      reports.map(async ({ id, state, fingerprints, references, ...step }) => [
        id,
        {
          state,
          fingerprints,
          canAccept: step.hasCode && state !== "accepted",
          places: await Promise.all(
            references.map((reference) => placeOf(folder, reference)),
          ),
          tests: step.tests.map(({ name, outcome }) => ({ name, outcome })),
        },
      ]),
    );
    return {
      folder,
      revision: approved.revision,
      saved: file?.contentHash === approved.contentHash,
      steps: Object.fromEntries(steps),
      problem: null,
    };
  } catch (error) {
    const folder = await folderOf(db, projectId);
    return { ...none, folder, problem: (error as Error).message };
  }
}

// One at a time, because each one reads the file and writes it again.
let accepting: Promise<unknown> = Promise.resolve();

// trace.ACCEPT.1
/** Signs that the code a person has seen does what the step says. */
export function acceptStep(
  db: Database,
  actor: Actor,
  signer: Signer,
  planId: string,
  { step, fingerprints }: { step: string; fingerprints: string[] },
) {
  // auth.AGENT.2: checked here too, so no other way in can skip it.
  if (actor.kind !== "person") {
    throw forbidden("Only a person can accept a step.");
  }
  const work = async () => {
    const { projectId, feature } = await findPlan(db, planId);
    const { approved, at, reports } = await readTrace(db, planId);
    if (!approved || !at) {
      throw conflict("This needs an approved plan and a connected repository.");
    }
    const known = activeSteps(approved.plan).find(({ id }) => id === step);
    const report = reports.find(({ id }) => id === step);
    if (!known || !report) throw notFound("step");
    if (!report.hasCode) {
      throw new Problem(400, {
        code: "invalid",
        message: "There is no code for this step yet, so nothing to accept.",
      });
    }
    if (report.fingerprints.join() !== fingerprints.join()) {
      throw conflict(
        "The code changed after you opened it. Look at it again before you accept it.",
      );
    }
    const saved = await readAccepted(readerOf(at.folder), feature);
    return change(db, actor, async () => {
      const what = {
        text: known.text,
        fingerprints,
        approver: actor.id,
        acceptedAt: new Date().toISOString(),
      };
      const message = acceptanceMessage({
        ...what,
        project: projectId,
        feature,
        step,
      });
      await writeKey(at.folder, {
        approver: actor.id,
        publicKey: signer.publicKey,
      });
      await writeAccepted(at.folder, feature, [
        // Also those of keys this computer does not know, which stay as they are.
        ...saved.filter(({ id }) => id !== step),
        {
          id: step,
          ...what,
          key: keyName(signer.publicKey),
          signature: signer.sign(message),
        },
      ]);
      return {
        result: { step },
        event: {
          action: "step.accept",
          subjectId: planId,
          projectId,
          planId,
          detail: { step, fingerprints },
        },
      };
    });
  };
  const done = accepting.then(work);
  accepting = done.catch(() => {});
  return done;
}
