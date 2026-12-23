import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  type Approval,
  contentHash,
  type GlossaryTerm,
  type Plan,
  planSchema,
  verifyApproval,
} from "@planner/schema";
import { parse, stringify } from "yaml";
import { z } from "zod";

export const PLANS_FOLDER = ".plans";

const RESERVED = /^(glossary|con|prn|aux|nul|com[0-9]|lpt[0-9])$/;

/** Names that would clash with another file, or that Windows refuses. */
export const isReserved = (feature: string) => RESERVED.test(feature);

export const planPath = (feature: string) => `${PLANS_FOLDER}/${feature}.yaml`;
export const acceptedPath = (feature: string) =>
  `${PLANS_FOLDER}/${feature}.accepted.yaml`;
export const GLOSSARY_PATH = `${PLANS_FOLDER}/glossary.yaml`;

/** A short name for a public key, which is the same on every computer. */
export const keyName = (publicKey: string) =>
  createHash("sha256").update(publicKey, "base64").digest("hex").slice(0, 16);
export const keyPath = (name: string) => `${PLANS_FOLDER}/keys/${name}.yaml`;

const signatureShape = {
  key: z.string().regex(/^[0-9a-f]{16}$/),
  signature: z.string(),
};
const planFileSchema = z.object({
  format: z.literal("planner-plan"),
  version: z.literal(1),
  revision: z.int().positive(),
  contentHash: z.string(),
  approvals: z.array(
    z.object({
      approver: z.string(),
      approvedAt: z.string(),
      ...signatureShape,
    }),
  ),
  plan: planSchema,
});
export type SavedPlan = z.infer<typeof planFileSchema>;

const keySchema = z.object({
  format: z.literal("planner-key"),
  version: z.literal(1),
  approver: z.string(),
  publicKey: z.string(),
});
export type SavedKey = { approver: string; publicKey: string };

const acceptedSchema = z.object({
  format: z.literal("planner-accepted"),
  version: z.literal(1),
  steps: z.array(
    z.object({
      id: z.string(),
      text: z.string(),
      fingerprints: z.array(z.string()),
      approver: z.string(),
      acceptedAt: z.string(),
      ...signatureShape,
    }),
  ),
});
export type Acceptance = z.infer<typeof acceptedSchema>["steps"][number];

/** Reads a file of a repository, from the folder or from a commit. */
export type Reader = (path: string) => Promise<string | null>;

export const readerOf =
  (root: string): Reader =>
  async (path) => {
    try {
      return await readFile(join(root, path), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  };

function read<T>(path: string, text: string, schema: z.ZodType<T>): T {
  let data: unknown;
  try {
    data = parse(text);
  } catch {
    throw new Error(`${path} is not valid YAML.`);
  }
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  throw new Error(`${path}: ${issue?.path.join(".")}: ${issue?.message}`);
}

const orNull = async <T>(
  reader: Reader,
  path: string,
  schema: z.ZodType<T>,
) => {
  const text = await reader(path);
  return text === null ? null : read(path, text, schema);
};

export const readPlanFile = (reader: Reader, feature: string) =>
  orNull(reader, planPath(feature), planFileSchema);
export const readKey = (reader: Reader, name: string) =>
  orNull(reader, keyPath(name), keySchema);
export const readAccepted = async (reader: Reader, feature: string) =>
  (await orNull(reader, acceptedPath(feature), acceptedSchema))?.steps ?? [];

/** Replaces a file in one go, so a crash cannot leave half of it. */
async function write(root: string, path: string, note: string, data: unknown) {
  const file = join(root, path);
  const text = `# ${note}\n${stringify(data, { lineWidth: 0 })}`;
  await mkdir(dirname(file), { recursive: true });
  const partial = `${file}.${crypto.randomUUID()}.tmp`;
  try {
    await writeFile(partial, text);
    await rename(partial, file);
  } finally {
    await rm(partial, { force: true });
  }
  return path;
}

const SIGNED =
  "Written by planner and signed. Changing it breaks the signature.";

export type SignedApproval = Omit<
  Approval,
  "project" | "feature" | "contentHash"
> & { signature: string; publicKey: string };

// trace.EXPORT.1
/** Saves an approved plan and the public keys that prove it. */
export async function writePlan(
  root: string,
  saved: {
    revision: number;
    plan: Plan;
    contentHash: string;
    approvals: SignedApproval[];
  },
): Promise<string[]> {
  const { revision, plan, contentHash, approvals } = saved;
  const keys = await Promise.all(
    approvals.map(({ approver, publicKey }) =>
      writeKey(root, { approver, publicKey }),
    ),
  );
  const file = await write(root, planPath(plan.feature), SIGNED, {
    format: "planner-plan",
    version: 1,
    revision,
    contentHash,
    approvals: approvals.map(({ publicKey, ...approval }) => ({
      ...approval,
      key: keyName(publicKey),
    })),
    plan,
  });
  return [file, ...new Set(keys)];
}

export const writeKey = (root: string, key: SavedKey) =>
  write(
    root,
    keyPath(keyName(key.publicKey)),
    "A public key. Pull requests trust it once it is on the main branch.",
    { format: "planner-key", version: 1, ...key },
  );

// glossary.EXPORT.1
/** Saves what the words mean, readable without the server. */
export const writeGlossary = (root: string, terms: GlossaryTerm[]) =>
  write(root, GLOSSARY_PATH, "Written by planner when a plan is approved.", {
    format: "planner-glossary",
    version: 1,
    terms: terms.map(({ term, meaning, otherNames }) => ({
      term,
      meaning,
      otherNames,
    })),
  });

export const writeAccepted = (
  root: string,
  feature: string,
  steps: Acceptance[],
) =>
  write(root, acceptedPath(feature), SIGNED, {
    format: "planner-accepted",
    version: 1,
    steps: [...steps].sort((a, b) => (a.id < b.id ? -1 : 1)),
  });

/** Why a saved plan cannot be trusted, or null when it can. */
export async function planProblem(
  saved: SavedPlan,
  keys: Reader,
): Promise<string | null> {
  const { plan, approvals } = saved;
  if (saved.contentHash !== (await contentHash(plan))) {
    return "The plan was changed after it was approved.";
  }
  if (approvals.length === 0) return "The plan has no approval.";
  let unknown: string | null = null;
  for (const approval of approvals) {
    const key = await readKey(keys, approval.key);
    if (!key) {
      unknown = approval.key;
      continue;
    }
    const valid =
      key.approver === approval.approver &&
      keyName(key.publicKey) === approval.key &&
      (await verifyApproval(
        plan,
        {
          project: plan.project,
          feature: plan.feature,
          contentHash: saved.contentHash,
          approver: approval.approver,
          approvedAt: approval.approvedAt,
        },
        approval.signature,
        key.publicKey,
      ));
    if (valid) return null;
  }
  return unknown
    ? `The key ${unknown} is not trusted yet. ${keyPath(unknown)} must be on the main branch first.`
    : "The signature is not valid.";
}
