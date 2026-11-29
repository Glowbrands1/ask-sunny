import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { visibleNavSections } from "@/components/shell/navigation";
import { AI_READABLE_PAGES, readablePagesLine } from "@/config/ai-readable-pages";
import { WHATS_NEW } from "@/config/whats-new";
import { dataToolHandlers } from "@/lib/ai/agent-loop/data-tools";
import { agentLoopRules } from "@/lib/ai/agent-loop/prompt";
import { agentLoopTools } from "@/lib/ai/agent-loop/run";
import { rulesBookText } from "@/lib/ai/agent-loop/rules-book";
import { DEFAULT_PERMISSION_MATRIX, ROLES, canAccessAdminConsole, hasPermission } from "@/lib/permissions";

import { MANAGER_RESOURCES_ENABLED } from "./manager-resources";

/**
 * The owner, 28 Nov 2026, about the Manager Resources page: "hide this to everyone since i think all inside are
 * placeholders". Hidden for every role, administrators included: no sidebar entry, no Overview action, `/resources` is
 * a 404, and the AI is neither given its tool nor told the page exists.
 */
const OWNER = "hide this to everyone since i think all inside are placeholders";
const ROOT = process.cwd();
const source = (...path: string[]) => readFileSync(join(ROOT, ...path), "utf8");

describe(`Manager Resources: "${OWNER}" (the owner, 28 Nov 2026)`, () => {
  it("is switched off", () => {
    expect(MANAGER_RESOURCES_ENABLED).toBe(false);
  });

  it("is on no role's sidebar, administrators and demo mode included", () => {
    for (const role of ROLES) {
      for (const demoMode of [false, true]) {
        const rail = visibleNavSections({
          can: (permission) => hasPermission(DEFAULT_PERMISSION_MATRIX, role, permission),
          isAdmin: canAccessAdminConsole(role),
          demoMode,
          whatsNewVisible: true,
        });
        const items = rail.flatMap((section) => section.items);
        expect(items.map((item) => item.label), `${role}${demoMode ? " (demo)" : ""} still sees Manager Resources`).not.toContain("Manager Resources");
        expect(items.map((item) => item.href), `${role} still has a link to /resources`).not.toContain("/resources");
        expect(rail.map((section) => section.id), `${role}: an empty Tools heading is left behind`).not.toContain("tools");
      }
    }
  });

  it("/resources is a 404, even for an administrator who holds the permission", () => {
    const page = source("src", "app", "(app)", "resources", "page.tsx");
    expect(page).toContain("if (!MANAGER_RESOURCES_ENABLED) notFound();");
  });

  it("the Overview has no \"Open manager resources\" action while it is off", () => {
    const overview = source("src", "features", "dashboard", "overview.tsx");
    const at = overview.indexOf('action={{ label: "Open manager resources", href: "/resources" }}');
    expect(at, "the action is gone entirely; update this test").toBeGreaterThan(-1);
    expect(overview.lastIndexOf("{MANAGER_RESOURCES_ENABLED ? (", at), "the Overview's Manager resources block is not behind the switch").toBeGreaterThan(overview.lastIndexOf("</BareList>", at));
  });

  it("the AI is not given read_manager_resources and is not told the page exists", () => {
    const tools = agentLoopTools() as ReadonlyArray<{ name: string; description: string }>;
    expect(tools.map((tool) => tool.name)).not.toContain("read_manager_resources");
    expect(JSON.stringify(tools)).not.toMatch(/manager resources/i);
    const handlers = dataToolHandlers({ actor: { role: "admin", scope: { kind: "all" } as never }, question: "", scopeId: "", today: "2026-11-28" });
    expect(Object.keys(handlers)).not.toContain("read_manager_resources");
    for (const text of [agentLoopRules(), rulesBookText(), readablePagesLine(AI_READABLE_PAGES) ?? ""]) {
      expect(text).not.toMatch(/manager resources/i);
      expect(text).not.toContain("read_manager_resources");
    }
    const entry = AI_READABLE_PAGES.find((page) => page.route === "/resources");
    expect(entry?.reader, "the page registry still names a reader for the hidden page").toBeUndefined();
  });

  it("no What's New entry tells anyone to open Manager Resources", () => {
    const text = JSON.stringify(WHATS_NEW);
    expect(text).not.toMatch(/manager resources/i);
    expect(text).not.toContain('"/resources"');
  });

  it("the demo data is kept, so turning it back on needs only the switch", () => {
    expect(source("src", "data", "demo", "resources.ts").length).toBeGreaterThan(0);
  });
});
