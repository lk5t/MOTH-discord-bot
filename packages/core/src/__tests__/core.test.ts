import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildPlan, designFromPrompt, analyzeServer, parseDuration, renderTemplate, levelFromXp, xpForLevel,
  defaultGuildConfig, parseGuildConfig, encryptSecret, decryptSecret, extractJson, matchesTrigger,
  customCommandSchema, automationSchema, cronFromText, sanitizePlaceholders, BUILTIN_TEMPLATES, builtinTemplate, snapshotToBlueprint, toBits, fromBits,
  type GuildSnapshot,
} from "../index.js";

const GUILD = "100000000000000001";
const freshSnapshot = (): GuildSnapshot => ({
  id: GUILD, name: "Test", ownerId: "200000000000000001", memberCount: 3, verificationLevel: 0, capturedAt: new Date().toISOString(),
  botRoleId: "300000000000000009", botHighestPosition: 5,
  roles: [
    { id: GUILD, name: "@everyone", color: 0, hoist: false, mentionable: false, permissions: toBits(["ViewChannel", "SendMessages", "ReadMessageHistory"]).toString(), position: 0, managed: false, everyone: true },
    { id: "300000000000000009", name: "MOTH", color: 0, hoist: false, mentionable: false, permissions: toBits(["Administrator"]).toString(), position: 5, managed: true },
  ],
  channels: [
    { id: "400000000000000001", name: "Text Channels", type: "category", parentId: null, position: 0, overwrites: [] },
    { id: "400000000000000002", name: "general", type: "text", parentId: "400000000000000001", position: 0, overwrites: [] },
    { id: "400000000000000003", name: "Voice Channels", type: "category", parentId: null, position: 1, overwrites: [] },
    { id: "400000000000000004", name: "General", type: "voice", parentId: "400000000000000003", position: 0, overwrites: [] },
  ],
});

test("parseDuration handles compound values", () => {
  assert.equal(parseDuration("1h30m"), 5_400_000);
  assert.equal(parseDuration("2d"), 172_800_000);
  assert.equal(parseDuration("abc"), null);
  assert.equal(parseDuration("10x"), null);
});

test("renderTemplate substitutes placeholders", () => {
  const out = renderTemplate("Hi {user.name} in {server} ({server.members}) {args.thing} {unknown}", {
    user: { id: "1", username: "ana" }, server: { id: "2", name: "Hive", memberCount: 42 }, args: { thing: "x" },
  });
  assert.equal(out, "Hi ana in Hive (42) x {unknown}");
});

test("levels progress monotonically", () => {
  assert.equal(levelFromXp(0).level, 0);
  assert.equal(levelFromXp(xpForLevel(0)).level, 1);
  assert.equal(levelFromXp(xpForLevel(0) + xpForLevel(1)).level, 2);
});

test("guild config defaults & recovery from corrupt sections", () => {
  const d = defaultGuildConfig();
  assert.equal(d.automod.spam.enabled, true);
  assert.equal(d.security.sensitivity, "medium");
  const cfg = parseGuildConfig({ welcome: { enabled: "yes" }, leveling: { enabled: true } });
  assert.equal(cfg.welcome.enabled, false); // corrupt section falls back
  assert.equal(cfg.leveling.enabled, true);
});

test("secrets round-trip through AES-GCM", () => {
  const key = "k".repeat(40);
  const enc = encryptSecret("sk-test-123", key);
  assert.notEqual(enc, "sk-test-123");
  assert.equal(decryptSecret(enc, key), "sk-test-123");
});

test("extractJson finds objects in fenced/prose output", () => {
  assert.deepEqual(extractJson("Sure!\n```json\n{\"a\":1}\n```"), { a: 1 });
  assert.deepEqual(extractJson("prefix {\"a\":{\"b\":\"}\"}} suffix"), { a: { b: "}" } });
});

test("heuristic architect designs the Minecraft example", () => {
  const { blueprint, intent } = designFromPrompt("I want a professional gaming community for Minecraft with staff applications, support tickets, announcements, game-specific channels and a friendly community.");
  assert.equal(intent.kind, "gaming");
  assert.ok(intent.topics.includes("Minecraft"));
  assert.ok(blueprint.roles.some((r) => r.key === "moderator"));
  assert.ok(blueprint.features.tickets?.[0].categories.some((c) => c.label === "Staff Application"));
  assert.ok(blueprint.categories.some((c) => /MINECRAFT/i.test(c.name)));
});

