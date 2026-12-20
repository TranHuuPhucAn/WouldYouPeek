import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import type { CreateSessionResponse } from "@/contracts/session";
import { parseHtml } from "./helpers/html.mjs";
import { fixtureSql, sqlLiteral } from "../integration/helpers/database";
import {
  createLocalTestClient,
  readEmailLink,
} from "../integration/helpers/local-supabase";
import {
  cleanupTestUsers,
  createVerifiedTestUser,
  newTestCredentials,
} from "../integration/helpers/test-users";
import { api, appOrigin, loginBrowser, page } from "./helpers/browser";

function cookieHeader(response: Response) {
  return response.headers
    .getSetCookie()
    .map((value) => value.split(";", 1)[0])
    .join("; ");
}
async function renderedForm(url: URL, field: string, cookies = "") {
  const response = await fetch(url, {
    headers: cookies ? { Cookie: cookies } : {},
    redirect: "manual",
  });
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toContain("no-store");
  const document = parseHtml(await response.text(), url.toString());
  const form = document
    .querySelector(`input[name="${field}"]`)
    ?.closest("form");
  expect(Boolean(form)).toBe(true);
  const data = new FormData();
  for (const input of form!.querySelectorAll<HTMLInputElement>("input[name]"))
    data.append(input.name, input.value);
  // React's progressive-enhancement metadata comes from this actual rendered form.
  expect([...data.keys()].some((key) => key.startsWith("$ACTION_"))).toBe(true);
  return {
    url: new URL(form!.getAttribute("action") || url.toString(), url),
    data,
  };
}
async function submit(form: { url: URL; data: FormData }, cookies = "") {
  return fetch(form.url, {
    method: "POST",
    body: form.data,
    redirect: "manual",
    headers: {
      Origin: appOrigin(),
      "Sec-Fetch-Site": "same-origin",
      ...(cookies ? { Cookie: cookies } : {}),
    },
  });
}
async function scanLink(confirmation: URL) {
  let landing: URL | undefined;
  for (const method of ["GET", "HEAD", "GET"]) {
    const response = await fetch(confirmation, { method, redirect: "manual" });
    expect(response.status).toBe(303);
    landing = new URL(response.headers.get("location")!);
    expect(landing.pathname).toBe("/auth/confirm-email");
    expect(landing.origin).toBe(appOrigin());
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.getSetCookie().length).toBe(0);
  }
  return landing!;
}

