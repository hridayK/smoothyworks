import {
  acceptanceMessage,
  activeSteps,
  type Plan,
  type StepState,
  verifySignature,
} from "@planner/schema";
import { type Acceptance, keyName, type Reader, readKey } from "./files.ts";
import type { TestResult } from "./junit.ts";
import type { Reference } from "./scan.ts";

export type StepReport = {
  id: string;
  text: string;
  state: StepState;
  references: Reference[];
  tests: TestResult[];
  fingerprints: string[];
  /** Whether there is code for it that is more than an empty function. */
  hasCode: boolean;
};

/** Comments outside of tests, which say where a step is built. */
const isCode = (reference: Reference) =>
  reference.kind === "comment" && !reference.isTest;

export const fingerprintsOf = (references: Reference[]) =>
  references
    .filter(isCode)
    .map(({ block }) => block?.fingerprint ?? "")
    .filter(Boolean)
    .sort();

// trace.STATE.1
/** Works out how far each step of a plan is. */
export function stepReports(
  plan: Plan,
  references: Reference[],
  tests: TestResult[],
  accepted: Acceptance[],
): StepReport[] {
  return activeSteps(plan).map(({ id, text }) => {
    const mine = references.filter((reference) => reference.id === id);
    const results = tests.filter((test) => test.ids.includes(id));
    const fingerprints = fingerprintsOf(mine);
    const tagged = mine.some(isCode);
    const hasCode = mine.some(
      (reference) => isCode(reference) && reference.block?.empty === false,
    );
    const passes =
      results.some(({ outcome }) => outcome === "passed") &&
      !results.some(({ outcome }) => outcome === "failed");
    const acceptance = accepted.find((one) => one.id === id);
    let state: StepState = "planned";
    if (tagged) state = hasCode && passes ? "tested" : "tagged";
    if (tagged && acceptance) {
      // New words in the plan need a new look, just like new code.
      const same =
        acceptance.text === text &&
        acceptance.fingerprints.join() === fingerprints.join();
      state = same ? "accepted" : "needs-review";
    }
    return {
      id,
      text,
      state,
      references: mine,
      tests: results,
      fingerprints,
      hasCode,
    };
  });
}

/** Whether a person really accepted this step, with a key that is trusted. */
export async function isAcceptance(
  plan: Pick<Plan, "project" | "feature">,
  acceptance: Acceptance,
  keys: Reader,
): Promise<boolean> {
  const key = await readKey(keys, acceptance.key);
  if (!key || key.approver !== acceptance.approver) return false;
  if (keyName(key.publicKey) !== acceptance.key) return false;
  const { id, text, fingerprints, approver, acceptedAt } = acceptance;
  const message = acceptanceMessage({
    project: plan.project,
    feature: plan.feature,
    step: id,
    text,
    fingerprints,
    approver,
    acceptedAt,
  });
  return verifySignature(message, acceptance.signature, key.publicKey);
}