test("plan for a fresh guild creates structure and prunes defaults", () => {
  const { blueprint } = designFromPrompt("gaming community for valorant with tickets and verification");
  const plan = buildPlan(freshSnapshot(), blueprint, { mode: "create" });
  assert.ok(plan.summary.creates > 10);
  assert.ok(plan.ops.some((o) => o.kind === "ticketpanel.create"));
  assert.ok(plan.ops.some((o) => o.kind === "verification.publish"));
  assert.ok(plan.ops.some((o) => o.kind === "config.update"));
  // The default "general" text channel is matched/reused, not deleted.
  assert.ok(!plan.ops.some((o) => o.kind === "channel.delete" && o.channelId === "400000000000000002"));
  // Managed bot role is never deleted.
  assert.ok(!plan.ops.some((o) => o.kind === "role.delete" && o.roleId === "300000000000000009"));
  // Verification hides channels from @everyone, which is non-destructive in create mode.
  const ev = plan.ops.find((o) => o.kind === "role.update" && o.ref === "@everyone");
  assert.ok(ev && !ev.destructive);
});

test("quick edits never delete implicitly", () => {
  const snap = freshSnapshot();
  const plan = buildPlan(snap, { categories: [{ name: "Gaming", channels: [{ name: "lfg" }] }] }, { mode: "quick" });
  assert.equal(plan.summary.deletes, 0);
  assert.equal(plan.summary.creates, 2);
  const removal = buildPlan(snap, { removals: { channels: ["general"] } }, { mode: "quick" });
  assert.equal(removal.summary.deletes, 1);
  assert.ok(removal.ops[0].destructive);
});

test("existing channel permissions are preserved when merging", () => {
  const snap = freshSnapshot();
  snap.channels[1].overwrites = [{ id: "500000000000000001", type: "member", allow: toBits(["ManageMessages"]).toString(), deny: "0" }];
  const plan = buildPlan(snap, { channels: [{ name: "general", readOnly: true }] }, { mode: "quick" });
  const up = plan.ops.find((o) => o.kind === "channel.update");
  assert.ok(up && up.kind === "channel.update" && up.overwrites);
  assert.ok(up.overwrites.some((o) => o.target === "member:500000000000000001"));
  assert.ok(up.overwrites.some((o) => o.target === "@everyone" && o.deny.includes("SendMessages")));
});

test("analyzer flags dangerous @everyone permissions", () => {
  const snap = freshSnapshot();
  snap.roles[0].permissions = toBits(["Administrator", "ViewChannel"]).toString();
  const a = analyzeServer(snap, defaultGuildConfig());
  assert.equal(a.findings[0].severity, "critical");
  assert.ok(a.score < 80);
});

test("all builtin templates produce valid plans", () => {
  for (const t of BUILTIN_TEMPLATES) {
    const bp = builtinTemplate(t.id)!;
    const plan = buildPlan(freshSnapshot(), bp, { mode: "create" });
    assert.ok(plan.ops.length > 5, t.id);
  }
});

test("snapshot export round-trips into a plan without changes", () => {
  const snap = freshSnapshot();
  const plan = buildPlan(snap, snapshotToBlueprint(snap), { mode: "quick" });
  assert.equal(plan.summary.creates, 0);
  assert.equal(plan.summary.deletes, 0);
});

test("permission bit helpers", () => {
  assert.deepEqual(fromBits(toBits(["KickMembers", "BanMembers"])), ["KickMembers", "BanMembers"]);
});

test("custom command & automation schemas apply defaults", () => {
  const c = customCommandSchema.parse({ type: "trigger", trigger: { match: "contains", pattern: "hello" } });
  assert.ok(matchesTrigger(c, "well HELLO there"));
  const a = automationSchema.parse({ trigger: { type: "member_join" }, steps: [{ kind: "action", action: { type: "add_role", roleId: "1" } }] });
  assert.equal(a.cooldownSeconds, 0);
  assert.ok(a.steps[0].id);
});

test("schedule phrases become cron expressions", () => {
  assert.equal(cronFromText("every friday at 6pm post a reminder"), "0 18 * * 5");
  assert.equal(cronFromText("daily at 09:30"), "30 9 * * *");
  assert.equal(cronFromText("every monday and thursday at 8 pm"), "0 20 * * 1,4");
  assert.equal(cronFromText("on weekdays at 7am"), "0 7 * * 1-5");
  assert.equal(cronFromText("when someone says hello"), null);
});

