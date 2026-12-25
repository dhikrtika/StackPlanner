import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MAX_PROJECT_BYTES } from "@/shared/constants";

// Runs the real migration files against a throwaway in-process Postgres.

const MIGRATIONS = new URL("../../supabase/migrations/", import.meta.url);
const DENIED = { code: "42501" };
const CHECK_VIOLATION = { code: "23514" };
const UNIQUE_VIOLATION = { code: "23505" };

// Like Supabase: a non-superuser owns the tables. "stranger" has only what PUBLIC has.
const ROLES = `
  create role anon nologin;
  create role authenticated nologin;
  create role stranger nologin;
  create role migration_owner nologin;
  grant usage, create on schema public to migration_owner;
  grant usage on schema public to anon, authenticated, stranger;
`;

// Supabase's usual defaults: new tables and functions are open to the API roles.
const OPEN_DEFAULTS = `
  alter default privileges for role migration_owner in schema public grant all on tables to anon, authenticated;
  alter default privileges for role migration_owner in schema public grant all on functions to anon, authenticated;
`;

// A stricter project: nobody may run a new function until it is granted.
const NO_DEFAULTS = "alter default privileges for role migration_owner revoke execute on functions from public;";

const OLD_ID = "oldAAAA1";
const OTHER_ID = "oldBBBB2";
const FIRST = [{ data: { name: "first" } }];

type Role = "anon" | "authenticated" | "stranger";

let db: PGlite;

function readMigration(number: string): string {
  const file = readdirSync(MIGRATIONS).find((name) => name.startsWith(`${number}_`));
  if (!file) throw new Error(`No migration ${number}`);
  return readFileSync(new URL(file, MIGRATIONS), "utf8");
}

const runAsOwner = (sql: string) => db.exec(`set role migration_owner; ${sql}; reset role;`);

