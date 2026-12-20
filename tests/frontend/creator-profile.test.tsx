import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { CreatorProfileForm } from "@/components/account/CreatorProfileForm";

function saved(displayName: string, revision: number) {
  return Response.json({ profile: { displayName, revision }, replayed: false });
}

function setup() {
  const request = vi.spyOn(globalThis, "fetch");
  render(
    <CreatorProfileForm
      initial={{ displayName: null, revision: 0 }}
      viewerId="owner"
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Set public name" }));
  return request;
}
describe("public creator credit", () => {
  it("requires a name, counts codepoints, normalizes whitespace and never falls back to email", async () => {
    const request = setup().mockResolvedValueOnce(saved("Coach Example", 1));
    const input = screen.getByLabelText("Public display name");
    const save = screen.getByRole("button", { name: "Save public name" });
    expect(save).toBeDisabled();
    for (const value of ["  🎲  ", "  " + "🎲".repeat(51)]) {
      fireEvent.change(input, { target: { value } });
      expect(input).toHaveAccessibleDescription(/2–50/);
      expect(input).toBeInvalid();
      expect(save).toBeDisabled();
    }
    expect(request).not.toHaveBeenCalled();
    fireEvent.change(input, {
      target: { value: "  " + "🎲".repeat(50) + "  " },
    });
    expect(save).toBeEnabled();
    fireEvent.change(screen.getByLabelText("Public display name"), {
      target: { value: "  Coach\u0085Example  " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save public name" }));
    await screen.findByText(/Public name saved/);
    expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toMatchObject({
      displayName: "Coach Example",
      expectedRevision: 0,
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("Coach Example")).toBeVisible();
    const edit = screen.getByRole("button", { name: "Edit public name" });
    expect(edit).toHaveFocus();
    fireEvent.click(
      screen.getByRole("button", { name: "Dismiss notification" }),
    );
    expect(screen.queryByText(/Public name saved/)).toBeNull();
    expect(edit).toHaveFocus();
    fireEvent.click(edit);
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: " Coach    Example " },
    });
    fireEvent.submit(screen.getByRole("textbox").closest("form")!);
    expect(request).toHaveBeenCalledTimes(1);
  });
  it("retries the same name command after a lost response while preserving later edits", async () => {
    const request = setup()
      .mockRejectedValueOnce(new Error("Offline"))
      .mockResolvedValueOnce(saved("Original", 1));
    fireEvent.change(screen.getByLabelText("Public display name"), {
      target: { value: "Original" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save public name" }));
    const retry = await screen.findByRole("button", {
      name: "Retry the same name save",
    });
    fireEvent.keyDown(retry, { key: "Escape" });
    expect(screen.getByRole("alert")).toHaveTextContent(
      /couldn’t confirm.*Original/,
    );
    fireEvent.click(screen.getByRole("button", { name: "Set public name" }));
    expect(screen.getByLabelText("Public display name")).toHaveValue(
      "Original",
    );
    fireEvent.change(screen.getByLabelText("Public display name"), {
      target: { value: "Later edit" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Retry the same name save" }),
    );
    await screen.findByText(/Public name saved/);
    expect(request.mock.calls[1][1]?.body).toEqual(
      request.mock.calls[0][1]?.body,
    );
    expect(screen.getByLabelText("Public display name")).toHaveValue(
      "Later edit",
    );
  });
  it("compares conflicting credit without losing input and retries against the new revision", async () => {
    const request = setup()
      .mockResolvedValueOnce(
        Response.json(
          {
            error: {
              code: "CREATOR_PROFILE_CONFLICT",
              message: "Name changed.",
            },
          },
          { status: 409 },
        ),
      )
      .mockResolvedValueOnce(
        Response.json({
          displayName: "Elsewhere",
          revision: 4,
        }),
      )
      .mockResolvedValueOnce(saved("Local", 5));
    fireEvent.change(screen.getByLabelText("Public display name"), {
      target: { value: "Local" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save public name" }));
    const load = await screen.findByRole("button", {
      name: "Load current public name",
    });
    expect(screen.getByLabelText("Public display name")).toHaveValue("Local");
    expect(screen.getByRole("alert")).toHaveTextContent(/changed elsewhere/i);
    expect(
      screen.getByRole("button", { name: "Save public name" }),
    ).toBeDisabled();
    fireEvent.click(load);
    await waitFor(() =>
      expect(screen.getByRole("dialog")).toHaveTextContent("Elsewhere"),
    );
    expect(screen.getByLabelText("Public display name")).toHaveValue("Local");
    expect(screen.getByRole("textbox")).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Save public name" }));
    await screen.findByText("Local");
    expect(
      JSON.parse(String(request.mock.calls.at(-1)?.[1]?.body)),
    ).toMatchObject({ displayName: "Local", expectedRevision: 4 });
    fireEvent.click(screen.getByRole("button", { name: "Edit public name" }));
    act(() => window.dispatchEvent(new Event("wyp:identity-invalidated")));
    expect(
      screen.queryByLabelText("Public display name"),
    ).not.toBeInTheDocument();
  });
});
