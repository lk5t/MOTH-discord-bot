import test from "node:test";
import assert from "node:assert/strict";
import { brandEmbed, ok, fail, info } from "./dist/lib/embeds.js";
import { pollEmbed } from "./dist/modules/polls.js";

test("short replies keep status and details on one line", () => {
  const replies = [ok, fail, info].map(fn => fn("Details").toJSON());
  assert.equal(new Set(replies.map(e => e.description)).size, 3);
  assert.ok(replies.every(e => !e.title && e.description.endsWith(" Details")));
});

test("long headings end cleanly at emoji boundaries", () => {
  const title = brandEmbed("a".repeat(254) + "🦋!").toJSON().title;
  assert.equal(title, "a".repeat(254) + "…");
});

const poll = { question: "When?", options: ["Today", "Tomorrow"], multiple: true, votes: { a: [0, 1], b: [1] } };
test("multi-choice results separate voters from votes and mark the winner only after closing", () => {
  const live = pollEmbed(poll).toJSON().fields;
  assert.deepEqual(live.slice(2).map(f => f.value), ["2", "3", "Multiple"]);
  assert.match(live[1].value, /67%/);
  assert.doesNotMatch(live[1].name, /Winner/);
  assert.match(pollEmbed({ ...poll, ended: true }).toJSON().fields[1].name, /Winner/);
});

test("closed polls distinguish ties from no votes", () => {
  for (const votes of [{}, { a: [0, 1] }]) {
    const fields = pollEmbed({ ...poll, votes, ended: true }).toJSON().fields;
    assert.equal(fields.filter(f => f.name.includes("Tied")).length, votes.a ? 2 : 0);
  }
});

test("ten long choices fit in one embed", () => {
  const result = pollEmbed({ ...poll, options: Array(10).fill("x".repeat(500)) });
  assert.equal(result.toJSON().fields.length, 13);
  assert.ok(result.length <= 6000);
});

test("voting instructions disappear when the poll closes",()=>{
  assert.match(pollEmbed(poll).toJSON().description,/one or more/);
  assert.match(pollEmbed({...poll,multiple:false}).toJSON().description,/Pick one option/);
  assert.doesNotMatch(pollEmbed({...poll,ended:true}).toJSON().description,/undo/);
});
