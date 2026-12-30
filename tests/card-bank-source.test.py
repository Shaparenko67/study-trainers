#!/usr/bin/env python3
import base64, json, sys, tempfile, unittest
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
   if body:
    self.assertEqual(source_path,"matan/bank.js");self.assertEqual(body["sha"],SHA)
    writes.append(base64.b64decode(body["content"]).decode());return {"commit":{"sha":COMMIT}}
   data=INDEX if source_path.endswith("index.html") else BANK
   return {"type":"file","path":source_path,"sha":SHA,"encoding":"base64","content":base64.b64encode(data.encode()).decode()}
  with tempfile.TemporaryDirectory() as d,patch.object(cards,"CACHE",Path(d)),patch.object(cards,"request",side_effect=req),patch.object(cards,"branch_revision",return_value=COMMIT):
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
if __name__=="__main__":unittest.main(verbosity=2)
