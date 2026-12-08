import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { resolve, join } from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { isReviewedPlaceholder, verifyLegacyEvidence, readBaseline } from "./legacy-migration-evidence.mjs";

export const PROJECT = "qtmvausduxiqcguckfql";
export const CANDIDATE = "319aba7a27d182c5ec12b2a5a6bde940c7cb8d01";
export const PUSH_MIGRATIONS = [
  "20261207140000_web_push_subscriptions",
  "20261207150000_web_push_dispatch",
  "20261207160000_push_work_gate",
];

export function validateTarget(value, direct = false) {
  let url;
  try { url = new URL(value); } catch { throw new Error("Missing or invalid database secret."); }
  const port = url.port || "5432";
  const user = decodeURIComponent(url.username);
  const correctDirect = url.hostname === "db." + PROJECT + ".supabase.co";
  const correctPooler = /^aws-[0-9]+-[a-z0-9-]+\.pooler\.supabase\.com$/.test(url.hostname) && user.endsWith("." + PROJECT);
  if (!["postgres:", "postgresql:"].includes(url.protocol) ||
      !(correctDirect || correctPooler) || url.pathname !== "/postgres" ||
      !url.password || !user || url.hash ||
      (direct ? port !== "5432" : !["5432", "6543"].includes(port))) {
    throw new Error("Database target does not match the approved PtahX project.");
  }
  for (const key of url.searchParams.keys()) {
    if (!["sslmode", "pgbouncer", "connection_limit", "connect_timeout", "pool_timeout", "schema"].includes(key)) {
      throw new Error("Unsupported database URL option.");
    }
  }
  if (url.searchParams.get("schema") && url.searchParams.get("schema") !== "public") throw new Error("Unexpected schema.");
  if (direct && url.searchParams.get("pgbouncer") === "true") throw new Error("Migration requires a direct/session-mode connection.");
  if (url.searchParams.has("sslmode") && !["require", "verify-ca", "verify-full"].includes(url.searchParams.get("sslmode"))) throw new Error("TLS is required.");
  // Build a connection URL without options that can override TLS or redirect the host.
  // The secret is never printed or passed as a command-line argument.
  url.search = "";
  return url;
}

export function validateHistory(expected, rows, complete = false, legacyVerified = false) {
  const finished = new Set();
  for (const row of rows) {
    if (!row.finished_at || row.rolled_back_at || finished.has(row.migration_name) ||
        !expected.has(row.migration_name) ||
        (expected.get(row.migration_name) !== row.checksum &&
          !(legacyVerified && isReviewedPlaceholder(row.migration_name,row.checksum)))) throw new Error("Migration history is not a clean checksum match.");
    finished.add(row.migration_name);
  }
  const pending = [...expected.keys()].filter(name => !finished.has(name));
  if (pending.some(name => !PUSH_MIGRATIONS.includes(name)) ||
      (complete && pending.length) ||
      (!complete && pending.length !== 0 && (pending.length !== PUSH_MIGRATIONS.length || PUSH_MIGRATIONS.some(name => !pending.includes(name))))) {
    throw new Error("Unexpected or partially applied migrations; stop for review.");
  }
  return pending.length;
}