test("full redesign can remove other bots; quick edits only when asked", () => {
  const snap = freshSnapshot();
  snap.bots = [{ id: "700000000000000001", name: "MEE6", kickable: true }, { id: "700000000000000002", name: "Dyno", kickable: false }];
  const plan = buildPlan(snap, { categories: [{ name: "Chat", channels: [{ name: "general" }] }] }, { mode: "redesign", prune: true, removeBots: true });
  const bots = plan.ops.filter((o) => o.kind === "bot.remove");
  assert.equal(bots.length, 1); // Dyno is above MOTH → warning instead
  assert.ok(bots[0].destructive);
  assert.ok(plan.warnings.some((w) => w.includes("Dyno")));
  assert.ok(plan.ops.some((o) => o.kind === "channel.delete" && o.name === "General"));
  const quick = buildPlan(snap, { removals: { bots: ["mee6"] } }, { mode: "quick" });
  assert.equal(quick.ops.filter((o) => o.kind === "bot.remove").length, 1);
  assert.equal(buildPlan(snap, { channels: [{ name: "lfg" }] }, { mode: "quick" }).ops.filter((o) => o.kind === "bot.remove").length, 0);
});

test("design briefs from a (fake) small model build full blueprints", async () => {
  const { blueprintFromBrief, blueprintFromEditBrief } = await import("../index.js");
  const fake = (answer: unknown) => ({ config: { kind: "ollama" }, completeJson: async (_m: unknown, schema: { parse: (x: unknown) => unknown }) => ({ data: schema.parse(answer), usage: { text: "", inputTokens: 1, outputTokens: 1, model: "fake" } }) }) as never;
  const r = await blueprintFromBrief(fake({ kind: "Gaming", topics: ["Valorant"], features: ["tickets", "Leveling", "nonsense"], extra_sections: [{ name: "Tournaments", channels: ["brackets", { name: "Match Voice", type: "voice" }] }], reply: "A competitive Valorant hub." }), "valorant server with tournaments");
  assert.ok(r.blueprint.categories.some((c) => /TOURNAMENTS/.test(c.name) && c.channels.some((ch) => ch.type === "voice")));
  assert.ok(r.blueprint.features.tickets?.length);
  assert.ok(r.blueprint.features.leveling);
  assert.ok(r.reply.startsWith("A competitive Valorant hub."));
  const snap = freshSnapshot();
  const e = await blueprintFromEditBrief(fake({ add_sections: [{ name: "Music", channels: [{ name: "Song Requests" }] }], remove_channels: ["general", "does-not-exist"], features: ["tickets"] }), "add a music section", "", snap);
  assert.equal(e.blueprint.categories!.length, 1);
  assert.deepEqual(e.blueprint.removals!.channels, []); // not asked to remove → ignored
  assert.match(e.featurePhrase, /ticket/);
  const e2 = await blueprintFromEditBrief(fake({ remove_channels: ["general", "does-not-exist"] }), "remove the general channel", "", snap);
  assert.deepEqual(e2.blueprint.removals!.channels, ["general"]); // only existing things
});

test("generated text keeps only real placeholders", () => {
  assert.equal(sanitizePlaceholders("Hi {user}, see #{general} on {server}"), "Hi {user}, see #general on {server}");
  assert.equal(sanitizePlaceholders("IP: {server}play.example.com {random:a|b}"), "IP: play.example.com {random:a|b}");
});

// ───────── Recipes & setup packs ─────────
import { RECIPES, buildRecipe } from "../automation/recipes.js";
import { SETUP_PACKS, setupRecommendations } from "../setup/packs.js";
import { automationSchema as autoSchema } from "../automation/schema.js";
import { defaultGuildConfig as defaults, guildConfigSchema as cfgSchema } from "../guild-config.js";
import { deepMerge as merge } from "../util.js";

test("every recipe builds valid automations", () => {
  const fake: Record<string, string> = { channel: "111111111111111111", voice: "222222222222222222", role: "333333333333333333" };
  for (const r of RECIPES) {
    const params = Object.fromEntries(r.params.map((p) => [p.key, fake[p.kind] ?? (p.default !== undefined ? String(p.default) : "test")]));
    const out = buildRecipe(r.key, params);
    assert.ok(out.length >= 1, r.key);
    for (const o of out) {
      const parsed = autoSchema.safeParse(o.definition);
      assert.ok(parsed.success, `${r.key}: ${parsed.success ? "" : JSON.stringify(parsed.error.issues[0])}`);
    }
  }
});

