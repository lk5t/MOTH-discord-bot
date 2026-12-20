import test from "node:test";
import assert from "node:assert/strict";
import { banner } from "./dist/modules/cards.js";

Object.assign(process.env, {NODE_ENV:"test", DISCORD_TOKEN:"0".repeat(60),DISCORD_CLIENT_ID:"1234",
  MOTH_ENCRYPTION_KEY:"x".repeat(40), INTERNAL_API_SECRET:"y".repeat(30),DATABASE_URL:"postgres://localhost/test"});
const {countAction} = await import("./dist/modules/security.js");

test("anti-nuke ignores duplicates, other actors and stale audit entries",()=>{
  const add=(actor,id,time)=>countAction(actor,id,time,5000,2,10000);
  assert.equal(add("a","1",9900),false);
  assert.equal(add("a","1",9900),false);
  assert.equal(add("b","2",9900),false);
  assert.equal(add("a","3",2000),false);
  assert.equal(add("a","4",9800),true);
  assert.equal(add("a","5",9800),false);
});
test("generated banner is a 960 by 220 PNG",async()=>{
  const {attachment:data}=await banner("Night Owl","ACHIEVEMENT UNLOCKED","#dc143c");
  assert.equal(data.toString("ascii",1,4),"PNG");
  assert.equal(data.readUInt32BE(16),960);
  assert.equal(data.readUInt32BE(20),220);
});
test("built-in commands have unique names and fit Discord registration",async()=>{
  const {commands}=await import("./dist/commands/index.js");
  assert.equal(new Set(commands.map(c=>c.data.name)).size,commands.length);
  assert.ok(commands.length<=100);
  assert.ok(!commands.some(c=>["recap","season"].includes(c.data.name)));
  assert.deepEqual(commands.find(c=>c.data.name==="profile").data.options.map(o=>o.name),["user"]);
});
test("shortcuts stay on one card and only show relevant controls",async()=>{
  const {quickPanel}=await import("./dist/commands/centre.js");
  const render=(role,enabled)=>quickPanel("200",role,enabled,enabled).components[0].toJSON().components;
  const basic=render("member",false);
  assert.equal(basic.length,1);
  assert.doesNotMatch(basic[0].content,/rank|ask|history/);
  assert.match(render("member",true)[0].content,/rank/);
  assert.match(render("moderator",true)[0].content,/history/);
  assert.equal(render("moderator",true).length,1);
  assert.equal(render("admin",true)[1].components[0].label,"Dashboard");
});
test("command links are scoped to each guild",async()=>{
  const {saveCommands,shortcuts}=await import("./dist/lib/shortcuts.js");
  saveCommands("1",[{name:"case",type:1,id:"987"}]);
  assert.equal(shortcuts("1","`/case view`"),"</case view:987>");
  assert.equal(shortcuts("2","`/case view`"),"`/case view`");
});

test("panel images respect custom art and attachment permissions", async () => {
  const {panelArt}=await import("./dist/modules/cards.js");
  const custom={title:"Support", image:{url:"https://example.org/custom.png"}};
  assert.deepEqual(await panelArt(custom,true,"Help","Tickets"),{embeds:[custom]});
  assert.deepEqual(await panelArt({title:"Info"},false,"Info","Roles"),{embeds:[{title:"Info"}]});
  const panel=await panelArt({title:"Info"},true,"Info","Roles");
  assert.equal(panel.embeds[0].image.url,"attachment://"+panel.files[0].name);
  const render=(id,name,color)=>panelArt({title:"Info"},true,"Info","Roles",{id,name},color);
  const a=await render("128","Northside Racing",0xff693d);
  const b=await render("462","Signal Labs",0xff693d);
  assert.equal(a.embeds[0].color,0xff693d);
  assert.equal(a.files[0].attachment.readUInt32BE(16),960);
  assert.equal(a.files[0].attachment.equals(b.files[0].attachment),false);
});

