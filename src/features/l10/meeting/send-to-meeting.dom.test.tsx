// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SaveOutcome } from "@/features/l10/data.server";
import type { Roster } from "@/features/l10/lib/config";
import type { SendOutcome } from "@/features/l10/lib/send-issue";
import type { LoadedMeeting, MeetingInfo } from "@/features/l10/lib/types";
import type { EndFn } from "./_components/Conclude";
import { MeetingView } from "./MeetingView";
import type { SaveFn } from "./useMeetingSync";

vi.mock("canvas-confetti", () => ({ default: vi.fn() }));
afterEach(cleanup);

const roster: Roster = { members: [{ first: "Ann", name: "Ann Owner", role: "" }], leader: null };
const HUB = "https://hub.example.test/meetings/stc-dm";

// Port from the Leadership Hub (src/app/meetings/SendToMeeting.test.tsx).
// "Send to meeting" on IDS (the owner, 10 Dec 2026): "even if it's just an option where you like click into it and then
// you can send it to another meeting, that would be perfectly fine." The copy says where it came from (Pau: "should
// have a note 'sent from DM L10'"). Synthetic data only.
const info: MeetingInfo = { key: "stc-dm", name: "STC DM L10", team: "STC District Managers", cadence: "Tuesdays · 90 min", description: "" };
const doc = () => ({
  issues: [
    { id: "i1", title: "Lotion pages", notes: "", resolved: false, owner: "Ann Owner" },
    { id: "i2", title: "Bed cleaning", notes: "", resolved: false, sentFrom: { meetingKey: "leadership", meetingName: "Leadership L10", issueId: "x", by: "Kim", at: "2026-12-10T15:00:00Z" } },
  ],
});
const TARGETS = [
  { key: "stc-sd-one", name: "STC SD L10" },
  { key: "leadership", name: "Leadership L10" },
];

function setup(opts: { targets?: typeof TARGETS; send?: ReturnType<typeof vi.fn> } = {}) {
  const save = vi.fn().mockResolvedValue({ ok: true, version: 4, updatedAt: "2026-12-11T00:00:00Z" } satisfies SaveOutcome);
  const send = opts.send ?? vi.fn().mockResolvedValue({ ok: true, already: false, sentTo: { meetingKey: "leadership", meetingName: "Leadership L10", by: "Pat", at: "2026-12-11T15:00:00Z" } });
  const initial: LoadedMeeting = { version: 3, updatedAt: null, doc: doc() };
  const user = userEvent.setup();
  render(<MeetingView info={info} initial={initial} save={save as unknown as SaveFn} end={vi.fn() as unknown as EndFn} viewer={{ id: "u", label: "u", name: "u" }} roster={roster} hubMeetingUrl={HUB} pollMs={0} debounceMs={0} today="2026-12-11" sendTargets={opts.targets ?? TARGETS} sendIssue={send as unknown as (from: string, id: string, to: string) => Promise<SendOutcome>} />);
  const open = () => user.click(within(screen.getByRole("region", { name: "Agenda" })).getByRole("button", { name: /· IDS|· Issues/ }));
  const rowOf = (title: string) => within(within(screen.getByRole("tabpanel")).getAllByRole("listitem").find((li) => li.textContent?.includes(title))!);
  return { user, open, rowOf, save, send };
}

describe("IDS: Send to meeting", () => {
  it("sends an issue to another of the person's meetings from its row, and records where it went", async () => {
    const { user, open, rowOf, save, send } = setup();
    await open();
    await user.click(rowOf("Lotion pages").getByRole("button", { name: "Send to meeting: Lotion pages" }));
    const picker = screen.getByRole("group", { name: "Send to meeting: Lotion pages" });
    expect(within(picker).getAllByRole("option").map((o) => o.textContent)).toEqual(["STC SD L10", "Leadership L10"]);
    await user.selectOptions(within(picker).getByLabelText("Meeting to send Lotion pages to"), "leadership");
    await user.click(within(picker).getByRole("button", { name: "Send" }));
    expect(send).toHaveBeenCalledWith("stc-dm", "i1", "leadership");
    expect((await within(picker).findByRole("status")).textContent).toContain("Sent to Leadership L10");
    await waitFor(() => expect((save.mock.calls.at(-1)![2] as { issues: { id: string; sentTo?: unknown }[] }).issues[0].sentTo).toEqual([{ meetingKey: "leadership", meetingName: "Leadership L10", by: "Pat", at: "2026-12-11T15:00:00Z" }]));
  });

  it("a sent issue says where it came from, on the row and when opened", async () => {
    const { user, open, rowOf } = setup();
    await open();
    expect((rowOf("Bed cleaning").getByTestId("sent-from")).textContent).toContain("Sent from Leadership L10");
    await user.click(rowOf("Bed cleaning").getByTestId("sent-from"));
    expect((screen.getByRole("list", { name: "Sent between meetings" })).textContent).toContain("Sent from Leadership L10 by Kim · Dec 10");
  });

  it("shows the Hub's reason when the send fails, and changes nothing on this meeting", async () => {
    const send = vi.fn().mockResolvedValue({ ok: false, message: "This issue is not saved yet. Wait for “All changes saved”, then send it again." });
    const { user, open, rowOf, save } = setup({ send });
    await open();
    await user.click(rowOf("Lotion pages").getByRole("button", { name: "Send to meeting: Lotion pages" }));
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect((await screen.findByRole("alert")).textContent).toContain("not saved yet");
    expect(save).not.toHaveBeenCalled();
  });

  it("no other meeting: no Send button", async () => {
    const { open, rowOf } = setup({ targets: [] });
    await open();
    expect(rowOf("Lotion pages").queryByRole("button", { name: /Send to meeting/ })).toBeNull();
  });
});