async function queryAs(role: Role, sql: string, params: unknown[] = []) {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${role}`);
    return (await tx.query(sql, params)).rows;
  });
}

// "returning 1" is what the Supabase API adds when the caller doesn't ask for the row back.
const insert = (id: string, data: unknown) =>
  queryAs("anon", "insert into public.projects (id, data) values ($1, $2) returning 1", [id, JSON.stringify(data)]);

/** Many candidate ids plus a malformed last row: the error used to tell whether any of the ids exists. */
const bulkInsert = (ids: string[]) =>
  queryAs("anon", "insert into public.projects (id, data) select unnest($1::text[]), '{}'", [[...ids, "bad"]]);

const upsert = (id: string) =>
  queryAs(
    "anon",
    `insert into public.projects (id, data) values ($1, '{"name": "thief"}')
     on conflict (id) do update set data = excluded.data`,
    [id],
  );

const open = (id: string | null, role: Role = "anon") => queryAs(role, "select * from public.get_project($1)", [id]);

const create = (id: string | null, data: unknown, role: Role = "anon") =>
  queryAs(role, "select public.create_project($1, $2, 2) as result", [id, JSON.stringify(data)]);

/** A fresh database with two canvases saved while only 0001 existed, then the later migrations. */
async function startDatabase(laterMigrations: string[], defaults = OPEN_DEFAULTS) {
  db = new PGlite();
  await db.exec(ROLES + defaults);
  await runAsOwner(readMigration("0001"));
  await insert(OLD_ID, { name: "first" });
  await insert(OTHER_ID, { name: "second" });
  for (const number of laterMigrations) await runAsOwner(readMigration(number));
}

// {"pad": "xxx…"} prints as 11 bytes plus the padding.
const padToLimit = "x".repeat(MAX_PROJECT_BYTES - 11);
const MALFORMED_IDS = ["short", "has-dash", "toolong123", ""];

function itRefusesChangesToSavedCanvases() {
  it("does not let anon update, upsert, delete or truncate", async () => {
    await expect(queryAs("anon", "update public.projects set version = 99")).rejects.toMatchObject(DENIED);
    await expect(upsert(OLD_ID)).rejects.toMatchObject(DENIED);
    await expect(queryAs("anon", "delete from public.projects")).rejects.toMatchObject(DENIED);
    await expect(queryAs("anon", "truncate public.projects")).rejects.toMatchObject(DENIED);
    expect(await open(OLD_ID)).toEqual(FIRST);
  });
}

function itRefusesOtherRoles() {
  it.each(["authenticated", "stranger"] as const)("gives %s no access at all", async (role) => {
    await expect(queryAs(role, "select * from public.projects")).rejects.toMatchObject(DENIED);
    await expect(open(OLD_ID, role)).rejects.toMatchObject(DENIED);
    await expect(create("roleXXX1", { name: "no" }, role)).rejects.toMatchObject(DENIED);
  });
}

describe("after 0002, before 0003 (old and new app versions both live)", () => {
  beforeAll(() => startDatabase(["0002"]), 30_000);
  afterAll(() => db.close());

  it("still lets the old app version read the table", async () => {
    expect(await queryAs("anon", "select data from public.projects where id = $1", [OLD_ID])).toEqual(FIRST);
  });

  it("still lets the old app version insert, with the same checks", async () => {
    expect(await insert("viaOLD01", { name: "old app" })).toHaveLength(1);
    await expect(insert(OLD_ID, { name: "thief" })).rejects.toMatchObject(UNIQUE_VIOLATION);
    await expect(insert("overOLD2", { pad: `${padToLimit}x` })).rejects.toMatchObject(CHECK_VIOLATION);
    for (const id of MALFORMED_IDS) await expect(insert(id, {})).rejects.toMatchObject(CHECK_VIOLATION);
  });

  it("lets the new app version open and create through the functions", async () => {
    expect(await open(OLD_ID)).toEqual(FIRST);
    await create("viaNEW01", { name: "new app" });
    expect(await open("viaNEW01")).toEqual([{ data: { name: "new app" } }]);
  });

  itRefusesOtherRoles();
  itRefusesChangesToSavedCanvases();
});

describe("after 0003", () => {
  beforeAll(() => startDatabase(["0002", "0003"]), 30_000);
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
      expect(await open(OLD_ID)).toEqual(FIRST);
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
    it("cannot insert into the table, one row or many", async () => {
      await expect(insert("newCCCC3", { name: "third" })).rejects.toMatchObject(DENIED);
      await expect(bulkInsert(["newCCCC3", "newDDDD4"])).rejects.toMatchObject(DENIED);
    });

    it("gives the same answer to a bulk insert whether or not one of the ids exists", async () => {
      const errorOf = (ids: string[]) =>
        bulkInsert(ids).then(
          () => "saved",
          (error: { code: string; message: string }) => [error.code, error.message],
        );
      const withRealId = await errorOf(["guessAA1", OLD_ID, "guessBB2"]);
      expect(withRealId).toEqual(await errorOf(["guessAA1", "guessCC3", "guessBB2"]));
      expect(withRealId).toEqual([DENIED.code, expect.any(String)]);
    });

    it("saves one canvas that can be opened again, and returns nothing", async () => {
      expect(await create("newCCCC3", { name: "third" })).toEqual([{ result: null }]);
      expect(await open("newCCCC3")).toEqual([{ data: { name: "third" } }]);
      const { rows } = await db.query("select version from public.projects where id = 'newCCCC3'");
      expect(rows).toEqual([{ version: 2 }]);
    });

    it("reports a taken id and keeps the first canvas", async () => {
      await expect(create(OLD_ID, { name: "thief" })).rejects.toMatchObject(UNIQUE_VIOLATION);
      expect(await open(OLD_ID)).toEqual(FIRST);
    });

    it("accepts data of exactly the size limit and rejects one byte more", async () => {
      await create("fullDDD4", { pad: padToLimit });
      expect(await open("fullDDD4")).toEqual([{ data: { pad: padToLimit } }]);
      await expect(create("overEEE5", { pad: `${padToLimit}x` })).rejects.toMatchObject(CHECK_VIOLATION);
      expect(await open("overEEE5")).toEqual([]);
    });

    it.each(MALFORMED_IDS)("rejects the malformed id %j", async (id) => {
      await expect(create(id, { name: "bad id" })).rejects.toMatchObject(CHECK_VIOLATION);
    });

    it("rejects a list of canvases", async () => {
      await expect(create("listFFF6", [{ name: "one" }, { name: "two" }])).rejects.toMatchObject(CHECK_VIOLATION);
    });
  });

  itRefusesOtherRoles();
  itRefusesChangesToSavedCanvases();

  // Either one alone already refuses anon, so check both layers.
  it("leaves no policy and no table rights for anon", async () => {
    const rights = ["select", "insert", "update", "delete", "truncate", "references", "trigger"];
    const { rows } = await db.query(
      `select (select count(*)::int from pg_policies where tablename = 'projects') as policies,
              array(select r from unnest($1::text[]) r where has_table_privilege('anon', 'public.projects', r)) as rights`,
      [rights],
    );
    expect(rows).toEqual([{ policies: 0, rights: [] }]);
  });

  // Supabase's GraphQL API can call a function many times in one request, but it skips functions that
  // return void or a set of plain values (prorows 1 would count as a single value).
  it("keeps the functions' safe settings and return types", async () => {
    const { rows } = await db.query(
      `select proname, provolatile, prosecdef, proconfig, prorettype::regtype::text as returns, prorows
       from pg_proc where pronamespace = 'public'::regnamespace order by proname`,
    );
    const safe = { prosecdef: true, proconfig: ['search_path=""'] };
    expect(rows).toEqual([
      { proname: "create_project", provolatile: "v", returns: "void", prorows: 0, ...safe },
      { proname: "get_project", provolatile: "s", returns: "jsonb", prorows: 1000, ...safe },
    ]);
  });
});

describe("undoing 0003 with the SQL in its comment", () => {
  beforeAll(() => startDatabase(["0002", "0003"]), 30_000);
  afterAll(() => db.close());

  it("lets the old app version read and insert again", async () => {
    // The undo SQL is the part of the comment indented by three spaces.
    const undo = [...readMigration("0003").matchAll(/^-- {3}(.+)$/gm)].map((match) => match[1]).join("\n");
    await runAsOwner(undo);
    expect(await queryAs("anon", "select data from public.projects where id = $1", [OLD_ID])).toEqual(FIRST);
    expect(await insert("undoGGG7", { name: "after undo" })).toHaveLength(1);
    expect(await open("undoGGG7")).toEqual([{ data: { name: "after undo" } }]);
  });
  itRefusesChangesToSavedCanvases();
});

describe("a database that grants nothing on new functions by default", () => {
  beforeAll(() => startDatabase(["0002", "0003"], NO_DEFAULTS), 30_000);
  afterAll(() => db.close());

  it("still lets anon open and create canvases", async () => {
    expect(await open(OLD_ID)).toEqual(FIRST);
    await create("strictH8", { name: "strict" });
    expect(await open("strictH8")).toEqual([{ data: { name: "strict" } }]);
  });
});
