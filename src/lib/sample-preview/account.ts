import type { AccountUser } from "@/contracts/auth";

export const sampleCreator: AccountUser = {
  id: "d244858e-fe9b-47c1-9c8e-e33bc6215039",
  email: "creator@example.test",
  role: "creator",
  emailVerified: true,
  capabilities: ["learn", "create"],
  createdAt: "2026-01-01T00:00:00.000Z",
};
