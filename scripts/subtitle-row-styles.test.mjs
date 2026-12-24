// jsdom lays nothing out and Vitest hands src tests an empty stylesheet, so the rule is read here.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const styles = readFileSync(resolve(process.cwd(), "src/styles.css"), "utf8");

describe("the player's secondary subtitle row", () => {
  it("lets a long track name shrink and wrap", () => {
    expect(styles).toMatch(/\[data-hud-row="subtitle-secondary"\] > small \{[^}]*min-width: 0;/);
  });
});
