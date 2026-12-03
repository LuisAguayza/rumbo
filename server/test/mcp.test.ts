// Los tokens personales del MCP: cómo se guardan, npm run token y los del seed.

import { execFileSync } from "node:child_process";
import path from "node:path";
import { eq } from "drizzle-orm";
import { describe, expect } from "vitest";
import { createApiToken, hashToken } from "../src/auth.ts";
import { api_tokens, users } from "../src/db/schema.ts";
import { DEV_TOKENS } from "../src/seed.ts";
import { dropDb, seededDb, test } from "./helpers.ts";

describe("authentication", () => {
  test("only the SHA-256 of the token is stored", ({ db, makeUser }) => {
    const { token, row } = createApiToken(db, makeUser().id, "Tests");
    expect(token).toMatch(/^rumbo_[\w-]{43}$/);
    expect(row.token_hash).toBe(hashToken(token));
    expect(row.prefix).toBe(token.slice(0, 12));
  });
});

describe("npm run token", () => {
  const script = path.join(import.meta.dirname, "..", "src", "token.ts");

  function run(databasePath: string, args: string[]): { status: number; stdout: string; stderr: string } {
    try {
      const stdout = execFileSync(process.execPath, [script, ...args], {
        env: { ...process.env, RUMBO_DATABASE_PATH: databasePath },
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      });
      return { status: 0, stdout, stderr: "" };
    } catch (error) {
      const failed = error as { status: number; stdout: string; stderr: string };
      return { status: failed.status, stdout: failed.stdout, stderr: failed.stderr };
    }
  }

  test("creates a token for an active user and prints it once", ({ db, makeUser }) => {
    const user = makeUser("jorge@rumbo.ec");
    const file = db.$client.location() as string;
    const result = run(file, ["jorge@rumbo.ec", "Claude Code de Jorge"]);
    expect(result.status).toBe(0);
    const token = /rumbo_[\w-]{43}/.exec(result.stdout)?.[0];
    expect(token).toBeDefined();
    const row = db.select().from(api_tokens).where(eq(api_tokens.token_hash, hashToken(token as string))).get();
    expect(row).toMatchObject({ user_id: user.id, name: "Claude Code de Jorge" });
  });

  test("fails without creating anything for an unknown or inactive user", ({ db, makeUser }) => {
    makeUser("inactivo@rumbo.ec", { active: false });
    const file = db.$client.location() as string;
    for (const email of ["nadie@rumbo.ec", "inactivo@rumbo.ec"]) {
      const result = run(file, [email, "Prueba"]);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain(`No hay un usuario activo con el correo ${email}`);
    }
    expect(db.select().from(api_tokens).all()).toEqual([]);
  });

  test("asks for both arguments", ({ db }) => {
    const result = run(db.$client.location() as string, ["solo@rumbo.ec"]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Uso: npm run token");
  });
});

test("the seed gives each demo user its fixed token", async () => {
  const seeded = await seededDb();
  try {
    for (const [email, token] of Object.entries(DEV_TOKENS)) {
      const row = seeded
        .select({ email: users.email })
        .from(api_tokens)
        .innerJoin(users, eq(users.id, api_tokens.user_id))
        .where(eq(api_tokens.token_hash, hashToken(token)))
        .get();
      expect(row?.email).toBe(email);
    }
  } finally {
    dropDb(seeded);
  }
});