test("Moth Sec uses the bundled death moth independently of Discord artwork",async()=>{
  const {banner}=await import("./dist/modules/cards.js");
  const render=async name=>(await banner("Verify access","Verification","#00aabb",{id:"23",name})).attachment;
  const sec=await render("Moth Sec");
  assert.equal(sec.equals(await render("MOTH SEC")),true);
  assert.equal(sec.equals(await render("Signal Labs")),false);
  assert.equal(sec.readUInt32BE(20),220);
});

test("image generation needs explicit opt-in even with legacy rank and welcome flags",async()=>{
  const {guildConfigSchema}=await import("@moth/core");
  const legacy={rank:true,welcome:true};
  assert.equal(guildConfigSchema.parse({cards:legacy}).cards.images,false);
  assert.equal(guildConfigSchema.parse({cards:{...legacy,images:true}}).cards.images,true);
  const {panelArt}=await import("./dist/modules/cards.js");
  const panel=await panelArt({title:"Support",color:0xdc143c},false,"Support","Tickets",undefined,0x427896);
  assert.deepEqual(panel,{embeds:[{title:"Support",color:0x427896}]});
});

test("progress meters reserve 100% for completed levels",async()=>{
  const {bar}=await import("./dist/commands/community.js");
  assert.match(bar(999,1000),/99%$/);
  assert.match(bar(101,100),/100%$/);
  assert.match(bar(-1,0),/ 0%$/);
});

test("bulk role preview covers all pages and only assigns confirmed missing human roles",async()=>{
  const {bulkAction,bulkStatus}=await import("./dist/modules/bulkRoles.js");
  const {Collection,PermissionsBitField,PermissionFlagsBits:P}=await import("discord.js");
  const {defaultGuildConfig}=await import("@moth/core");
  const cfg=defaultGuildConfig();
  cfg.verification.verifiedRoleId="r";
  const policy=async()=>({cfg,staff:[]});
  const permissions=new PermissionsBitField(P.ManageRoles);
  const role={editable:true,name:"Verified",permissions:new PermissionsBitField()};
  const actor={id:"a",permissions,roles:{highest:{comparePositionTo:()=>1}}};
  const assigned=[];
  const people=new Collection(Array.from({length:1002},(_,i)=>{
    const id=String(i+1);
    return [id,{id,user:{bot:i===1},roles:{cache:new Map(i<1000?[["r",role]]:[]),add:async r=>assigned.push([id,r])}}];
  }));
  const guild={id:"guild",roles:{cache:new Map([["r",role]])},channels:{cache:new Collection()},
    members:{me:{permissions},cache:new Map([["a",actor]]),fetch:async k=>typeof k==="string"?people.get(k):actor,
      list:async({after,limit})=>new Collection([...people].slice(+after,+after+limit))}};
  const run=(action,id)=>bulkAction(guild,"a",action,"r",id,policy);
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  const {id}=await run("preview");
  await tick();
  const status=()=>bulkStatus(guild,"a");
  assert.equal(status().total,2);
  assert.equal(status().existing,999);
  assert.equal(status().bots,1);
  assert.equal(status().verified,true);
  assert.deepEqual(assigned,[]);
  await assert.rejects(run("apply","stale"));
  await assert.rejects(bulkAction(guild,"other","apply","r",id,policy));
  people.get("1002").roles.cache.set("r",role);
  await run("apply",id);
  await tick();
  assert.deepEqual(assigned,[["1001","r"]]);
  assert.equal(status().skipped,1);
  assert.equal(status().state,"done");
  await assert.rejects(run("apply",id));
  const next=await run("preview");
  await tick();
  await run("apply",next.id);
  await run("stop",next.id);
  await tick();
  assert.equal(status().state,"cancelled");
  assert.equal(assigned.length,1);
  role.permissions.add(P.Administrator);
  await assert.rejects(run("preview"),/management/);
  role.permissions.remove(P.Administrator);
  actor.roles.highest.comparePositionTo=()=>0;
  await assert.rejects(run("preview"),/higher role/);
});

test("status colours remain distinct from server branding",async()=>{
  const {ok,fail,followsAccent}=await import("./dist/lib/embeds.js");
  const colors=[ok("Saved"),fail("Failed")].map(e=>e.toJSON().color);
  assert.notEqual(colors[0],colors[1]);
  assert.ok(colors.every(c=>!followsAccent(c)));
});