test("recipes reject missing required inputs", () => {
  assert.throws(() => buildRecipe("delayed-member-role", {}), /required/);
});

test("recipe schedules use the requested time and days", () => {
  const [o] = buildRecipe("weekly-event", { channel: "111111111111111111", days: "mon, wed", time: "19:30", tz: "Europe/London", text: "Hi" });
  assert.deepEqual(o.definition.trigger, { type: "schedule", cron: "30 19 * * 1,3", timezone: "Europe/London" });
});

test("every setup pack produces a valid config", () => {
  for (const p of SETUP_PACKS) {
    const ids = Object.fromEntries([...p.channels, ...p.roles].map((x, i) => [x.key, String(100000000000000000n + BigInt(i))]));
    const patch = p.config(ids, defaults());
    const next = merge(defaults(), patch);
    const parsed = cfgSchema.safeParse(next);
    assert.ok(parsed.success, `${p.key}: ${parsed.success ? "" : JSON.stringify(parsed.error.issues[0])}`);
  }
});

test("recommendations clear once the essentials pack is applied", () => {
  const c = defaults();
  assert.ok(setupRecommendations(c).some((r) => r.key === "logs"));
  const p = SETUP_PACKS.find((x) => x.key === "essentials")!;
  const ids = Object.fromEntries(p.channels.map((x, i) => [x.key, String(100000000000000000n + BigInt(i))]));
  const after = setupRecommendations(merge(c, p.config(ids, c)));
  assert.ok(!after.some((r) => ["logs", "logging", "automod", "security"].includes(r.key)));
});

// ───────── Layout order & verification gate ─────────
import { categoryRank, organiseBlueprint } from "../architect/organise.js";
import { blueprintSchema } from "../architect/blueprint.js";

test("organise puts Start Here first and staff last", () => {
  const bp = organiseBlueprint(blueprintSchema.parse({ categories: [
    { key: "s", name: "🛡️ Staff", channels: [{ name: "mod-chat", type: "text" }] },
    { key: "v", name: "🔊 Voice", channels: [{ name: "Lounge", type: "voice" }] },
    { key: "c", name: "💬 Community", channels: [{ name: "Gaming VC", type: "voice" }, { name: "general", type: "text" }] },
    { key: "a", name: "📢 Announcements", channels: [{ name: "news", type: "text" }] },
    { key: "h", name: "👋 Start Here", channels: [{ name: "roles", type: "text" }, { name: "rules", type: "text" }, { name: "welcome", type: "text" }] },
  ] }));
  assert.deepEqual(bp.categories.map((c) => c.key), ["h", "a", "c", "v", "s"]);
  assert.deepEqual(bp.categories[0].channels.map((c) => c.name), ["welcome", "rules", "roles"]);
  assert.deepEqual(bp.categories[2].channels.map((c) => c.name), ["general", "Gaming VC"]);
  assert.equal(categoryRank("Archive"), 9);
});

test("edits move an existing Start Here category to the top", () => {
  const snap = freshSnapshot();
  snap.channels = [
    { id: "300000000000000001", name: "Community", type: "category", parentId: null, position: 0, overwrites: [] },
    { id: "300000000000000002", name: "Start Here", type: "category", parentId: null, position: 1, overwrites: [] },
  ];
  const plan = buildPlan(snap, { categories: [{ key: "m", name: "Music", channels: [{ name: "requests", type: "text" }] }] }, { mode: "quick", reorder: true });
  const reorder = plan.ops.find((o) => o.kind === "channels.reorder") as { order: { ref: string; parent: string | null }[] } | undefined;
  assert.ok(reorder, "expected a reorder op");
  const cats = reorder!.order.filter((o) => o.parent === null).map((o) => o.ref);
  assert.equal(cats[0], "id:300000000000000002");
});

