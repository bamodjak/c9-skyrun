import test from "node:test";
import assert from "node:assert/strict";
import { cleanName, validateName, canAppend, typeKey, isBlocked, NAME_MAX, DEFAULT_NAME } from "../public/src/core/names.js";

test("names: up to 12 chars, A-Z 0-9 and single spaces, uppercase", () => {
  assert.equal(NAME_MAX, 12);
  assert.equal(cleanName("sky runner"), "SKY RUNNER");
  assert.equal(cleanName("  ace   99  "), "ACE 99");
  assert.equal(cleanName("<script>x</script>"), "SCRIPTXSCRIPT".slice(0, 12));
  assert.equal(cleanName("abcdefghijklmnop"), "ABCDEFGHIJKL");
  assert.equal(cleanName("abcdefghijk mnop"), "ABCDEFGHIJK", "no trailing space after the cut");
  assert.equal(cleanName("Zoë_Ünïcode!"), "ZONCODE");
  assert.equal(cleanName(null), "");
});

test("empty and rude names become FAN; normal words pass", () => {
  assert.deepEqual(validateName(""), { name: DEFAULT_NAME, ok: false, reason: "empty" });
  assert.deepEqual(validateName("   "), { name: DEFAULT_NAME, ok: false, reason: "empty" });
  for (const bad of ["fuck", "F U C K", "ass", "a55", "S3X", "sexy", "kkk", "nazi boy", "SH1T HEAD"]) {
    assert.equal(validateName(bad).reason, "blocked", bad);
  }
  for (const ok of ["Cassie", "Titan", "Fun Run", "Assassin", "Cumulus", "Classic", "Cockpit 9", "Zero Cool", "C9 FAN 2027"]) {
    assert.equal(validateName(ok).ok, true, ok);
  }
  assert.equal(isBlocked("PEACOCK"), false);
});

test("typing rules for the on-screen keyboard", () => {
  assert.equal(canAppend("", " "), false, "no leading space");
  assert.equal(canAppend("A", " "), true);
  assert.equal(canAppend("A ", " "), false, "no double space");
  assert.equal(canAppend("ABCDEFGHIJKL", "M"), false, "max 12");
  assert.equal(canAppend("A", "-"), false);
  assert.equal(canAppend("A", "AB"), false);
  let s = "";
  for (const k of ["s", "k", "y", " ", " ", "1", "DEL", "2"]) s = typeKey(s, k);
  assert.equal(s, "SKY 2");
  assert.equal(typeKey("SKY", "CLEAR"), "");
  assert.equal(typeKey("", "DEL"), "");
});