describe("email confirmation through the actual explicit form", () => {
  const users: { id: string }[] = [];
  afterAll(async () => cleanupTestUsers(users));
  it("keeps practice empty when local Auth rate-limits a resend", async () => {
    const credentials = newTestCredentials();
    const client = createLocalTestClient();
    const signup = await client.auth.signUp(credentials);
    expect(signup.error).toBeNull();
    const id = signup.data.user!.id;
    users.push({ id });
    const destination = "/library/bind-clove-smoke-contest";
    const url = new URL("/check-email?resend=1", appOrigin());
    url.searchParams.set("returnTo", destination);
    const form = await renderedForm(url, "email");
    form.data.set("email", credentials.email);

    // Keep this disposable user inside the provider's resend cooldown even on
    // slow workers. Read persisted practice directly since the user is unverified.
    const user = sqlLiteral(id);
    const practice = () =>
      fixtureSql(`select
      (select count(*) from public.training_sessions where user_id=${user}),
      (select count(*) from public.attempts where user_id=${user});`);
    expect(practice()).toBe("0|0");
    fixtureSql(`update auth.users set confirmation_sent_at=now()+interval '1 minute'
      where id=${user};`);
    const response = await submit(form);
    expect(response.status).toBe(200);
    // Supabase writes PKCE verifier cookies before the provider can throttle
    // the resend. Reject session cookies (including chunks) without logging values.
    for (const header of response.headers.getSetCookie()) {
      expect(header.split("=", 1)[0]).toMatch(
        /^sb-[\w-]+-auth-token(?:-flows|-flow-[\w-]{8,64})?-code-verifier$/,
      );
    }
    const account = await fetch(new URL("/api/account", appOrigin()), {
      headers: { Cookie: cookieHeader(response) },
      redirect: "manual",
    });
    expect(account.status).toBe(401);
    expect(fixtureSql(`select email_confirmed_at is null and last_sign_in_at is null
      from auth.users where id=${user}`)).toBe("t");
    const document = parseHtml(await response.text());
    expect(
      document.querySelector('main [role="alert"]')?.textContent,
    ).toContain("Too many requests");
    expect(
      document.querySelector('input[name="returnTo"]')?.getAttribute("value"),
    ).toBe(destination);
    expect(practice()).toBe("0|0");
  });
  it("offers a neutral resend for an unknown address after a broken verification link", async () => {
    const callback = new URL("/auth/confirm", appOrigin());
    callback.searchParams.set("next", "/library/bind-clove-smoke-contest");
    callback.searchParams.set("type", "signup");
    callback.searchParams.set("token_hash", "broken");
    callback.searchParams.set("error_description", "private-provider-detail");
    const response = await fetch(callback);
    const url = new URL(response.url);
    expect(url.pathname).toBe("/auth/error");
    expect(url.searchParams.has("token_hash")).toBe(false);
    expect(url.searchParams.has("error_description")).toBe(false);
    const page = parseHtml(await response.text(), response.url);
    expect(page.querySelector("main")?.textContent).not.toContain(
      "private-provider-detail",
    );
    const replacement = [...page.links].find(
      (link) => link.textContent === "Resend verification email",
    );
    const form = await renderedForm(new URL(replacement!.href), "email");
    expect(form.data.get("returnTo")).toBe("/library/bind-clove-smoke-contest");
    form.data.set("email", newTestCredentials().email);
    const result = await submit(form);
    expect(result.status).toBe(200);
    expect(
      parseHtml(await result.text()).querySelector('main [role="status"]')
        ?.textContent,
    ).toContain("If this account needs verification");
  });
  it.each([
    { resend: false, destination: "/library/bind-clove-smoke-contest" },
    { resend: true, destination: "/library/bind-clove-smoke-contest" },
    {
      resend: false,
      destination: "/library/playlists/7ecf3523-18cb-5cbe-a307-5b5cd43d1836",
    },
    {
      resend: true,
      destination:
        "/creator/playlists/7ecf3523-18cb-5cbe-a307-5b5cd43d1836/review",
    },
    { resend: false, destination: "/operator/reports" },
  ])(
    "preserves $destination through scanner reads and explicit verification (resend=$resend)",
    async ({ resend, destination }) => {
      const origin = appOrigin();
      const callback = (next: string) => {
        const url = new URL("/auth/confirm", origin);
        url.searchParams.set("next", next);
        return url.toString();
      };
      const credentials = newTestCredentials(),
        client = createLocalTestClient();
      const signup = await client.auth.signUp({
        ...credentials,
        options: {
          emailRedirectTo: callback(resend ? "/library" : destination),
        },
      });
      expect(signup.error).toBeNull();
      expect(signup.data.user?.id).toBeTruthy();
      const id = signup.data.user!.id;
      users.push({ id });
      if (resend) {
        await readEmailLink(credentials.email, "signup", "/library");
        const check = new URL("/check-email", origin);
        check.searchParams.set("returnTo", destination);
        const document = parseHtml(
          await (await fetch(check)).text(),
          check.href,
        );
        expect(document.querySelector("main")?.textContent).toMatch(
          /inbox.*spam/i,
        );
        expect(document.querySelector('input[name="email"]')).toBeNull();
        const button = document.querySelector<HTMLButtonElement>(
          'main button[name="resend"]',
        )!;
        const request = new URL(button.form!.action);
        request.searchParams.set(
          "returnTo",
          button.form!.querySelector<HTMLInputElement>(
            'input[name="returnTo"]',
          )!.value,
        );
        request.searchParams.set(button.name, button.value);
        const resendForm = await renderedForm(request, "email");
        expect(resendForm.data.get("returnTo")).toBe(destination);
        resendForm.data.set("email", credentials.email);
        await new Promise((done) => setTimeout(done, 1100));
        const result = await submit(resendForm);
        expect(result.status).toBe(200);
        expect(
          parseHtml(await result.text()).querySelector('main [role="status"]')
            ?.textContent,
        ).toContain("If this account needs verification");
      }
      const confirmation = await readEmailLink(
        credentials.email,
        "signup",
        destination,
      );
      const landing = await scanLink(confirmation);
      const firstRead = parseHtml(await (await fetch(landing)).text());
      expect(
        firstRead.querySelector('main button[type="submit"]')?.textContent,
      ).toBe("Verify email");
      const form = await renderedForm(landing, "token_hash");
      const admin = createLocalTestClient("admin");
      expect(
        (await admin.auth.admin.getUserById(id)).data.user?.email_confirmed_at,
      ).toBeFalsy();
      const response = await submit(form);
      expect(response.status).toBe(303);
      expect(
        new URL(response.headers.get("location")!, origin).toString(),
      ).toBe(`${origin}${destination}`);
      expect(response.headers.get("cache-control")).toContain("no-store");
      const cookies = cookieHeader(response);
      expect(cookies.length).toBeGreaterThan(0);
      const account = await fetch(`${origin}/api/account`, {
        headers: { Cookie: cookies },
      });
      expect(account.status).toBe(200);
      expect(await account.json()).toMatchObject({
        id,
        emailVerified: true,
        role: "learner",
      });
      if (destination.startsWith("/library/")) {
        const returned = await fetch(new URL(destination, origin), {
          headers: { Cookie: cookies },
        });
        expect(returned.status).toBe(200);
        const panel = parseHtml(await returned.text()).querySelector("dialog")!;
        if (destination.startsWith("/library/playlists/")) {
          expect(panel.textContent).toContain("TenZ — Three decisions on Bind");
          expect(panel.textContent).toContain("Start playlist");
          expect(
            panel.querySelectorAll('ol[aria-label="Play order"] li'),
          ).toHaveLength(3);
        } else {
          expect(panel.textContent).toContain("Contest the smoke at 35 HP");
          expect(panel.textContent).toContain("Start Scenario");
        }
        const history = await fetch(origin + "/api/sessions", {
          headers: { Cookie: cookies },
        });
        expect(await history.json()).toMatchObject({ sessions: [] });
      }
      // Reopening a used link stays read-only; explicit replay gets a useful error.
      const replay = await submit(
        await renderedForm(await scanLink(confirmation), "token_hash"),
      );
      expect(replay.status).toBe(200);
      const error = parseHtml(await replay.text());
      expect(error.querySelector('[role="alert"]')?.textContent).toContain(
        "invalid or expired",
      );
      expect(error.querySelector("main a")?.getAttribute("href")).toBe(
        "/check-email?returnTo=" +
          encodeURIComponent(destination) +
          "&resend=1",
      );
    },
    35_000,
  );

  it("registers through the public Playlist links and verifies back to that Playlist", async () => {
    const origin = appOrigin();
    const destination =
      "/library/playlists/7ecf3523-18cb-5cbe-a307-5b5cd43d1836";
    const query = "?returnTo=" + encodeURIComponent(destination);
    for (const path of ["/sign-in", "/sign-up"]) {
      const document = parseHtml((await page(null, path + query)).html);
      expect(document.querySelector("main")?.textContent).toContain(
        "TenZ — Three decisions on Bind",
      );
      const target = (path === "/sign-in" ? "/sign-up" : "/sign-in") + query;
      for (const section of ["nav", "main"]) {
        expect(
          document.querySelector(section + ' a[href="' + target + '"]'),
        ).toBeTruthy();
      }
    }
    const credentials = newTestCredentials();
    const form = await renderedForm(
      new URL("/sign-up" + query, origin),
      "email",
    );
    form.data.set("email", credentials.email);
    form.data.set("password", credentials.password);
    form.data.set("confirmPassword", credentials.password);
    const submitted = await submit(form);
    expect(submitted.status).toBe(303);
    const inbox = new URL(submitted.headers.get("location")!, origin);
    expect(inbox.pathname).toBe("/check-email");
    expect(inbox.searchParams.get("returnTo")).toBe(destination);
    const guidance = parseHtml(await (await fetch(inbox)).text());
    expect(guidance.querySelector("main")?.textContent).toContain(
      "TenZ — Three decisions on Bind",
    );
    expect(guidance.querySelector("input[type=email]")).toBeNull();
    const confirmation = await readEmailLink(
      credentials.email,
      "signup",
      destination,
    );
    const landing = await scanLink(confirmation);
    const mismatched = await renderedForm(landing, "token_hash");
    mismatched.data.set("type", "recovery");
    const rejected = await submit(mismatched);
    expect(rejected.status).toBe(200);
    expect(
      parseHtml(await rejected.text()).querySelector('[role="alert"]')
        ?.textContent,
    ).toContain("invalid or expired");
    const verified = await submit(await renderedForm(landing, "token_hash"));
    expect(verified.status).toBe(303);
    const account = await fetch(origin + "/api/account", {
      headers: { Cookie: cookieHeader(verified) },
    });
    expect(account.status).toBe(200);
    users.push({ id: (await account.json()).id });
    expect(new URL(verified.headers.get("location")!, origin).pathname).toBe(
      destination,
    );
  }, 35_000);

  it.each([
    "//example.org",
    "/library/../account",
    "/library/playlists/invalid",
  ])(
    "uses Library across sign-in when the requested path is unsafe or malformed (%s)",
    async (destination) => {
      const url = new URL("/sign-in", appOrigin());
      url.searchParams.set("returnTo", destination);
      const form = await renderedForm(url, "email");
      expect(form.data.get("returnTo")).toBe("/library");
      const document = parseHtml(
        (await page(null, url.pathname + url.search)).html,
      );
      for (const section of ["nav", "main"]) {
        expect(
          document.querySelector(
            section + ' a[href="/sign-up?returnTo=%2Flibrary"]',
          ),
        ).toBeTruthy();
      }
    },
  );

  it("returns to a passive preview with Resume after Scenario sign-in", async () => {
    const user = await createVerifiedTestUser();
    users.push(user);
    const scenarioId = "bind-clove-smoke-contest";
    const path = `/library/${scenarioId}`;
    const { response, data } = await api<CreateSessionResponse>(
      await loginBrowser(user),
      "/api/sessions",
      { requestId: randomUUID(), target: { kind: "scenario", scenarioId } },
    );
    expect(response.status).toBe(200);
    expect(data.created).toBe(true);

    const guest = parseHtml((await page(null, path)).html);
    const start = [...guest.links].find(
      (link) => link.textContent === "Sign in to start",
    );
    const form = await renderedForm(
      new URL(start!.getAttribute("href")!, appOrigin()),
      "email",
    );
    form.data.set("email", user.email);
    form.data.set("password", user.password);
    const signedIn = await submit(form);
    expect(signedIn.status).toBe(303);
    const destination = new URL(signedIn.headers.get("location")!, appOrigin());
    expect(destination.pathname).toBe(path);
    const saved = await fetch(destination, {
      headers: { Cookie: cookieHeader(signedIn) },
    });
    expect(saved.status).toBe(200);
    const player = parseHtml(await saved.text()).querySelector("dialog");
    expect(
      player?.querySelector(`a[href="/play/${data.session.id}"]`)?.textContent,
    ).toBe("Resume scenario");
    expect(player?.textContent).not.toContain("Play setup");
    expect(player?.textContent).not.toContain("Start Scenario");
  });

  it("requests a neutral reset, confirms once and returns to Account settings", async () => {
    const user = await createVerifiedTestUser();
    users.push(user);
    const origin = appOrigin();
    const signIn = parseHtml((await page(null, "/sign-in")).html, origin);
    const forgot = [...signIn.links].find(
      (link) => link.textContent === "Forgot password?",
    );
    expect(new URL(forgot!.href).pathname).toBe("/forgot-password");
    for (const email of [newTestCredentials().email, user.email]) {
      const request = await renderedForm(new URL(forgot!.href), "email");
      request.data.set("email", email);
      const response = await submit(request);
      expect(response.status).toBe(200);
      const requested = parseHtml(await response.text());
      expect(requested.querySelector('main [role="status"]')?.textContent).toBe(
        "If this email has an account, a password reset link is on its way.",
      );
    }
    const confirmation = await readEmailLink(
      user.email,
      "recovery",
      "/reset-password",
    );
    const landing = await scanLink(confirmation);
    const firstRead = parseHtml(await (await fetch(landing)).text());
    expect(
      firstRead.querySelector('main button[type="submit"]')?.textContent,
    ).toBe("Continue to reset password");
    const verified = await submit(await renderedForm(landing, "token_hash"));
    expect(verified.status).toBe(303);
    expect(
      new URL(verified.headers.get("location")!, appOrigin()).pathname,
    ).toBe("/reset-password");
    const cookies = cookieHeader(verified);
    const expired = await submit(await renderedForm(landing, "token_hash"));
    expect(
      parseHtml(await expired.text())
        .querySelector("main a")
        ?.getAttribute("href"),
    ).toBe("/forgot-password");
    const form = await renderedForm(
      new URL("/reset-password", appOrigin()),
      "password",
      cookies,
    );
    const password = `Changed-${user.password}`;
    form.data.set("password", password);
    form.data.set("confirmPassword", password);
    const ordinary = await loginBrowser(user);
    const ordinaryCookies = [...ordinary.jar]
      .map(([k, v]) => k + "=" + v)
      .join("; ");
    const denied = await submit(form, ordinaryCookies);
    expect(denied.status).toBe(200);
    expect(
      parseHtml(await denied.text()).querySelector("main")?.textContent,
    ).toContain("Send reset link");
    const changed = await submit(form, cookies);
    expect(changed.status).toBe(303);
    const destination = new URL(changed.headers.get("location")!, origin);
    expect(destination.pathname).toBe("/account");
    const account = await fetch(destination, {
      headers: { Cookie: cookieHeader(changed) || cookies },
    });
    expect(
      parseHtml(await account.text()).querySelector("main")?.textContent,
    ).toContain("Your password has been updated.");
    form.data.set("password", "Replayed123!");
    form.data.set("confirmPassword", "Replayed123!");
    const replay = await submit(form, cookies);
    expect(replay.status).toBe(200);
    expect(
      parseHtml(await replay.text()).querySelector("main")?.textContent,
    ).toContain("Send reset link");
    expect(
      (
        await createLocalTestClient().auth.signInWithPassword({
          email: user.email,
          password: user.password,
        })
      ).error,
    ).toBeTruthy();
    const login = await renderedForm(new URL("/sign-in", origin), "email");
    login.data.set("email", user.email);
    login.data.set("password", password);
    const signedIn = await submit(login);
    expect(signedIn.status).toBe(303);
    expect(new URL(signedIn.headers.get("location")!, origin).pathname).toBe(
      "/library",
    );
  }, 35_000);
});
