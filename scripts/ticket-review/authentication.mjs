import { confirmationLink } from "./email.mjs";
import { matchesPage } from "./scope.mjs";
import { verificationStarts } from "./fixtures.mjs";

export async function authentication(args, account, secrets, { cli, run, target, env, signal, pages, routes }) {
  const recovery = account?.name === "auth-recovery";
  if ((!recovery && account?.name !== "auth-verification") ||
      args.length > (recovery || args[0] === "mail-open" ? 3 : 2))
    throw Error("Use a current authentication handle.");
  const resend = ["expired", "consumed", "resend"].includes(account.role);
  const destination = recovery ? "/reset-password" :
    verificationStarts[resend ? "scenario" : account.role];
  const origin = env.SUPABASE_TEST_APP_URL;
  if (args[0] === "auth-fill") {
    const { email, password, replacement } = account.actor;
    const forms = {
      login: ["/sign-in", { email, password }],
      new: ["/sign-in", { email, password: replacement }],
      request: ["/forgot-password", { email }],
      reset: ["/reset-password", { password: replacement, confirmPassword: replacement }],
      mismatch: ["/reset-password", { password: replacement, confirmPassword: password }],
    };
    const mode = args[2] ?? "login";
    if (!Object.hasOwn(forms, mode)) throw Error("Unknown form.");
    const [form, fields] = recovery ? forms[mode] : resend
      ? ["/check-email", { email }]
      : ["/sign-up", { email, password, confirmPassword: password }];
    if (!matchesPage(pages, routes, form) || (!recovery && !matchesPage(pages, routes, destination)))
      throw Error("Form outside ticket scope.");
    try {
      const filled = await cli("--raw", "run-code", `async page => {
        if (page.url().split(/[?#]/)[0] !== ${JSON.stringify(origin + form)}) return false;
        for (const [name, value] of Object.entries(${JSON.stringify(fields)}))
          await page.locator('input[name="' + name + '"]').fill(value);
        return true;
      }`);
      if (JSON.parse(filled) !== true) throw Error();
      return "Filled form. Submit explicitly.";
    } catch {
      throw Error("Open the form on " + form + " first.");
    }
  }
  if (![destination, "/auth/confirm", "/auth/confirm-email"].every(path => matchesPage(pages, routes, path)))
    throw Error("Mail outside ticket scope.");
  const kind = recovery ? "recovery" : "signup";
  if (args.length === 3 && !["example", "replay"].includes(args[2])) throw Error("Unknown mail option.");
  try {
    const link = args[2] === "example" ? account.actor.example :
      args[2] === "replay" ? account.lastLink : await run(
      process.execPath,
      ["--import", "tsx", "scripts/ticket-review/prepare.ts", "mail", account.name],
      { cwd: target.workspace, env, signal, capture: true,
        input: JSON.stringify({ email: account.actor.email, destination }) },
    );
    const url = confirmationLink(link, origin, kind, destination);
    if (!url) throw Error();
    secrets.add(url.searchParams.get("token_hash"));
    const opened = await cli("--raw", "run-code", `async page => {
      await page.goto(${JSON.stringify(url.href)});
      return true;
    }`);
    if (JSON.parse(opened) !== true) throw Error();
    account.lastLink = url.href;
    const token = url.searchParams.get("token_hash");
    account.deliveries ??= new Set();
    if (account.actor.example)
      account.deliveries.add(new URL(account.actor.example).searchParams.get("token_hash"));
    account.deliveries.add(token);
    const number = [...account.deliveries].indexOf(token) + 1;
    return `Opened local ${kind} mail for ${account.role}, delivery ${number}. Confirm explicitly.`;
  } catch {
    throw Error("No matching " + kind + " delivery.");
  }
}
