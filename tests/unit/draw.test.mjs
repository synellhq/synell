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

const { drawOffset } = await import(pathToFileURL(join(root, "src/lib/motion/draw.ts")).href);

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `expected ${b}, got ${a}`);
const vh = 1000;
const h = 400;

test("drawOffset is 1 with none of the element in view", () => {
  near(drawOffset({ top: 1000, height: h }, vh), 1);
});

test("drawOffset is 0.5 with 25% in view", () => {
  near(drawOffset({ top: 900, height: h }, vh), 0.5);
});

test("drawOffset is 0 at 50% in view and stays 0 beyond", () => {
  near(drawOffset({ top: 800, height: h }, vh), 0);
  near(drawOffset({ top: 500, height: h }, vh), 0);
});

test("drawOffset clamps far above and below", () => {
  near(drawOffset({ top: 5000, height: h }, vh), 1);
  near(drawOffset({ top: -5000, height: h }, vh), 0);
});

test("drawOffset returns 0 on invalid input", () => {
  near(drawOffset({ top: NaN, height: h }, vh), 0);
  near(drawOffset({ top: 500, height: Infinity }, vh), 0);
  near(drawOffset({ top: 500, height: h }, 0), 0);
  near(drawOffset({ top: 500, height: 0 }, vh), 0);
});
