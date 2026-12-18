import { chromium, type BrowserContext } from "playwright-core";

export function launchChrome() {
  return chromium.launch({
    channel: "chrome",
    executablePath: process.env.WYP_CHROME_PATH,
  });
}

export function restrictToApp(context: BrowserContext, origin: string) {
  return context.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin
      ? route.continue()
      : route.abort(),
  );
}
