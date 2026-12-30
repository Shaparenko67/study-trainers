#!/usr/bin/env python3
import base64, io, json, sys, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"tools"))
import cards
INLINE='<script>const T=[{"n":1,"t":"Старый термин","s":"Определение","p":"Доказательство"}];</script>'
BANK=INLINE.removeprefix("<script>").removesuffix("</script>")
INDEX='<html><head><meta name="trainer-card-source" content="bank.js"></head><body><script src="bank.js"></script></body></html>'
SHA="a"*40
COMMIT="b"*40
class Tests(unittest.TestCase):
 def test_source_path_explicit_and_fixed(self):
  self.assertEqual(cards.card_source_path("matan",INLINE),"matan/index.html")
  self.assertEqual(cards.card_source_path("matan",INDEX),"matan/bank.js")
  with self.assertRaises(cards.CardError):cards.card_source_path("matan",INDEX.replace('content="bank.js"','content="../shared/sync.js"'))
  with self.assertRaises(cards.CardError):cards.request("matan",source_path="../shared/sync.js")
 def test_read_and_save_migrated_bank(self):
  writes=[];calls=[]
  def req(subject,body=None,*,source_path=None,ref=None):
   calls.append((source_path,ref))
   if body: self.fail("Migrated source must not use a file-only Contents PUT")
   data=INDEX if source_path.endswith("index.html") else BANK
   return {"type":"file","path":source_path,"sha":SHA,"encoding":"base64","content":base64.b64encode(data.encode()).decode()}
  def graphql(url,body=None,method=None):
   self.assertEqual(url,cards.API+"/graphql");self.assertEqual(method,"POST")
   inp=body["variables"]["input"];self.assertEqual(inp["expectedHeadOid"],COMMIT)
   self.assertEqual(inp["branch"],{"repositoryNameWithOwner":cards.REPO,"branchName":cards.BRANCH.removeprefix("refs/heads/")})
   additions=inp["fileChanges"]["additions"];self.assertEqual(len(additions),1)
   self.assertEqual(additions[0]["path"],"matan/bank.js");writes.append(base64.b64decode(additions[0]["contents"]).decode())
   return {"data":{"createCommitOnBranch":{"commit":{"oid":COMMIT}}}}
  with tempfile.TemporaryDirectory() as d,patch.object(cards,"CACHE",Path(d)),patch.object(cards,"request",side_effect=req),patch.object(cards,"branch_revision",return_value=COMMIT),patch.object(cards,"github_request",side_effect=graphql):
   p=cards.open_card("matan","№1")
   p.write_text(p.read_text().replace("Старый термин","Новый термин"))
   self.assertIn(COMMIT[:7],cards.save(p))
   self.assertEqual(writes,[BANK.replace("Старый термин","Новый термин")])
   self.assertIn(("matan/index.html",COMMIT),calls);self.assertIn(("matan/bank.js",COMMIT),calls)
 def test_legacy_fetch_path(self):
  def req(subject,body=None,*,source_path=None,ref=None):
   self.assertEqual(source_path,"matan/index.html")
   return {"type":"file","path":source_path,"sha":SHA,"encoding":"base64","content":base64.b64encode(INLINE.encode()).decode()}
  with patch.object(cards,"request",side_effect=req):
   src,sha,parsed=cards.fetch("matan");self.assertEqual(sha,SHA);self.assertEqual(parsed[0].key,"№1")
 def test_stale_legacy_draft_never_writes_to_migrated_bank_without_schema(self):
  with tempfile.TemporaryDirectory() as d:
   target=Path(d)/"card.card";parsed=cards.scan(cards.to_units(INLINE),"matan")
   card=parsed[0];cards.write_base(target,"matan",card)
   base=cards.base_path(target);metadata=json.loads(base.read_text());metadata.pop("labels");metadata.pop("sourcePath");base.write_text(json.dumps(metadata))
   target.write_text(cards.from_units(cards.to_text("matan",card)).replace("Старый термин","Новый термин"))
   with patch.object(cards,"fetch_snapshot",return_value=(cards.to_units(BANK),SHA,parsed,"matan/bank.js",COMMIT)),patch.object(cards,"github_request") as remote:
    with self.assertRaisesRegex(cards.CardError,"Источник или порядок полей"):cards.save(target)
    remote.assert_not_called()
 def test_atomic_branch_conflict_never_falls_back_to_contents_put(self):
  with patch.object(cards,"github_request",return_value={"errors":[{"type":"STALE_DATA","message":"Expected head changed"}]}) as remote:
   with self.assertRaises(cards.Conflict):cards.commit_bank("matan","matan/bank.js",COMMIT,BANK,"[editor] fixture")
   self.assertEqual(remote.call_count,1);self.assertEqual(remote.call_args.args[0],cards.API+"/graphql")
 def test_github_json_post_sets_content_type_and_method(self):
  with patch.object(cards,"token",return_value="fixture"),patch.object(cards.urllib.request,"urlopen",return_value=io.BytesIO(b'{"data":{}}')) as open_url:
   cards.github_request("https://api.github.com/graphql",{"query":"fixture"},method="POST")
   req=open_url.call_args.args[0]
   self.assertEqual(req.get_method(),"POST");self.assertEqual(req.get_header("Content-type"),"application/json")
   self.assertEqual(json.loads(req.data),{"query":"fixture"})
if __name__=="__main__":unittest.main(verbosity=2)
