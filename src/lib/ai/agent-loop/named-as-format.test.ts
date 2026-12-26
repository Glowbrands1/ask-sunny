import { describe, expect, it } from "vitest";

import { namedAsFormat } from "./tools";

/** Live QA, 26 Dec 2026: "sure, lets see what that looks like" asked to see the draft, and was read as "like <C>'s form". */
type Row = Parameters<typeof namedAsFormat>[1][number];
const person = (id: string, firstName: string, lastName: string) => ({ id, firstName, lastName, preferredFirstName: null, salonIds: [] }) as unknown as Row;
const ROSTER = [person("1", "Juno", "Paxton"), person("2", "Rowan", "Kestrel"), person("3", "Remy", "Calder")];
const DETAILS = "start date january 4th. , tsd training will be with juno paxton, dm would be rowan kestrel in this instance,";

describe("namedAsFormat", () => {
  it.each([
    [[DETAILS, "sure, lets see what that looks like"]],
    [[DETAILS, "i think this looks good for a test.  what does the draft look like"]],
    [["training with juno paxton, lets see what that looks like"]],
    [[DETAILS, "looks like a good plan"]],
  ])("asking to see the draft names no one's form: %j", (messages) => expect(namedAsFormat(messages, ROSTER)).toEqual([]));

  it.each([
    ["i need it to be in the format of Juno Paxton's ca"],
    ["it needs to look exactally the same as juno but with this"],
    ["same as juno paxton's"],
    ["Juno Paxton completed 237 transactions.\nIt needs to look like this format"],
  ])("another person's form as the model: %s", (message) => expect(namedAsFormat([message, "yes"], ROSTER)).toEqual(["Juno Paxton"]));
});
