import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";

export const LEGACY_PLACEHOLDERS = Object.freeze({
  "20260727192900_add_master_admin_role_enum": "0".repeat(64),
  "20260802120000_messaging_deal_versions_payment_readiness": "1".repeat(64),
});

export function isReviewedPlaceholder(name, checksum) {
  return Object.hasOwn(LEGACY_PLACEHOLDERS, name) && LEGACY_PLACEHOLDERS[name] === checksum;
}

// Compare the complete catalog definitions of the structures touched by the
// two historical migrations. Canonical search_path, ordering and PostgreSQL
// version reduce presentation differences. Any extra/missing definition stops
// the rollout. This establishes structural equivalence, not proof of the
// exact SQL run in August.
export const LEGACY_SCHEMA_SQL = `
WITH tables AS (
  SELECT c.oid, c.relname::text AS name FROM pg_class c
  JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND c.relkind='r' AND c.relname IN
    ('ProposalVersion','ProposalVersionMilestone','ConversationEvent',
     'ConversationParticipant','Deal','DealMilestone','Approval','Release')
), definitions AS (
  SELECT 'table' AS kind, name AS identity, 'present' AS definition FROM tables
  UNION ALL
  SELECT 'column', t.name||'.'||a.attname,
    jsonb_build_array(format_type(a.atttypid,a.atttypmod),a.attnotnull,
      a.attidentity,a.attgenerated,pg_get_expr(d.adbin,d.adrelid))::text
  FROM tables t JOIN pg_attribute a ON a.attrelid=t.oid AND a.attnum>0 AND NOT a.attisdropped
  LEFT JOIN pg_attrdef d ON d.adrelid=t.oid AND d.adnum=a.attnum
  UNION ALL
  SELECT 'constraint',t.name||'.'||c.conname,
    jsonb_build_array(pg_get_constraintdef(c.oid,false),c.convalidated,c.condeferrable,c.condeferred)::text
  FROM tables t JOIN pg_constraint c ON c.conrelid=t.oid
  UNION ALL
  SELECT 'index',t.name||'.'||c.relname,
    jsonb_build_array(pg_get_indexdef(i.indexrelid,0,false),i.indisvalid,i.indisready)::text
  FROM tables t JOIN pg_index i ON i.indrelid=t.oid JOIN pg_class c ON c.oid=i.indexrelid
  UNION ALL
  SELECT 'trigger',t.name||'.'||g.tgname,
    jsonb_build_array(pg_get_triggerdef(g.oid,false),g.tgenabled)::text
  FROM tables t JOIN pg_trigger g ON g.tgrelid=t.oid WHERE NOT g.tgisinternal
  UNION ALL
  SELECT 'function',p.proname::text,pg_get_functiondef(p.oid)
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.proname IN
    ('enforce_proposal_version_immutability','enforce_proposal_version_milestone_immutability')
  UNION ALL
  SELECT 'enum',t.typname::text,jsonb_agg(e.enumlabel::text ORDER BY e.enumsortorder)::text
  FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace JOIN pg_enum e ON e.enumtypid=t.oid
  WHERE n.nspname='public' AND t.typname IN
    ('RoleName','ProposalVersionStatus','ConversationEventType','DealSettlementMode')
  GROUP BY t.typname
)
SELECT encode(sha256(convert_to(jsonb_agg(jsonb_build_array(kind,identity,definition)
  ORDER BY kind COLLATE "C",identity COLLATE "C",definition COLLATE "C")::text,'UTF8')),'hex') AS fingerprint,
  count(*) FILTER (WHERE kind='table')::int AS tables,
  count(*) FILTER (WHERE kind='function')::int AS functions,
  count(*) FILTER (WHERE kind='enum')::int AS enums
FROM definitions
`;

export async function fingerprintLegacySchema(client) {
  await client.query("SET LOCAL search_path = pg_catalog");
  const result = (await client.query(LEGACY_SCHEMA_SQL)).rows[0];
  if (!result || result.tables !== 8 || result.functions !== 2 || result.enums !== 4 ||
      !/^[0-9a-f]{64}$/.test(result.fingerprint)) throw new Error("Legacy catalog is incomplete.");
  return result.fingerprint;
}

export async function verifyLegacyEvidence(client, baseline) {
  if (typeof baseline !== "string" || !/^[0-9a-f]{64}$/.test(baseline) ||
      await fingerprintLegacySchema(client) !== baseline) {
    throw new Error("Legacy schema does not match clean migration baseline.");
  }
  const result = (await client.query(`SELECT
    NOT EXISTS (SELECT 1 FROM public."Deal" d LEFT JOIN public."ProposalVersion" v
      ON v.id=d."proposalVersionId" AND v."proposalId"=d."proposalId" WHERE v.id IS NULL) AS deal_versions_ok,
    NOT EXISTS (SELECT 1 FROM public."Proposal" p WHERE NOT EXISTS
      (SELECT 1 FROM public."ProposalVersion" v WHERE v."proposalId"=p.id)) AS proposals_ok`)).rows[0];
  if (result?.deal_versions_ok !== true || result?.proposals_ok !== true) {
    throw new Error("Legacy deal/proposal data invariants failed.");
  }
}

// This command cannot connect to a remote database. The workflow generates
// the baseline from a disposable PostgreSQL service, before using secrets.
export async function writeCleanBaseline(candidate, output) {
  const url = new URL(process.env.TEST_DATABASE_URL ?? "");
  if (!["postgres:", "postgresql:"].includes(url.protocol) ||
      url.hostname !== "127.0.0.1" || (url.port || "5432") !== "5432" ||
      !/^\/perx_test_[a-z0-9_]+$/.test(url.pathname) || url.search || url.hash ||
      url.username !== "postgres") throw new Error("Baseline requires isolated loopback test database.");
  const require = createRequire(join(resolve(candidate),"package.json"));
  const { Client } = require("pg");
  const client = new Client({connectionString:url.toString(),ssl:false,connectionTimeoutMillis:10000,query_timeout:15000});
  try {
    await client.connect();
    await client.query("BEGIN READ ONLY");
    const fingerprint = await fingerprintLegacySchema(client);
    if (output) writeFileSync(output,fingerprint+"\n",{flag:"wx",mode:0o600});
    console.log("Clean legacy schema baseline verified.");
  } finally { await client.end().catch(()=>{}); }
}

export function readBaseline(file) {
  if (!file) return null;
  const value = readFileSync(file,"utf8").trim();
  if (!/^[0-9a-f]{64}$/.test(value)) throw new Error("Invalid clean baseline.");
  return value;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  writeCleanBaseline(process.argv[2]??".",process.argv[3]).catch(()=>{
    console.error("Clean legacy schema baseline failed.");
    process.exitCode=1;
  });
}
