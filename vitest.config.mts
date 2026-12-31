import { defineConfig } from "vitest/config";
export default defineConfig({ test: { include: ["src/**/*.test.ts", "scripts/**/*.test.ts", "packages/*/{src,scripts}/**/*.test.ts"] } });
