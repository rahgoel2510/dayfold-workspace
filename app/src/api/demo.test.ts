import { beforeEach, describe, expect, it } from "vitest";
import { createDemoApi } from "./demo";

describe("browser plan storage", () => {
  beforeEach(() => localStorage.clear());

  it("keeps tasks across reloads", async () => {
    const a = createDemoApi();
    const t = await a.createActionItem({ title: "Persist me", originType: "thought" });
    await a.toggleActionItem(t.id, true);
    const b = createDemoApi();
    const found = (await b.getPlanState()).thoughts.find((x) => x.id === t.id);
    expect(found?.isCompleted).toBe(true);
  });

  it("hides a snoozed message until it is due", async () => {
    const a = createDemoApi();
    const [m] = (await a.getPlanState()).urgentMessages;
    const now = Math.floor(Date.now() / 1000);
    await a.deferMessage(m!.id, now + 3600);
    expect((await createDemoApi().getPlanState()).urgentMessages.some((x) => x.id === m!.id)).toBe(
      false,
    );
    await a.deferMessage(m!.id, now - 1);
    expect((await a.getPlanState()).urgentMessages.some((x) => x.id === m!.id)).toBe(true);
  });
});
