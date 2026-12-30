import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HUB_USERS_CALLER, HUB_USERS_HEADERS, HUB_USERS_SHARED_VECTOR, signHubUsersRequest } from "@/lib/partner/hub-users-signature";
import { signHubBellRequest } from "@/lib/partner/hub-bell-signature";

/**
 * Madeline, 28 Dec 2026: a page "to add/edit/remove users", set their role and "choose which sites" they access. The
 * Leadership Hub's page does it here through this signed route. People are invented.
 */
type Row = { id: string; email: string; displayName: string; role: string; status: "invited" | "active" | "disabled"; scope: { level: string; primaryAreaId: string | null; alsoCoversAreaIds: string[] } };
const GLOBAL = { level: "global", primaryAreaId: null, alsoCoversAreaIds: [] };
const ADMIN = "10000000-0000-4000-8000-000000000001";
const MANAGER = "10000000-0000-4000-8000-000000000002";
const db = vi.hoisted(() => ({ users: [] as Row[], invited: [] as unknown[][], patched: [] as unknown[][], fail: null as Error | null, held: new Set<string>() }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/permissions/store", () => ({ ensurePermissionsLoaded: async () => undefined }));
vi.mock("@/lib/districts/store", () => ({
  ensureDistrictsLoaded: async () => undefined,
  readPositionHolds: async () => new Set(db.held),
  setPositionHold: async (id: string, held: boolean) => void (held ? db.held.add(id) : db.held.delete(id)),
  reloadDistricts: async () => null,
}));
vi.mock("@/lib/admin/user-directory", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/admin/user-directory")>()),
  listUsers: async () => db.users,
  inviteUser: async (...args: unknown[]) => {
    if (db.fail) throw db.fail;
    db.invited.push(args);
    return { ...db.users[1], ...(args[0] as object), status: "invited" };
  },
  patchUser: async (...args: unknown[]) => {
    if (db.fail) throw db.fail;
    db.patched.push(args);
    return { ...db.users[1], ...(args[1] as object) };
  },
}));

import { DirectoryError } from "@/lib/admin/user-directory";
import { POST } from "./route";

const SECRET = "hub-users-secret-0123456789abcdef0123456789";
const post = (body: unknown, over: { secret?: string; at?: number; signature?: string } = {}) => {
  const text = JSON.stringify(body);
  const at = String(over.at ?? Date.now());
  return POST(
    new Request("https://app.example.com/api/partner/hub-users", {
      method: "POST",
      body: text,
      headers: {
        [HUB_USERS_HEADERS.caller]: HUB_USERS_CALLER,
        [HUB_USERS_HEADERS.timestamp]: at,
        [HUB_USERS_HEADERS.signature]: over.signature ?? signHubUsersRequest(over.secret ?? SECRET, HUB_USERS_CALLER, at, text),
      },
    }),
  );
};
const actor = ["other@example.com", "Ada.Admin@example.com"];

beforeEach(() => {
  vi.stubEnv("HUB_USERS_SECRET", SECRET);
  db.fail = null;
  db.invited = [];
  db.patched = [];
  db.held = new Set();
  db.users = [
    { id: ADMIN, email: "ada.admin@example.com", displayName: "Ada Admin", role: "admin", status: "active", scope: GLOBAL },
    { id: MANAGER, email: "mo.manager@example.com", displayName: "Mo Manager", role: "district_manager", status: "active", scope: GLOBAL },
  ];
});
afterEach(() => vi.unstubAllEnvs());

describe("who is answered", () => {
  it("does not exist without the secret, and refuses a bad, old or borrowed signature", async () => {
    expect((await post({ actor, action: "list" }, { secret: "x".repeat(40) })).status).toBe(401);
    expect((await post({ actor, action: "list" }, { at: Date.now() - 3 * 60_000 })).status).toBe(401);
    const at = Date.now();
    const text = JSON.stringify({ actor, action: "list" });
    // Signed with the right secret but as a bell request.
    expect((await post({ actor, action: "list" }, { at, signature: signHubBellRequest(SECRET, HUB_USERS_CALLER, String(at), text) })).status).toBe(401);
    vi.stubEnv("HUB_USERS_SECRET", "");
    expect((await post({ actor, action: "list" })).status).toBe(404);
    expect(db.invited.length + db.patched.length).toBe(0);
  });

  it("signs the same way as the Hub and the sibling app", () => {
    const v = HUB_USERS_SHARED_VECTOR;
    expect(signHubUsersRequest(v.secret, v.caller, v.timestamp, v.body)).toBe(v.signature);
  });

  it("only an active account here that may manage users, whatever the Hub says about them", async () => {
    const asManager = await post({ actor: ["mo.manager@example.com"], action: "list" });
    expect(asManager.status).toBe(403);
    expect(await asManager.json()).not.toHaveProperty("users");
    expect((await post({ actor: ["nobody@example.com"], action: "update", id: MANAGER, changes: { role: "admin" } })).status).toBe(403);
    db.users[0].status = "disabled";
    expect((await post({ actor, action: "list" })).status).toBe(403);
    expect(db.patched).toEqual([]);
  });
});

