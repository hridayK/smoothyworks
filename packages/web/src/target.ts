/** One thing on the canvas that can be selected, centred or commented on. */
export type Target = { kind: "node" | "link" | "step"; id: string };

export function isTarget(
  target: Target | null,
  kind: Target["kind"],
  id: string,
): boolean {
  return target?.kind === kind && target.id === id;
}
