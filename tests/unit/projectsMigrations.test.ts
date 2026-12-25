import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MAX_PROJECT_BYTES } from "@/shared/constants";

// Runs the real migration files against a throwaway in-process Postgres.

const MIGRATIONS = new URL("../../supabase/migrations/", import.meta.url);
const DENIED = { code: "42501" };
const CHECK_VIOLATION = { code: "23514" };
const UNIQUE_VIOLATION = { code: "23505" };

// Like Supabase: a non-superuser owns the tables, and new tables and functions are open to the API roles by default.
const SUPABASE_SETUP = `
  create role anon nologin;
  create role authenticated nologin;
  create role migration_owner nologin;
  grant usage, create on schema public to migration_owner;
  grant usage on schema public to anon, authenticated;
  alter default privileges for role migration_owner in schema public grant all on tables to anon, authenticated;
  alter default privileges for role migration_owner in schema public grant all on functions to anon, authenticated;
`;

const OLD_ID = "oldAAAA1";
const OTHER_ID = "oldBBBB2";

let db: PGlite;

/** Applies the migration whose file name starts with this number. */
async function migrate(number: string) {
  const file = readdirSync(MIGRATIONS).find((name) => name.startsWith(`${number}_`));
  if (!file) throw new Error(`No migration ${number}`);
  await db.exec(`set role migration_owner; ${readFileSync(new URL(file, MIGRATIONS), "utf8")}; reset role;`);
}

async function queryAs(role: "anon" | "authenticated", sql: string, params: unknown[] = []) {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${role}`);
    return (await tx.query(sql, params)).rows;
  });
}

// "returning 1" is what the Supabase API adds when the caller doesn't ask for the row back.
const insert = (id: string, data: unknown) =>
  queryAs("anon", "insert into public.projects (id, data) values ($1, $2) returning 1", [id, JSON.stringify(data)]);

const open = (id: string | null, role: "anon" | "authenticated" = "anon") =>
  queryAs(role, "select * from public.get_project($1)", [id]);

/** A fresh database with two canvases saved while only 0001 existed, then the later migrations. */
async function startDatabase(...laterMigrations: string[]) {
  db = new PGlite();
  await db.exec(SUPABASE_SETUP);
  await migrate("0001");
  await insert(OLD_ID, { name: "first" });
  await insert(OTHER_ID, { name: "second" });
  for (const number of laterMigrations) await migrate(number);
}

describe("after 0002, before 0003 (old and new app versions both live)", () => {
  beforeAll(() => startDatabase("0002"), 30_000);
  afterAll(() => db.close());

  it("still lets the old app version read the table", async () => {
    const rows = await queryAs("anon", "select data from public.projects where id = $1", [OLD_ID]);
    expect(rows).toEqual([{ data: { name: "first" } }]);
  });

  it("lets the new app version open a canvas through the function", async () => {
    expect(await open(OLD_ID)).toEqual([{ data: { name: "first" } }]);
  });

  it("does not let authenticated call the function", async () => {
    await expect(open(OLD_ID, "authenticated")).rejects.toMatchObject(DENIED);
  });
});

describe("after 0003", () => {
  beforeAll(() => startDatabase("0002", "0003"), 30_000);
  afterAll(() => db.close());

  describe("reading as anon", () => {
    it("cannot list canvases", async () => {
      await expect(queryAs("anon", "select * from public.projects")).rejects.toMatchObject(DENIED);
      await expect(queryAs("anon", "select id from public.projects")).rejects.toMatchObject(DENIED);
      await expect(queryAs("anon", "select count(*) from public.projects")).rejects.toMatchObject(DENIED);
    });

    it("cannot read the table by id", async () => {
      await expect(
        queryAs("anon", "select data from public.projects where id = $1", [OLD_ID]),
      ).rejects.toMatchObject(DENIED);
    });

    it("opens exactly the canvas with that id, including ones made before the migrations", async () => {
      expect(await open(OLD_ID)).toEqual([{ data: { name: "first" } }]);
      expect(await open(OTHER_ID)).toEqual([{ data: { name: "second" } }]);
    });

    it.each([
      ["an unknown id", "zzzzzzzz"],
      ["null", null],
      ["an empty string", ""],
      ["%", "%"],
      ["a prefix with %", "old%"],
      ["eight underscores", "________"],
      ["*", "*"],
      ["a regular expression", ".*"],
      ["different letter case", OLD_ID.toLowerCase()],
      ["extra spaces", `${OLD_ID} `],
      ["an SQL injection attempt", "' or '1'='1"],
    ])("returns nothing for %s", async (_name, id) => {
      expect(await open(id)).toEqual([]);
    });
  });

  describe("creating as anon", () => {
    it("saves a canvas that can be opened again", async () => {
      expect(await insert("newCCCC3", { name: "third" })).toHaveLength(1);
      expect(await open("newCCCC3")).toEqual([{ data: { name: "third" } }]);
    });

    it("reports a taken id and keeps the first canvas", async () => {
      await expect(insert(OLD_ID, { name: "thief" })).rejects.toMatchObject(UNIQUE_VIOLATION);
      expect(await open(OLD_ID)).toEqual([{ data: { name: "first" } }]);
    });

    it("accepts data of exactly the size limit and rejects one byte more", async () => {
      // {"pad": "xxx…"} prints as 11 bytes plus the padding.
      const pad = "x".repeat(MAX_PROJECT_BYTES - 11);
      expect(await insert("fullDDD4", { pad })).toHaveLength(1);
      await expect(insert("overEEE5", { pad: `${pad}x` })).rejects.toMatchObject(CHECK_VIOLATION);
    });

    it.each(["short", "has-dash", "toolong123", ""])("rejects the malformed id %j", async (id) => {
      await expect(insert(id, { name: "bad id" })).rejects.toMatchObject(CHECK_VIOLATION);
    });
  });

  it("does not let anon update or delete", async () => {
    await expect(queryAs("anon", "update public.projects set version = 99")).rejects.toMatchObject(DENIED);
    await expect(queryAs("anon", "delete from public.projects")).rejects.toMatchObject(DENIED);
    expect(await open(OLD_ID)).toEqual([{ data: { name: "first" } }]);
  });

  it("gives authenticated no access at all", async () => {
    await expect(queryAs("authenticated", "select * from public.projects")).rejects.toMatchObject(DENIED);
    await expect(open(OLD_ID, "authenticated")).rejects.toMatchObject(DENIED);
  });

  it("keeps the function read-only with an empty search_path", async () => {
    const { rows } = await db.query(
      "select provolatile, prosecdef, proconfig from pg_proc where oid = 'public.get_project(text)'::regprocedure",
    );
    expect(rows).toEqual([{ provolatile: "s", prosecdef: true, proconfig: ['search_path=""'] }]);
  });
});
