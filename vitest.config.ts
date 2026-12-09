import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/lib/**/*.test.ts", "tests/unit/**/*.test.ts"],
    exclude: ["node_modules/**", "tests/acceptance/**", "tests/e2e/**"],
  },
});