describe("what it does", () => {
  it("lists the users with this app's own role names and areas", async () => {
    const res = await post({ actor, action: "list" });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.actorId).toBe(ADMIN);
    expect(json.users.map((u: Row) => u.email)).toEqual(["ada.admin@example.com", "mo.manager@example.com"]);
    expect(json.roles).toContainEqual({ value: "district_manager", label: "District Manager" });
    expect(new Set(json.areas.map((a: { level: string }) => a.level)).has("salon")).toBe(true);
    for (const a of json.areas) expect(json.levels.map((l: { value: string }) => l.value)).toContain(a.level);
  });

  it("invites through the Users screen's own function, as the acting admin, with this app's sign-up link", async () => {
    const user = { email: "new@example.com", displayName: "New Person", role: "district_manager", scope: GLOBAL };
    expect((await post({ actor, action: "invite", user })).status).toBe(200);
    expect(db.invited).toEqual([[{ ...user, redirectTo: expect.stringMatching(/^https?:\/\//) }, { id: ADMIN, email: "ada.admin@example.com", role: "admin", scope: GLOBAL }]]);
  });

  it("changes only the named fields, never the email", async () => {
    expect((await post({ actor, action: "update", id: MANAGER, changes: { status: "disabled", email: "x@example.com" } })).status).toBe(200);
    expect(db.patched).toEqual([[MANAGER, { status: "disabled" }, expect.objectContaining({ id: ADMIN })]]);
  });

  it("passes a refusal's own sentence on, and nothing about any other failure", async () => {
    db.fail = new DirectoryError("last_admin", "This is the last active administrator.", 409);
    const refused = await post({ actor, action: "update", id: MANAGER, changes: { role: "employee" } });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: "last_admin", message: "This is the last active administrator." });
    db.fail = new Error("row (secret) violates");
    const broken = await post({ actor, action: "update", id: MANAGER, changes: { role: "employee" } });
    expect(broken.status).toBe(503);
    expect(await broken.json()).toEqual({ error: "unavailable" });
  });

  it("refuses a body it cannot read", async () => {
    for (const body of [{}, { actor: [], action: "list" }, { actor, action: "delete" }, { actor, action: "update", id: "1", changes: {} }, { actor, action: "invite" }]) expect((await post(body)).status).toBe(400);
  });

  it("a role or area set here is kept from Woven until the admin lets Woven update it again", async () => {
    const change = (changes: object, followWoven?: boolean) => post({ actor, action: "update", id: MANAGER, changes, ...(followWoven === undefined ? {} : { followWoven }) });
    await change({ displayName: "Mo Manager", role: "district_manager", scope: GLOBAL });
    expect(db.held.size).toBe(0);
    await change({ role: "regional_manager" });
    expect(db.held).toEqual(new Set([MANAGER]));
    const listed = await (await post({ actor, action: "list" })).json();
    expect(listed.users.map((u: { held: boolean }) => u.held)).toEqual([false, true]);
    await change({ displayName: "Mo Manager" });
    expect(db.held.size).toBe(1);
    await change({ role: "regional_manager" }, true);
    expect(db.held.size).toBe(0);
    // A refused change holds nothing.
    db.fail = new DirectoryError("last_admin", "This is the last active administrator.", 409);
    await change({ role: "employee" });
    expect(db.held.size).toBe(0);
    // And one that would have let Woven update them again leaves them kept from Woven.
    db.held.add(MANAGER);
    await change({ role: "employee" }, true);
    expect(db.held).toEqual(new Set([MANAGER]));
  });

  it("says when districts are not set up here, and refuses a badly formed change", async () => {
    expect((await (await post({ actor, action: "list" })).json()).districts).toBeNull();
    const res = await post({ actor, action: "district_cancel", id: MANAGER });
    expect(res.status).toBe(409);
    expect((await post({ actor, action: "district_move", locationIds: "loc-1", district: "X", effective: "2027-01-01", managerId: null })).status).toBe(400);
    expect((await post({ actor: ["mo.manager@example.com"], action: "district_cancel", id: MANAGER })).status).toBe(403);
  });
});
