import { chromium, type BrowserContext } from "playwright-core";

export function launchChrome() {
  return chromium.launch({
    channel: "chrome",
    // Keep the localhost cookie origin while connecting to Next's verified IPv4 listener.
    args: ["--host-resolver-rules=MAP localhost 127.0.0.1"],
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
