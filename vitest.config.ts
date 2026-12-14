import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    include: ["tests/*.test.ts"],
    environment: "node",
    globals: false,
    hookTimeout: 180000,
    testTimeout: 15000,
    coverage: {
      provider: "v8",
      include: [
        "server/{auth,credentials,database,limits,live}.ts",
        "shared/*.ts",
      ],
      thresholds: { lines: 75, branches: 60, functions: 75, statements: 75 },
    },
  },
});
