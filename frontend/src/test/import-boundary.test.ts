import { describe, expect, it } from "vitest";

const featureFiles = import.meta.glob("../features/**/*.{ts,tsx}", {
  eager: true,
  query: "?raw",
  import: "default",
}) as Record<string, string>;

const appFiles = import.meta.glob("../app/**/*.{ts,tsx}", {
  eager: true,
  query: "?raw",
  import: "default",
}) as Record<string, string>;

const forbiddenImport = /from\s+["'](?:@radix-ui\/|@tanstack\/|react-router|@wailsio\/runtime)/;

describe("owned-module import boundary", () => {
  it("feature code does not import third-party UI or runtime packages directly", () => {
    for (const [name, source] of Object.entries({ ...featureFiles, ...appFiles })) {
      expect(source, `${name} imports a forbidden package`).not.toMatch(forbiddenImport);
    }
  });
});
