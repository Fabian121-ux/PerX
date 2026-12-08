import { test } from "node:test";
import assert from "node:assert/strict";
import { isReviewedPlaceholder, verifyLegacyEvidence } from "./legacy-migration-evidence.mjs";
import { PROJECT, PUSH_MIGRATIONS, validateTarget, validateHistory } from "./production-push-migrations.mjs";
const pool = "postgresql://postgres." + PROJECT + ":fake@aws-0-eu-north-1.pooler.supabase.com";
test("allows only intended project, public schema and direct session port", () => {
  assert.equal(validateTarget(pool + ":5432/postgres?sslmode=require",true).port,"5432");
  assert.equal(validateTarget(pool + ":6543/postgres?pgbouncer=true").port,"6543");
  for(const url of [pool+":6543/postgres",pool+":5432/postgres?sslmode=disable",pool+":5432/postgres?host=localhost",pool+":5432/postgres?schema=other",pool+":5432/postgres?pgbouncer=true","postgresql://postgres.other:fake@aws-0-eu-north-1.pooler.supabase.com:5432/postgres","postgresql://postgres:fake@evil.supabase.co/postgres"]) {
    assert.throws(()=>validateTarget(url,true));
  }
});
test("requires exact checksums and only the reviewed push migrations", () => {
  const names = ["existing",...PUSH_MIGRATIONS];
  const expected = new Map(names.map(n=>[n,"hash-"+n]));
  const row = n=>({migration_name:n,checksum:expected.get(n),finished_at:new Date(),rolled_back_at:null});
  assert.equal(validateHistory(expected,[row("existing")]),3);
  assert.equal(validateHistory(expected,names.map(row),true),0);
  assert.throws(()=>validateHistory(expected,[row("existing"),row(PUSH_MIGRATIONS[0])]));
  assert.throws(()=>validateHistory(expected,[{...row("existing"),checksum:"changed"}]));
  assert.throws(()=>validateHistory(expected,[{...row("existing"),finished_at:null}]));
  assert.throws(()=>validateHistory(expected,[row("unknown")]));
  assert.throws(()=>validateHistory(expected,[row("existing")],true));
});

test("only exact reviewed placeholder rows can be accepted after independent evidence", () => {
  const name="20260727192900_add_master_admin_role_enum";
  const expected=new Map([name,...PUSH_MIGRATIONS].map(n=>[n,"expected-"+n]));
  const row={migration_name:name,checksum:"0".repeat(64),finished_at:new Date(),rolled_back_at:null};
  assert.equal(isReviewedPlaceholder(name,row.checksum),true);
  assert.throws(()=>validateHistory(expected,[row]));
  assert.equal(validateHistory(expected,[row],false,true),3);
  assert.throws(()=>validateHistory(expected,[{...row,checksum:"2".repeat(64)}],false,true));
  assert.throws(()=>validateHistory(expected,[{...row,finished_at:null}],false,true));
  assert.throws(()=>validateHistory(expected,[{...row,migration_name:PUSH_MIGRATIONS[0]}],false,true));
});
test("legacy evidence rejects unmatched fingerprint and broken data", async () => {
  const fingerprint="a".repeat(64);
  const fake=(data)=>({query:async sql=>({rows:[sql.includes("deal_versions_ok") ? data : {fingerprint,tables:8,functions:2,enums:4}]})});
  await verifyLegacyEvidence(fake({deal_versions_ok:true,proposals_ok:true}),fingerprint);
  await assert.rejects(verifyLegacyEvidence(fake({deal_versions_ok:true,proposals_ok:true}),"b".repeat(64)));
  await assert.rejects(verifyLegacyEvidence(fake({deal_versions_ok:false,proposals_ok:true}),fingerprint));
});
