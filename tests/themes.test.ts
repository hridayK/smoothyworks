import { globSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { NODE_TYPES } from "../packages/schema/src/index.ts";
import { resolveTheme, THEMES } from "../packages/web/src/theme/themes.ts";

const css = readFileSync("packages/web/src/theme/themes.css", "utf8");

function coloursOf(theme: string): Record<string, string> {
  const block = css.split(`[data-theme="${theme}"] {`)[1]?.split("}")[0] ?? "";
  return Object.fromEntries(
    [...block.matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map((m) => [
      m[1],
      m[2],
    ]),
  );
}

/** The contrast ratio of two colours, as WCAG 2 defines it. */
function contrast(a: string, b: string): number {
  const light = (colour: string) => {
    const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((at) => {
      const part = Number.parseInt(colour.slice(at, at + 2), 16) / 255;
      return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const [low = 0, high = 0] = [light(a), light(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

const names = [...css.matchAll(/--color-([\w-]+): var\(--\1\);/g)].map(
  (match) => match[1],
);

const text: [string, string][] = [
  ...["page", "surface", "hover", "selected"].flatMap(
    (back): [string, string][] => [
      ["ink", back],
      ["muted", back],
    ],
  ),
  ["on-badge", "badge"],
  ["on-danger", "danger"],
  ["on-added", "added"],
  ["on-removed", "removed"],
  ["on-changed", "changed"],
  ...NODE_TYPES.map((type): [string, string] => [
    `on-kind-${type}`,
    `kind-${type}`,
  ]),
];
const shapes: [string, string][] = [
  ["control", "page"],
  ["control", "surface"],
  ["edge", "page"],
  ["accent", "page"],
  ["accent", "surface"],
  ["accent", "selected"],
  // Changed items also use these for borders and lines.
  ["on-added", "page"],
  ["on-removed", "page"],
  ["on-changed", "page"],
];

describe.each(THEMES)("canvas.THEME.1: the $label theme", ({ id }) => {
  const colours = coloursOf(id);

  test("sets every colour", () => {
    expect(names.length).toBeGreaterThan(20);
    expect(Object.keys(colours).sort()).toEqual([...names].sort());
  });

  // WCAG 2 asks for 4.5 (AA) or 7 (AAA) for text, and 3 for shapes.
  test.each([
    ...text.map((pair) => [...pair, id === "contrast" ? 7 : 4.5] as const),
    ...shapes.map((pair) => [...pair, id === "contrast" ? 4.5 : 3] as const),
  ])("%s can be read on %s", (front, back, least) => {
    const ratio = contrast(colours[front] ?? "", colours[back] ?? "");
    expect(ratio).toBeGreaterThanOrEqual(least);
  });
});

test("canvas.THEME.1: the system choice follows the device", () => {
  const device = { contrast: false, dark: false };
  expect(resolveTheme("system", device)).toBe("light");
  expect(resolveTheme("system", { ...device, dark: true })).toBe("dark");
  expect(resolveTheme("system", { contrast: true, dark: true })).toBe(
    "contrast",
  );
  expect(resolveTheme("light", { contrast: true, dark: true })).toBe("light");
});

test("canvas.THEME.1: components use only the named colours", () => {
  const files = globSync("packages/web/src/**/*.{ts,tsx}");
  expect(files.length).toBeGreaterThan(10);
  const fixed =
    /\bdark:[a-z]|#[0-9a-f]{6}\b|-(white|black|(stone|gray|slate|zinc|neutral|red|orange|amber|yellow|green|emerald|cyan|sky|blue|indigo|violet|purple|pink)-\d+)\b/i;
  expect(
    files.filter((file) => fixed.test(readFileSync(file, "utf8"))),
  ).toEqual([]);
});
