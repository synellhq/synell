import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();

const HOOK_SRC = `
import { registerHooks } from "node:module";
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") return { url: "data:text/javascript,export{}", shortCircuit: true };
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && !/\\.[a-z]+$/i.test(specifier)) {
      for (const s of [specifier + ".ts", specifier + "/index.ts"]) {
        try { return nextResolve(s, context); } catch {}
      }
    }
    return nextResolve(specifier, context);
  },
});
`;
await import("data:text/javascript," + encodeURIComponent(HOOK_SRC));

const { railFill, activeStep } = await import(
  pathToFileURL(join(root, "src/lib/motion/rail.ts")).href
);

test("railFill clamps to 0..1", () => {
  assert.equal(railFill(0), 0);
  assert.equal(railFill(0.25), 0.25);
  assert.equal(railFill(1), 1);
  assert.equal(railFill(-2), 0);
  assert.equal(railFill(5), 1);
  assert.equal(railFill(NaN), 0);
  assert.equal(railFill(Infinity), 1);
  assert.equal(railFill(-Infinity), 0);
});

test("activeStep picks thirds", () => {
  assert.equal(activeStep(0), 0);
  assert.equal(activeStep(0.2), 0);
  assert.equal(activeStep(0.34), 1);
  assert.equal(activeStep(0.5), 1);
  assert.equal(activeStep(0.7), 2);
  assert.equal(activeStep(1), 2);
  assert.equal(activeStep(-1), 0);
  assert.equal(activeStep(9), 2);
  assert.equal(activeStep(NaN), 0);
});

test("activeStep honours count and invalid counts", () => {
  assert.equal(activeStep(0.5, 5), 2);
  assert.equal(activeStep(1, 5), 4);
  assert.equal(activeStep(0.5, 0), 0);
  assert.equal(activeStep(0.5, Infinity), 0);
});
