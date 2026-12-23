import { contentHash } from "./hash.ts";
import type { Plan } from "./plan.ts";

/** What a person signs. IDs only, so renaming never cancels an approval. */
export type Approval = {
  project: string;
  feature: string;
  contentHash: string;
  approver: string;
  approvedAt: string;
};

export const approvalMessage = (approval: Approval): string =>
  JSON.stringify([
    "plan-approval-1",
    approval.project,
    approval.feature,
    approval.contentHash,
    approval.approver,
    approval.approvedAt,
  ]);

const fromBase64 = (text: string) =>
  Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));

// approve.SIGN.1
/**
 * Checks that an approval is for exactly this plan and was signed with this
 * key. Needs no server, so a repository can be checked on its own later.
 */
export async function verifyApproval(
  plan: Plan,
  approval: Approval,
  signature: string,
  publicKey: string,
): Promise<boolean> {
  if (
    approval.project !== plan.project ||
    approval.feature !== plan.feature ||
    approval.contentHash !== (await contentHash(plan))
  ) {
    return false;
  }
  return verifySignature(approvalMessage(approval), signature, publicKey);
}

/** Checks a signature with a public key, on any computer. */
export async function verifySignature(
  message: string,
  signature: string,
  publicKey: string,
): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey(
      "spki",
      fromBase64(publicKey),
      "Ed25519",
      false,
      ["verify"],
    );
    return await crypto.subtle.verify(
      "Ed25519",
      key,
      fromBase64(signature),
      new TextEncoder().encode(message),
    );
  } catch {
    return false; // The key or signature is not even well formed.
  }
}
