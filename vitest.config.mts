import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts", "scripts/**/*.test.ts", "packages/*/{src,scripts}/**/*.test.ts"],
    // Many agents share one Mac and CI containers report every host CPU, so the default
    // (CPUs - 1) starts far more workers than there is room for. `--maxWorkers` overrides it.
    maxWorkers: 4,
  },
});
