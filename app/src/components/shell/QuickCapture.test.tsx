import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

// A plain function (not vi.fn): vitest's call tracking would report a deliberately
// rejected promise as an unhandled error even though the component catches it.
const backend = vi.hoisted(() => ({
  calls: [] as Record<string, unknown>[],
  failWith: null as Error | null,
}));
vi.mock("../../api", () => ({
  api: {
    createActionItem: (payload: Record<string, unknown>) => {
      backend.calls.push(payload);
      return backend.failWith ? Promise.reject(backend.failWith) : Promise.resolve({});
    },
  },
  isDesktop: () => false,
}));

import QuickCapture from "./QuickCapture";

beforeEach(() => {
  backend.calls = [];
  backend.failWith = null;
});

const box = () => screen.getByLabelText("Quick thought");

describe("QuickCapture", () => {
  it("saves a thought with a parsed due date, priority and estimate", async () => {
    render(<QuickCapture />);
    await userEvent.type(box(), "Review deck tomorrow 2pm !high 30m");
    expect(screen.getByText(/^Due /)).toBeInTheDocument();
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(backend.calls).toHaveLength(1));
    expect(backend.calls[0]).toMatchObject({
      title: "Review deck",
      originType: "thought",
      priority: "high",
      durationMinutes: 30,
    });
    expect(typeof backend.calls[0]!.dueDate).toBe("number");
    await waitFor(() => expect(box()).toHaveValue(""));
  });

  it("does nothing for empty input or input that is only shorthand", async () => {
    render(<QuickCapture />);
    await userEvent.type(box(), "{Enter}");
    await userEvent.type(box(), "!high 30m{Enter}");
    expect(backend.calls).toHaveLength(0);
  });

  it("shows the error and keeps the text when saving fails", async () => {
    backend.failWith = new Error("database is locked");
    render(<QuickCapture />);
    await userEvent.type(box(), "Call bank{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("database is locked");
    expect(box()).toHaveValue("Call bank");
  });

  it("treats markup as text", async () => {
    render(<QuickCapture />);
    await userEvent.type(box(), "<b>x</b>{Enter}");
    await waitFor(() => expect(backend.calls).toHaveLength(1));
    expect(backend.calls[0]!.title).toBe("<b>x</b>");
    expect(document.querySelector("b")).toBeNull();
  });
});
