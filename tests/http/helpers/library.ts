import { expect } from "vitest";
import type { SessionSnapshot } from "@/contracts/session";
import { page, type Browser } from "./browser";
import { parseHtml } from "./html.mjs";

export async function expectLibraryResume(
  browser: Browser,
  session: SessionSnapshot | null,
) {
  const { html, response } = await page(browser, "/library");
  expect(response.status).toBe(200);
  const document = parseHtml(html);
  const sections = document.querySelectorAll(
    'section[aria-label="Continue Your Sessions"]',
  );
  expect(sections).toHaveLength(session ? 1 : 0);
  if (session) {
    expect(sections[0].textContent).toContain(session.title);
    const links = sections[0].querySelectorAll("a");
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute("href")).toBe(`/play/${session.id}`);
  }
}