async function inspect(client, expected, complete = false, baseline = null, mode = "preflight") {
  const { rows } = await client.query('SELECT migration_name, checksum, finished_at, rolled_back_at FROM public."_prisma_migrations"');
  const placeholders = rows.filter(row => expected.has(row.migration_name) && expected.get(row.migration_name) !== row.checksum && isReviewedPlaceholder(row.migration_name,row.checksum));
  if (placeholders.length) {
    await verifyLegacyEvidence(client,baseline);
    if (mode === "apply" && !(process.env.LEGACY_REVIEW_REFERENCE ?? "").trim()) throw new Error("Known legacy placeholders require explicit operator review reference.");
    console.log("Known legacy placeholders match clean schema and data checks; original SQL provenance remains unverified.");
  }
  const pending = validateHistory(expected, rows, complete, placeholders.length > 0);
  const schema = (await client.query(`SELECT to_regclass('public."WebPushSubscription"') IS NOT NULL AS subscriptions,
    to_regclass('public."WebPushDispatch"') IS NOT NULL AS dispatch,
    to_regprocedure('ptahx_internal.has_push_work(timestamp without time zone)') IS NOT NULL AS work_gate`)).rows[0];
  if (pending ? Object.values(schema).some(Boolean) : !Object.values(schema).every(Boolean)) throw new Error("Migration history and push schema disagree.");
  if (!pending) {
    const grants = (await client.query(`SELECT
      bool_and(c.relrowsecurity AND NOT row_security_active(c.oid)
        AND has_table_privilege(c.oid,'SELECT') AND has_table_privilege(c.oid,'INSERT')
        AND has_table_privilege(c.oid,'UPDATE') AND has_table_privilege(c.oid,'DELETE')) AS runtime_ok
      FROM pg_class c WHERE c.oid IN ('public."WebPushSubscription"'::regclass,'public."WebPushDispatch"'::regclass)`)).rows[0];
    if (!grants.runtime_ok) throw new Error("Push runtime role cannot use protected tables.");
    const leaked = (await client.query(`SELECT EXISTS (
      SELECT 1 FROM pg_roles r CROSS JOIN pg_class c
      WHERE r.rolname IN ('anon','authenticated') AND c.oid IN ('public."WebPushSubscription"'::regclass,'public."WebPushDispatch"'::regclass)
      AND (has_table_privilege(r.oid,c.oid,'SELECT') OR has_table_privilege(r.oid,c.oid,'INSERT')
      OR has_table_privilege(r.oid,c.oid,'UPDATE') OR has_table_privilege(r.oid,c.oid,'DELETE')
      OR has_schema_privilege(r.oid,'ptahx_internal','USAGE')
      OR has_function_privilege(r.oid,'ptahx_internal.has_push_work(timestamp without time zone)','EXECUTE'))
      ) AS exposed`)).rows[0];
    if (leaked.exposed) throw new Error("Browser roles can access private push infrastructure.");
    await client.query("SELECT ptahx_internal.has_push_work(timezone('UTC',now()))");
  }
  return pending;
}

async function main() {
  const candidate = resolve(process.argv[2] ?? "candidate");
  const mode = process.env.PUSH_MIGRATION_MODE ?? "preflight";
  if (!["preflight", "apply"].includes(mode)) throw new Error("Invalid operation.");
  if (process.env.CONFIRM_PROJECT !== PROJECT) throw new Error("Project confirmation is required.");
  if (mode === "apply" && !(process.env.BACKUP_REFERENCE ?? "").trim()) throw new Error("Operator must confirm a recent recoverable backup.");
  const head = spawnSync("git", ["rev-parse", "HEAD"], { cwd: candidate, encoding: "utf8" });
  if (head.status !== 0 || head.stdout.trim() !== CANDIDATE) throw new Error("Candidate is not the reviewed commit.");
  const direct = validateTarget(process.env.DIRECT_URL, true);
  const runtime = validateTarget(process.env.DATABASE_URL);
  const root = join(candidate, "prisma", "migrations");
  const expected = new Map(readdirSync(root,{withFileTypes:true}).filter(e=>e.isDirectory()).map(e=>[e.name,createHash("sha256").update(readFileSync(join(root,e.name,"migration.sql"))).digest("hex")]));
  if (expected.size !== 29 || PUSH_MIGRATIONS.some(name => !expected.has(name))) throw new Error("Unexpected candidate migration manifest.");
  const require = createRequire(join(candidate,"package.json"));
  const { Client } = require("pg");
  const baseline = readBaseline(process.env.LEGACY_BASELINE_FILE);
  const probe = async (url, complete) => {
    const client = new Client({connectionString:url.toString(),ssl:{rejectUnauthorized:true},connectionTimeoutMillis:10000,query_timeout:15000});
    try {
      await client.connect();
      await client.query("BEGIN READ ONLY");
      return await inspect(client,expected,complete,baseline,mode);
    } finally { await client.end().catch(()=>{}); }
  };
  const pending = await probe(direct,false);
  if (await probe(runtime,false) !== pending) throw new Error("Runtime and migration database state disagree.");
  console.log("Target and migration checksum preflight passed. Pending push migrations:",pending);
  if (mode !== "apply" || !pending) return;
  const migrationUrl = new URL(direct);
  migrationUrl.searchParams.set("sslmode","require");
  const result = spawnSync("npm", ["run","db:migrate"], {
    cwd:candidate,stdio:"ignore",timeout:180000,
    env:{...process.env,DIRECT_URL:migrationUrl.toString(),DATABASE_URL:migrationUrl.toString(),PERX_ALLOW_REMOTE_DATABASE_COMMAND:"i-understand-this-targets-remote-data"},
  });
  if (result.status !== 0) throw new Error("Prisma migration failed; inspect database migration state before any retry.");
  await probe(direct,true);
  await probe(runtime,true);
  console.log("All three push migrations and runtime grants verified. Push is still disabled.");
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch(() => {
    // Do not emit database driver errors or credentials into workflow logs.
    console.error("Production push migration stopped. Check target, backup confirmation, legacy schema evidence/review, migration checksums, TLS and role grants; do not retry blindly.");
    process.exitCode = 1;
  });
}
