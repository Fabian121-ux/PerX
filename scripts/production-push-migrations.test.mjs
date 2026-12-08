import { test } from "node:test";
import assert from "node:assert/strict";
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
