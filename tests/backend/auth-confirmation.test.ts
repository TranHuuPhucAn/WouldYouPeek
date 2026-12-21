import { beforeEach, describe, expect, it, vi } from "vitest";
const verify = vi.hoisted(() => vi.fn());
vi.mock("@/server/auth/service", () => ({ verifyEmailToken: verify }));
import {
  parseConfirmationRequest,
  confirmEmail,
} from "@/server/auth/confirmation";
const jar = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => jar }));
const token = "a".repeat(64);
const query = (extra = "") =>
  new URLSearchParams(`token_hash=${token}&type=signup${extra}`);
beforeEach(() => verify.mockReset().mockResolvedValue(undefined));
describe("confirmation input and explicit verification", () => {
  it("parses without consuming an OTP", () => {
    expect(parseConfirmationRequest(query("&next=%2Faccount"))).toEqual({
      tokenHash: token,
      type: "signup",
      returnTo: "/account",
    });
    expect(verify).not.toHaveBeenCalled();
  });
  it.each([
    "&token_hash=other",
    "&type=recovery",
    "&next=/account&next=/library",
    "&next=" + "x".repeat(513),
  ])("rejects ambiguous/bounded input", (suffix) => {
    expect(() => parseConfirmationRequest(query(suffix))).toThrow();
  });
  it.each([
    "",
    "type=signup",
    "type=signup&token_hash=short",
    `type=invite&token_hash=${token}`,
  ])("rejects unsupported input", (input) => {
    expect(() =>
      parseConfirmationRequest(new URLSearchParams(input)),
    ).toThrow();
  });
  it("restricts external destinations and pins recovery to its password form", () => {
    expect(
      parseConfirmationRequest(query("&next=https://evil.example")).returnTo,
    ).toBe("/library");
    const form = new FormData();
    form.set("token_hash", token);
    form.set("type", "recovery");
    form.set("returnTo", "/account");
    expect(parseConfirmationRequest(form, "returnTo").returnTo).toBe(
      "/reset-password",
    );
  });
  it("returns the verified account to its most recently selected Scenario when opening an older signup email", async () => {
    const viewerId = "11111111-1111-4111-8111-111111111111";
    verify.mockResolvedValue(viewerId);
    jar.get.mockImplementation((name) =>
      name === `wyp-verify-scenario-${viewerId}`
        ? { value: "bind-clove-utility-window" }
        : undefined,
    );
    await expect(
      confirmEmail(parseConfirmationRequest(query("&next=/account"))),
    ).resolves.toBe("/library/bind-clove-utility-window");
    expect(jar.set).toHaveBeenCalledWith(
      `wyp-verify-scenario-${viewerId}`,
      "",
      expect.objectContaining({ maxAge: 0, path: "/auth/confirm-email" }),
    );
    verify.mockResolvedValue("22222222-2222-4222-8222-222222222222");
    await expect(
      confirmEmail(parseConfirmationRequest(query("&next=/account"))),
    ).resolves.toBe("/account");
  });
  it("can return to an unverified player's newer Playlist but ignores non-preview overrides", async () => {
    const viewerId = "11111111-1111-4111-8111-111111111111";
    verify.mockResolvedValue(viewerId);
    const playlist = "playlists/7ecf3523-18cb-5cbe-a307-5b5cd43d1836";
    const request = parseConfirmationRequest(
      query("&next=/library/original-scenario"),
    );
    jar.get.mockReturnValueOnce({ value: playlist });
    await expect(confirmEmail(request)).resolves.toBe("/library/" + playlist);
    for (const value of [
      "playlists/../account",
      "//attacker.example",
      "players/" + playlist.split("/")[1],
    ]) {
      jar.get.mockReturnValueOnce({ value });
      await expect(confirmEmail(request)).resolves.toBe(
        "/library/original-scenario",
      );
    }
  });
  it("verifies exactly when explicitly called and returns safe destination", async () => {
    await expect(
      confirmEmail(parseConfirmationRequest(query("&next=/account"))),
    ).resolves.toBe("/account");
    expect(verify).toHaveBeenCalledExactlyOnceWith(token, "signup");
  });
});