test("verification hides every channel except #verify from unverified members", () => {
  const snap = freshSnapshot();
  snap.channels = [{ id: "300000000000000009", name: "old-chat", type: "text", parentId: null, position: 0, overwrites: [] }];
  const plan = buildPlan(snap, {
    roles: [{ key: "verified", name: "Verified" }],
    categories: [
      { key: "start", name: "Start Here", channels: [{ key: "verify", name: "verify", type: "text", readOnly: true }, { key: "rules", name: "rules", type: "text" }] },
      { key: "staff", name: "Staff", private: true, channels: [{ name: "mod-chat", type: "text" }] },
    ],
    features: { verification: { mode: "button", channel: "verify", verifiedRole: "verified" } },
  }, { mode: "create", prune: false });
  const ow = (pred: (o: any) => boolean) => (plan.ops.find(pred) as any)?.overwrites as { target: string; allow: string[]; deny: string[] }[];
  const view = (l: { target: string; allow: string[]; deny: string[] }[], t: string) => { const e = l?.find((o) => o.target === t); return e?.allow.includes("ViewChannel") ? "allow" : e?.deny.includes("ViewChannel") ? "deny" : "-"; };
  const startCat = ow((o) => o.kind === "category.create" && o.ref === "chan:start");
  assert.equal(view(startCat, "@everyone"), "deny");
  assert.equal(view(startCat, "role:verified"), "allow");
  const verify = ow((o) => o.kind === "channel.create" && o.ref === "chan:verify");
  assert.equal(view(verify, "@everyone"), "allow");
  assert.equal(view(verify, "role:verified"), "deny");
  const rules = ow((o) => o.kind === "channel.create" && o.ref === "chan:rules");
  assert.ok(!rules || view(rules, "@everyone") !== "allow");
  const staff = ow((o) => o.kind === "category.create" && o.ref === "chan:staff");
  assert.equal(view(staff, "role:verified"), "-", "staff stays private");
  const old = ow((o) => o.kind === "channel.update" && o.channelId === "300000000000000009");
  assert.equal(view(old, "@everyone"), "deny");
});

test("layout positions make Discord show exactly the requested order", async () => {
  const { layoutPositions, displayOrder } = await import("../architect/organise.js");
  // A messy server: duplicate positions everywhere (what Discord leaves after channels are created).
  type C = { id: string; kind: "category" | "text" | "voice"; parentId: string | null; position: number };
  const ch: C[] = [
    { id: "900000000000000010", kind: "category", parentId: null, position: 0 }, // Community
    { id: "900000000000000011", kind: "category", parentId: null, position: 0 }, // Start Here (created later, same position)
    { id: "900000000000000012", kind: "category", parentId: null, position: 1 }, // Staff
    { id: "900000000000000020", kind: "text", parentId: "900000000000000011", position: 0 }, // roles
    { id: "900000000000000021", kind: "text", parentId: "900000000000000011", position: 0 }, // rules
    { id: "900000000000000022", kind: "text", parentId: "900000000000000011", position: 0 }, // welcome
    { id: "900000000000000023", kind: "voice", parentId: "900000000000000010", position: 0 },
    { id: "900000000000000024", kind: "text", parentId: "900000000000000010", position: 5 }, // general
    { id: "90000000000000025", kind: "text", parentId: "900000000000000010", position: 5 },  // shorter (older) id, same position
  ];
  const order = [
    { id: "900000000000000011", parent: null }, { id: "900000000000000022", parent: "900000000000000011" }, { id: "900000000000000021", parent: "900000000000000011" }, { id: "900000000000000020", parent: "900000000000000011" },
    { id: "900000000000000010", parent: null }, { id: "900000000000000024", parent: "900000000000000010" },
  ];
  const pos = layoutPositions(ch, order);
  const applied = ch.map((c) => { const p = pos.find((x) => x.channel === c.id)!; return { ...c, position: p.position, parentId: p.parent !== undefined ? p.parent : c.parentId }; });
  assert.deepEqual(displayOrder(applied), [
    "900000000000000011", "900000000000000022", "900000000000000021", "900000000000000020",
    "900000000000000010", "900000000000000024", "90000000000000025", "900000000000000023",
    "900000000000000012",
  ]);
  assert.equal(new Set(pos.map((p) => p.channel)).size, ch.length, "every channel gets a position");
});

