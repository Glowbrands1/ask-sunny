import { describe, expect, it, vi } from "vitest";
import { withSaveRetry } from "./save-retry";

describe("withSaveRetry (Pau, 16 Dec 2026: a passing failure is tried again, so it is saved as it should be)", () => {
  it("a step that fails once is tried again and its result returned", async () => {
    const step = vi.fn().mockRejectedValueOnce(new Error("connection reset")).mockResolvedValue("saved");
    await expect(withSaveRetry(step, [0, 0])).resolves.toBe("saved");
    expect(step).toHaveBeenCalledTimes(2);
  });

  it("a step that fails every try throws its last error, after three tries in all", async () => {
    const step = vi.fn().mockRejectedValueOnce(new Error("one")).mockRejectedValueOnce(new Error("two")).mockRejectedValue(new Error("three"));
    await expect(withSaveRetry(step, [0, 0])).rejects.toThrow("three");
    expect(step).toHaveBeenCalledTimes(3);
  });

  it("control: a step that works is run once, and nothing else happens", async () => {
    const step = vi.fn().mockResolvedValue("saved");
    await expect(withSaveRetry(step)).resolves.toBe("saved");
    expect(step).toHaveBeenCalledTimes(1);
  });
});
