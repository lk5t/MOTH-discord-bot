import assert from "node:assert/strict";
import test from "node:test";
import { blueprintSchema, buildPlan, editDraft, type Blueprint, type GuildSnapshot } from "../architect/index.js";

const snap: GuildSnapshot = {
  id:"1", ownerId:"2", name:"Test", memberCount:5, roles:[], verificationLevel:0, capturedAt:"2026-01-01",
  channels:[{id:"3",name:"Lounge",type:"voice",parentId:null,position:0,overwrites:[]}]
};
function draft(input:string, previous:Blueprint|null=null) {
  const r = editDraft(input, previous, snap);
  assert.ok(r && "blueprint" in r,JSON.stringify(r));
  return r.blueprint;
}

test("multi-step private layout resolves roles, channel limits and permissions in the preview",()=>{
  const bp = draft('Add role Artists #12ab34; add private category "Music Hall" for @Artists; add 3 voice channels Studio in "Music Hall" with limit 5');
  assert.equal(bp.roles[0].color,"#12ab34");
  assert.equal(bp.categories[0].channels.length,3);
  const plan = buildPlan(snap,bp,{mode:"quick"});
  const rooms = plan.ops.filter(o=>o.kind==="channel.create");
  assert.equal(rooms.length,3);
  assert.equal(rooms[2].data.name,"Studio 3");
  assert.equal(rooms[2].data.userLimit,5);
  assert.ok(rooms[0].overwrites?.some(o=>o.target==="@everyone" && o.deny.includes("ViewChannel")));
  assert.ok(rooms[0].overwrites?.some(o=>o.target==="role:custom_1" && o.allow.includes("ViewChannel")));
});

test("follow-ups edit the same draft without losing prior settings or triggering unrelated features",()=>{
  const first = draft('create channel tickets in Support and set slowmode on #tickets to 2 minutes');
  const next = draft('add channel tickets in Support; set topic for tickets to "Ask here; then wait"; rename tickets to requests',first);
  assert.equal(first.categories[0].channels[0].name,"tickets");
  assert.equal(next.categories[0].channels.length,1);
  assert.equal(next.categories[0].channels[0].topic,"Ask here; then wait");
  assert.equal(next.categories[0].channels[0].slowmode,120);
  assert.equal(next.features.tickets,undefined);
});
test("moves and renames keep the live voice channel ID",()=>{
  const bp = draft('move Lounge to Music; rename Lounge to "Open Mic"; set limit on "Open Mic" to 6');
  const plan = buildPlan(snap,bp,{mode:"quick"});
  const op=plan.ops.find(o=>o.kind==="channel.update");
  assert.equal(op?.channelId,"3");
  assert.equal(op?.data.userLimit,6);
  assert.equal(op?.data.name,"Open Mic");
  assert.equal(plan.ops.some(o=>o.kind==="channel.create"),false);
});
test("a failed batch leaves the previous proposal unchanged",()=>{
  const before=blueprintSchema.parse({});
  for (const line of ["move missing to Games","set slowmode on chat to 8h","add 51 voice channels Studio","add private category Hidden for @everyone","do something else"]) {
    const result=editDraft("add channel chat; "+line,before,snap);
    assert.ok(result && "error" in result,line);
    assert.equal(before.channels.length,0);
  }
  assert.equal(editDraft("a cosy community for artists",null,snap),null);
});
test("server name edits require separate approval",()=>{
  const plan=buildPlan(snap,draft('rename server to "New Space"'),{mode:"quick"});
  assert.ok(plan.ops.some(o=>o.kind==="guild.identity" && o.destructive));
});

test("lists support quoted names and a follow-up read-only rule",()=>{
  const bp = draft('add roles Artists, "Event Staff" and Hosts; add channels news, chat and clips in Games; make #news read-only');
  assert.deepEqual(bp.roles.map(r=>r.name),["Artists","Event Staff","Hosts"]);
  assert.deepEqual(bp.categories[0].channels.map(c=>c.name),["news","chat","clips"]);
  assert.equal(bp.categories[0].channels[0].readOnly,true);
});
test("channel and category sharing a name keep distinct plan references",()=>{
  const bp=draft("add channel music in Music");
  const op=buildPlan(snap,bp,{mode:"quick"}).ops.find(o=>o.kind==="channel.create");
  assert.ok(op && op.ref!==op.parent);
});