test("feed reader handles RSS, Atom (escaped HTML), Steam BBCode and keyword filters", async () => {
  const { parseFeed, parseSteamNews, normaliseFeedSource, matchesKeywords } = await import("../feeds.js");
  const rss = `<?xml version="1.0"?><rss><channel><title>Patch &amp; News</title><item><title><![CDATA[Update 1.2 — new map]]></title><link>https://game.example/1-2</link><guid>abc</guid><description>&lt;p&gt;Fixed &lt;b&gt;crashes&lt;/b&gt;&lt;/p&gt;</description><enclosure url="https://img.example/a.png" type="image/png"/></item></channel></rss>`;
  const r = parseFeed(rss);
  assert.equal(r.title, "Patch & News");
  assert.deepEqual([r.items[0].id, r.items[0].title, r.items[0].url, r.items[0].summary, r.items[0].image], ["abc", "Update 1.2 — new map", "https://game.example/1-2", "Fixed crashes", "https://img.example/a.png"]);
  const atom = `<feed xmlns="http://www.w3.org/2005/Atom"><title>Releases</title><entry><id>tag:x,1</id><title>v2.0</title><link rel="alternate" href="https://gh.example/v2"/><content type="html">&lt;h3&gt;Notable&lt;/h3&gt;&lt;ul&gt;&lt;li&gt;Faster&lt;/li&gt;&lt;/ul&gt;</content></entry></feed>`;
  const a = parseFeed(atom);
  assert.equal(a.items[0].url, "https://gh.example/v2");
  assert.equal(a.items[0].summary, "Notable\n• Faster");
  const steam = { appnews: { newsitems: [
    { gid: "1", title: "Game Update", url: "u", contents: "[h3]MAPS[/h3][list][*]Fixed a bug[/*][*]New skin[/*][/list]", date: 1700000000, feedname: "steam_community_announcements", feed_type: 1, tags: ["patchnotes"] },
    { gid: "2", title: "Winter Sale is here", url: "u2", contents: "Save 50%", date: 1700000001, feedname: "steam_community_announcements", feed_type: 1 },
  ] } };
  const only = parseSteamNews(steam, true);
  assert.deepEqual(only.map((i) => i.id), ["1"]);
  assert.equal(only[0].summary, "MAPS\n• Fixed a bug\n• New skin");
  assert.equal(parseSteamNews(steam, false).length, 2);
  assert.equal(normaliseFeedSource("steam", "https://store.steampowered.com/app/730/CS2/").source, "730");
  assert.equal(normaliseFeedSource("github", "https://github.com/nodejs/node").source, "nodejs/node");
  assert.equal(normaliseFeedSource("reddit", "r/gaming").source, "gaming");
  assert.ok(matchesKeywords(only[0], ["skin"]) && !matchesKeywords(only[0], ["season"]) && matchesKeywords(only[0], []));
});

test("scam radar catches phishing and look-alikes without flagging real sites", async () => {
  const { detectScam, impersonates } = await import("../security/scam.js");
  const listed = new Set(["101nitro.com"]);
  for (const bad of ["claim https://dlscord.gift/x", "https://101nitro.com", "steamcommunlty.com/tradeoffer/1", "free nitro https://get.site/x", "@everyone https://cool.xyz", "discord-nitro-free.com"]) assert.equal(detectScam(bad, listed)?.level, "scam", bad);
  for (const good of ["join https://discord.gg/abc", "https://youtube.com/watch?v=1", "my blog https://example.dev", "steam sale on store.steampowered.com", "no links here"]) assert.equal(detectScam(good, listed), null, good);
  assert.equal(detectScam("check https://random.xyz", listed, { lowTrust: true })?.level, "suspicious");
  assert.ok(impersonates("AshM0th", ["AshMoth"]) && impersonates("Official Moderator", []) && !impersonates("gamer42", ["AshMoth"]));
});

test("reputation rewards time and activity and punishes warnings", async () => {
  const { computeReputation } = await import("../security/reputation.js");
  const base = { accountAgeDays: 0, memberDays: 0, messages: 0, voiceMinutes: 0, activeWarnings: 0, seriousCases: 0, verified: false, boosting: false };
  assert.equal(computeReputation(base).tier, "new");
  const regular = computeReputation({ ...base, accountAgeDays: 900, memberDays: 120, messages: 2500, voiceMinutes: 900, verified: true });
  assert.equal(regular.tier, "trusted");
  assert.ok(computeReputation({ ...base, accountAgeDays: 900, memberDays: 120, messages: 2500, voiceMinutes: 900, verified: true, activeWarnings: 2 }).score < regular.score);
});

test("co-owner chat understands staff requests and leaves normal chat alone", async () => {
  const { parseCoOwner } = await import("../coowner.js");
  const M = (users: string[] = [], channels: string[] = [], roles: string[] = []) => ({ users, channels, roles });
  assert.deepEqual(parseCoOwner("timeout <@1> for 2h because spam", M(["1"])), { kind: "timeout", userId: "1", minutes: 120, reason: "spam" });
  assert.deepEqual(parseCoOwner("lock <#5> for 10 minutes", M([], ["5"])), { kind: "lock", channelId: "5", minutes: 10 });
  assert.equal(parseCoOwner("give <@1> <@&9>", M(["1"], [], ["9"]))?.kind, "addrole");
  assert.equal(parseCoOwner("make a giveaway for Nitro ending in 2 days 3 winners", M())?.kind, "giveaway");
  assert.equal(parseCoOwner("who's been causing trouble this week?", M())?.kind, "report");
  assert.equal(parseCoOwner("create a music section with a karaoke room", M())?.kind, "layout");
  assert.equal(parseCoOwner("what's the best pizza topping?", M()), null);
});

