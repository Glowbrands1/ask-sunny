import { configDefaults, defineConfig } from "vitest/config";

/**
 * Tests cover what can be verified without an external account: chunking, file
 * validation, path safety, text extraction, provider selection, citation
 * mapping and the live-mode failure contract.
 *
 * Nothing here reaches a network. The Voyage tests inject a fake `fetch`; the
 * Supabase and Anthropic paths are not exercised end to end, because doing so
 * honestly requires credentials this project does not yet have.
 */
const alias = {
      // `import "server-only"` throws outside a React Server Component. In a
      // Node test it is a no-op: the guard's job is to fail the Next build if a
      // client component imports a module holding secrets, and that guard is
      // still in force where it matters.
      "server-only": new URL("./src/test/server-only-stub.ts", import.meta.url)
        .pathname,
      /*
       * ======================================================================
       * THE DEMO BOUNDARY RESOLVES TO THE DEMO IMPLEMENTATION IN TESTS
       * ======================================================================
       *
       * `src/lib/demo/runtime.ts` is the PRODUCTION side of the boundary —
       * empty collections, absent screens — and `next.config.ts` substitutes
       * `runtime.demo.ts` for it only when a build explicitly asks for the
       * demo. The suite needs the same substitution, because most of what it
       * exercises is seeded: the mock provider's answer bank, the demo auth
       * provider's identity, the seeded conversations the chat rail is tested
       * against.
       *
       * PRODUCTION BEHAVIOUR IS NOT LEFT UNTESTED BY THIS. Three things cover
       * it, and none of them depends on this alias:
       *
       *   `demo-boundary.test.ts`          imports BOTH implementations
       *                                    directly and asserts what each
       *                                    returns.
       *   `production-demo-data.test.ts`   reads source and proves nothing
       *                                    production-reachable imports the
       *                                    seeds.
       *   `verify-no-demo-in-bundle.mjs`   reads the built output.
       *
       * And the runtime gates are orthogonal: a test that sets live mode gets
       * live behaviour whichever implementation is resolved, because
       * `app-store` only calls `loadSeeds()` inside `if (DEMO_MODE)`.
       */
      "@/lib/demo/runtime": new URL(
        "./src/lib/demo/runtime.demo.ts",
        import.meta.url,
      ).pathname,
};

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
    alias,
  },
  test: {
    // `flags-off-parity.test.ts` starts a second Vitest over chat and forms.
    // That used to run inside the main suite, so the two copies fought for
    // CPU and 5s tests timed out. It is its own project, and groupOrder 1
    // waits until the unit project has finished. Timeouts stay at 5s.
    projects: [
      {
        resolve: {
          tsconfigPaths: true,
          alias,
        },
        test: {
          name: "unit",
          environment: "node",
          setupFiles: ["./src/test/restore-env.ts"],
          pool: "forks",
          isolate: true,
          restoreMocks: true,
          sequence: { groupOrder: 0 },
          // `.test.tsx` is included so component behaviour can be tested by rendering
          // and clicking. A source scan cannot see that a Radix `asChild` trigger has
          // stopped forwarding its props — the markup still looks correct and the
          // control is inert — and that shipped once. Files needing a DOM opt in with
          // `// @vitest-environment jsdom` rather than slowing the whole suite down.
          // `extension/**/*.test.mjs` is the Brave extension's own suite. The parser
          // ships as a plain ES module because a Manifest V3 content script imports
          // it at runtime, so its tests import THE FILE THE EXTENSION RUNS rather
          // than a TypeScript copy that could drift from it. `.mjs` keeps them out of
          // the Next build's type-check, which has no business compiling a browser
          // extension's source against the app's tsconfig.
          include: [
            "src/**/*.test.ts",
            "src/**/*.test.tsx",
            "extension/**/*.test.mjs",
            // The course publisher is the file the action runs (plain ESM, no app
            // install). Its tests import that file so they cannot drift from it.
            "scripts/courses/**/*.test.mjs",
          ],
          // UNIT_WITHOUT_REPLAY_PACK_E2E=1 (CI's unit shards only; QA, 17 Nov 2026): vitest --shard splits by file, and
          // the replay pack's e2e is one file holding nearly all of the suite's time, so each shard leaves it out here
          // and runs a quarter of its cases in a second step (REPLAY_PACK_PART). Unset, the project is as before.
          exclude: [
            ...configDefaults.exclude,
            "src/lib/ai/flags-off-parity.test.ts",
            ...(process.env.UNIT_WITHOUT_REPLAY_PACK_E2E === "1" ? ["src/app/api/chat/replay-pack/replay-pack-e2e.test.ts"] : []),
          ],
        },
      },
      {
        resolve: {
          tsconfigPaths: true,
          alias,
        },
        test: {
          name: "flags-off-parity",
          environment: "node",
          setupFiles: ["./src/test/restore-env.ts"],
          pool: "forks",
          isolate: true,
          restoreMocks: true,
          fileParallelism: false,
          sequence: { groupOrder: 1 },
          include: ["src/lib/ai/flags-off-parity.test.ts"],
          exclude: [...configDefaults.exclude],
        },
      },
    ],
  },
});
