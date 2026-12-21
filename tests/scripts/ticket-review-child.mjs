import { randomBytes } from "node:crypto";
import { ticketReview } from "../../scripts/ticket-review/session.mjs";

const target = JSON.parse(process.argv[2]);
const containers = [];
await ticketReview(target.workspace + "/ticket.md")(
  target,
  {
    SUPABASE_TEST_APP_URL: "http://localhost:3100",
    SUPABASE_TEST_URL: "http://127.0.0.1:55321",
  },
  {
    async run(command, args) {
      if (command !== "docker") throw Error("Expected docker");
      if (args[0] === "build") return "sha256:" + "a".repeat(64);
      if (args[0] === "create") {
        const labels = {};
        args.forEach((arg, index) => {
          if (arg !== "--label") return;
          const label = args[index + 1];
          const equals = label.indexOf("=");
          labels[label.slice(0, equals)] = label.slice(equals + 1);
        });
        const id = randomBytes(32).toString("hex");
        containers.push({ id, labels });
        return id;
      }
      if (args.includes("open")) process.send(containers);
      return "";
    },
  },
);