test("zero-config start fits the server", async () => {
  const { recommendSetup } = await import("../setup/features.js");
  const gaming = recommendSetup({ name: "Apex Squad", channelNames: ["general", "lfg"], memberCount: 300, voiceChannels: 4 });
  assert.equal(gaming.kind, "gaming");
  assert.ok(gaming.packs.includes("voice") && gaming.packs.includes("stats") && gaming.packs.includes("essentials"));
  const support = recommendSetup({ name: "Acme Support", channelNames: ["help-desk"], memberCount: 20, voiceChannels: 0 });
  assert.ok(!support.packs.includes("community") && !support.packs.includes("voice"));
});

test("architect v2 picks the right kind of server and honours every request", async () => {
  const { designFromRequest } = await import("../architect/designer.js");
  const shop = designFromRequest("a shop server called Nova Market that sells game accounts, with refunds and a vouches channel. no voice channels");
  assert.equal(shop.archetype.key, "shop");
  assert.equal(shop.blueprint.name, "Nova Market");
  const labels = (shop.blueprint.features.tickets ?? []).flatMap((p) => p.categories.map((c) => c.label));
  assert.ok(labels.includes("Purchase") && labels.some((l) => /refund/i.test(l)) && labels.includes("Payment problem"));
  assert.ok(!shop.blueprint.categories.some((c) => c.channels.some((x) => x.type === "voice")), "no voice");
  assert.ok(shop.checks.every((c) => c.ok), JSON.stringify(shop.checks));

  const mc = designFromRequest("minecraft smp with staff applications, a builders role and a #server-ip channel");
  assert.equal(mc.archetype.key, "minecraft");
  assert.equal((mc.blueprint.features.tickets ?? []).length, 2, "support + applications panels");
  assert.ok(mc.checks.every((c) => c.ok), JSON.stringify(mc.checks));
  assert.equal(mc.blueprint.roles.filter((r) => /builder/i.test(r.name)).length, 1, "no duplicate builder role");

  const plain = designFromRequest("a chill hangout, no emojis, with a gaming section with clips and lfg");
  assert.ok(plain.checks.every((c) => c.ok), JSON.stringify(plain.checks));
  assert.ok(!plain.blueprint.categories.some((c) => /\p{Extended_Pictographic}/u.test(c.name)));
  assert.ok(!plain.requirements.sections.some((s) => /with/i.test(s.name)), "no glued section names");

  const saas = designFromRequest("saas product community for our api with billing tickets and a beta testers role");
  assert.equal(saas.archetype.key, "saas");
  assert.deepEqual(saas.requirements.tickets, ["billing"]);
  assert.equal(designFromRequest("fivem rp city").archetype.key, "fivem");
  assert.equal(designFromRequest("minecraft server with a store").archetype.key, "minecraft");
});

test("knowledge: picks relevant answers, spots questions, parses learned entries", async () => {
  const { relevantKnowledge, looksLikeQuestion, parseLearned, matchScore } = await import("../knowledge.js");
  const kb = [
    { id: 1, question: "My purchase didn't arrive after paying", answer: "Deliveries take up to 15 minutes. Check your DMs, then open a Purchase ticket with your order ID." },
    { id: 2, question: "How do I join the Minecraft server?", answer: "Use the IP play.example.net on version 1.21." },
    { id: 3, question: "How do I get verified?", answer: "Click Verify in #verify." },
  ];
  const hit = relevantKnowledge("i paid but my purchase never arrived??", kb);
  assert.equal(hit[0]?.id, 1);
  assert.equal(relevantKnowledge("what's the server ip for minecraft", kb)[0]?.id, 2);
  assert.equal(relevantKnowledge("lol", kb).length, 0);
  assert.ok(matchScore("purchases arriving", kb[0]) > 0.5);
  assert.ok(looksLikeQuestion("how do I get the builder role"));
  assert.ok(looksLikeQuestion("anyone know when the event starts?"));
  assert.ok(!looksLikeQuestion("gg"));
  assert.ok(!looksLikeQuestion("I love this server so much"));
  assert.deepEqual(parseLearned('Sure! {"question":"Payment went through but no rank","answer":"Ranks apply on next login; relog after 5 minutes."}'), { question: "Payment went through but no rank", answer: "Ranks apply on next login; relog after 5 minutes." });
  assert.equal(parseLearned('{"skip": true}'), null);
  assert.equal(parseLearned("no json"), null);
});

