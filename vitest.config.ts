import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
  },
  resolve: {
    alias: {
      // Replaces `vscode` for ALL test files — test files must stay vscode-free except treeProvider (the intended consumer).
      vscode: fileURLToPath(new URL("./src/test/vscode-mock.ts", import.meta.url)),
    },
  },
});
