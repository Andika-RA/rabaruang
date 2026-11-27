import { describe, expect, test } from "bun:test";
import { contrast, tokens } from "./theme";

describe("theme tokens", () => {
  test("both schemes define the same roles", () => {
    expect(Object.keys(tokens.light).sort()).toEqual(Object.keys(tokens.dark).sort());
  });

  test("reading text meets 7:1 on its background", () => {
    expect(contrast(tokens.dark.text1, tokens.dark.bg)).toBeGreaterThanOrEqual(7);
    expect(contrast(tokens.light.text1, tokens.light.bg)).toBeGreaterThanOrEqual(7);
  });

  test("accent text stays readable where the spec bans the raw brand colours", () => {
    // Blue #2563EB on navy and teal #14B8A6 on white are banned as text.
    expect(contrast(tokens.dark.primaryText, tokens.dark.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(tokens.light.pointText, tokens.light.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(tokens.dark.onPrimary, tokens.dark.primary)).toBeGreaterThanOrEqual(4.5);
  });

  test("contrast matches known WCAG values", () => {
    expect(contrast("#000000", "#FFFFFF")).toBeCloseTo(21, 1);
    expect(contrast("#2563EB", "#0F172A")).toBeCloseTo(3.45, 1);
  });
});