test("member pull: filters, ordering and safe role mapping", async () => {
  const { selectForPull, mapRoles, pullOptionsSchema } = await import("../pull.js");
  const d = (s: string) => new Date(s);
  const rows = [
    { userId: "100000000000000001", username: "a", roleNames: ["Member", "VIP"], createdAt: d("2026-01-01"), revoked: false },
    { userId: "100000000000000002", username: "b", roleNames: ["Member"], createdAt: d("2026-03-01"), revoked: false },
    { userId: "100000000000000003", username: "c", roleNames: ["Member"], createdAt: d("2026-02-01"), revoked: true },
    { userId: "100000000000000004", username: "d", roleNames: ["Moderator"], createdAt: d("2026-04-01"), revoked: false },
  ];
  const all = selectForPull(rows, pullOptionsSchema.parse({}), new Set(["100000000000000004"]));
  assert.deepEqual(all.pull.map((r) => r.username), ["a", "b"]);
  assert.equal(all.revoked, 1); assert.equal(all.already, 1);
  assert.deepEqual(selectForPull(rows, pullOptionsSchema.parse({ hadRoles: ["vip"] })).pull.map((r) => r.username), ["a"]);
  assert.deepEqual(selectForPull(rows, pullOptionsSchema.parse({ order: "newest", limit: 2 })).pull.map((r) => r.username), ["d", "b"]);
  assert.deepEqual(selectForPull(rows, pullOptionsSchema.parse({ since: "2026-02-15T00:00:00Z" })).pull.map((r) => r.username), ["b", "d"]);
  const target = [
    { id: "1", name: "member", managed: false, editable: true, dangerous: false },
    { id: "2", name: "VIP", managed: false, editable: false, dangerous: false },
    { id: "3", name: "Moderator", managed: false, editable: true, dangerous: true },
  ];
  assert.deepEqual(mapRoles(["Member", "VIP", "Moderator", "Gone"], target), ["1"]);
});

test("automation detectors", async () => {
  const a = await import("../auto.js");
  assert.deepEqual(a.detectSecrets("here: ghp_" + "a".repeat(36)), ["GitHub token"]);
  assert.deepEqual(a.detectSecrets("MTA" + "x".repeat(22) + ".Gabcde." + "y".repeat(30)), ["Discord bot token"]);
  assert.deepEqual(a.detectSecrets("normal chat about tokens"), []);
  assert.equal(a.ipLoggerIn("lol https://grabify.link/ABC"), "grabify.link");
  assert.equal(a.shortLinksIn("see https://bit.ly/xyz and https://example.com").length, 1);
  assert.deepEqual(a.fixSocialLinks("https://x.com/user/status/1"), ["https://fxtwitter.com/user/status/1"]);
  assert.deepEqual(a.fixSocialLinks("<https://x.com/user/status/1>"), []);
  assert.equal(a.messageLinksIn("https://discord.com/channels/111111111111111111/222222222222222222/333333333333333333")[0].messageId, "333333333333333333");
  assert.equal(a.foldName("Ädm1n"), "admin");
  assert.ok(a.similarity(a.foldName("xXSlayerXx"), a.foldName("xXS1ayerXx")) > 0.85);
  assert.equal(a.badName("discord.gg/free"), "contains a link");
  assert.equal(a.badName("★☆♡✿"), "unreadable");
  assert.equal(a.badName("Nova"), null);
  assert.equal(a.badName("z̷̢a̵l̶g̴o̸"), "zalgo text");
  assert.ok(a.soundsSolved("ok it works now, thanks!"));
  assert.ok(!a.soundsSolved("it still doesn't work"));
  assert.equal(a.priorityFor("I think my account got hacked"), "urgent");
  assert.equal(a.priorityFor("I paid but didn't get my rank"), "high");
  assert.equal(a.priorityFor("how do I change my nickname"), null);
  assert.equal(a.fingerprint("JOIN   https://x.com/a/b  <@123>"), a.fingerprint("join https://x.com/c @"));
});
