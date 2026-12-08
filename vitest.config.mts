import { fileURLToPath } from "node:url";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  // charge .env.local (DATABASE_URL) pour les tests d'intégration
  test: { environment: "node", testTimeout: 30_000, env: loadEnv("test", process.cwd(), "") },
});
