import test from "node:test";
import assert from "node:assert/strict";
import {defaults, expand, parseRules, saveShortcut} from "../src/shortcuts.mjs";

test("only explicit leading, exact triggers match", () => {
  for (const text of ["brief hi", "hello !brief hi", "!brief-extra hi", "!constructor", "!brief/foo"]) assert.equal(expand(defaults,text),null);
  assert.match(expand(defaults,"!BRIEF first\nsecond"), /first\nsecond$/);
});
test("expansion preserves input literally and never chains", () => {
  assert.equal(expand({x:"{{input}} / {{input}}"},"!x !brief $&"),"!brief $& / !brief $&");
  assert.equal(expand({x:"prefix"},"!x body"),"prefix\n\nbody");
});
test("editing is bounded and validated", () => {
  const rules=saveShortcut({}," Foo "," template ");
  assert.deepEqual(parseRules(JSON.stringify(rules)),{foo:"template"});
  assert.deepEqual(parseRules("{}"),{});
  assert.throws(()=>saveShortcut({},"!bad","p"));
  assert.throws(()=>parseRules('{"x":7}'));
  assert.throws(()=>expand({x:"{{input}}{{input}}"},"!x "+"a".repeat(16001)));
});
