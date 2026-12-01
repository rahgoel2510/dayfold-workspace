import { beforeEach, describe, expect, it, vi } from "vitest";
import { createWebVaultApi } from "./webVault";

const entry = { title: "Bank", username: "me", password: "hunter2!", url: "", notes: "n" };

describe("web vault", () => {
  beforeEach(() => localStorage.clear());

  it("rejects weak credentials and stores nothing in plaintext", async () => {
    const v = createWebVaultApi();
    await expect(v.setup("me", "short")).rejects.toThrow(/at least 8/);
    await v.setup("me", "a long passphrase");
    const saved = await v.save(entry);
    const raw = localStorage.getItem("dayfold.vault.v1")!;
    expect(raw).not.toContain("hunter2");
    expect(raw).not.toContain("Bank");
    expect((await v.get(saved.id)).password).toBe("hunter2!");
    expect(await v.list()).toHaveLength(1);
  });

  it("locks, then unlocks only with the right credentials", async () => {
    const v = createWebVaultApi();
    await v.setup("me", "a long passphrase");
    const { id } = await v.save(entry);
    await v.lock();
    await expect(v.get(id)).rejects.toThrow(/locked/);
    await expect(v.unlock("me", "wrong passphrase")).rejects.toThrow(/Wrong/);
    await v.unlock("me", "a long passphrase");
    expect((await v.get(id)).title).toBe("Bank");
  });

  it("auto-locks after inactivity and notifies listeners", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    try {
      const v = createWebVaultApi();
      const locked = vi.fn();
      v.onLocked(locked);
      await v.setup("me", "a long passphrase");
      vi.advanceTimersByTime(61_000);
      expect(locked).toHaveBeenCalledOnce();
      expect((await v.status()).unlocked).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps entries when credentials change", async () => {
    const v = createWebVaultApi();
    await v.setup("me", "a long passphrase");
    const { id } = await v.save(entry);
    await v.changeCredentials("me", "a long passphrase", "me2", "another passphrase");
    await v.lock();
    await v.unlock("me2", "another passphrase");
    expect((await v.get(id)).username).toBe("me");
  });
});
