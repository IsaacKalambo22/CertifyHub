import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    environment: "node",
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["tests/unit/**/*.test.ts", "src/**/*.test.ts"],
        },
      },
      {
        // Real PostgreSQL (certifyhub_test only, see tests/integration/support/test-database.ts).
        extends: true,
        resolve: {
          // `server-only` throws outside the React Server bundle; tests run app code in plain Node.
          alias: { "server-only": fileURLToPath(new URL("./tests/integration/support/server-only.ts", import.meta.url)) },
        },
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts"],
          globalSetup: ["tests/integration/support/global-setup.ts"],
          setupFiles: ["tests/integration/support/setup-env.ts"],
          fileParallelism: false, // files share one database
          testTimeout: 20_000,
          hookTimeout: 120_000,
        },
      },
    ],
  },
});
