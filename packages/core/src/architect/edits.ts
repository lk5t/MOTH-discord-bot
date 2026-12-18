import { blueprintSchema, type Blueprint, type BlueprintCategory, type BlueprintChannel } from "./blueprint.js";
import type { GuildSnapshot } from "./snapshot.js";
import { normaliseName } from "../util.js";

type Result = { blueprint: Blueprint; reply: string } | { error: string; unmatched: boolean };

/** Split only outside quotes, so channel topics and names can contain punctuation. */
function instructions(input: string) {
  const quoted: string[] = [];
  const masked = input.replace(/"([^"]*)"|“([^”]*)”/g, (_, straight, curly) => {
    quoted.push(straight ?? curly);
    return `\u0001${quoted.length - 1}\u0002`;
  });
  const parts = masked.split(/[;\n]+|(?:,\s*(?:and\s+)?|\s+(?:and\s+)?then\s+|\s+and\s+|\.\s+)(?=(?:add|create|build|make|set|move|rename|limit|put)\b)/i)
    .map(s => s.trim().replace(/\.$/, "")).filter(Boolean);
  function value(raw: string) {
    return raw.replace(/\u0001(\d+)\u0002/g, (_, n) => quoted[Number(n)] ?? "").trim();
  }
  return { parts, value };
}

const same = (a: string, b: string) => normaliseName(a) === normaliseName(b);
class RequestError extends Error {}
class Unmatched extends RequestError {}
function unique<T>(items: T[], name: string) {
  if (items.length > 1) throw new RequestError(`More than one match for “${name}”. Give them distinct names first.`);
  return items[0];
}

/** A precise edit is atomic. Never apply half a list or invent a missing target. */
export function editDraft(input: string, previous: Blueprint | null, snap: Pick<GuildSnapshot,"channels"|"roles">): Result | null {
  const { parts, value } = instructions(input.trim().replace(/^(?:please\s+)?(?:can you\s+)?/i,""));
  const bp = blueprintSchema.parse(previous ?? {});
  const notes: string[] = [];
  const unknown: string[] = [];
  const groups = () => [bp.channels, ...bp.categories.map(c=>c.channels)];
  function category(name: string): BlueprintCategory {
    if (!normaliseName(name)) throw new RequestError("Give the category a name containing letters or numbers.");
    const found = unique(bp.categories.filter(c=>same(c.name,name)),name);
    if (found) return found;
    const live = unique(snap.channels.filter(c=>c.type==="category" && same(c.name,name)),name);
    const keys = new Set([...bp.categories,...groups().flat()].map(c=>c.key ?? normaliseName(c.name)));
    let n = bp.categories.length+1;
    while (keys.has(`section_${n}`)) n++;
    const cat: BlueprintCategory = {key:`section_${n}`,name:live?.name ?? name, channels:[]};
    bp.categories.push(cat);
    return cat;
  }
  function locate(name: string) {
    return unique(groups().flatMap(list=>list.filter(c=>same(c.name,name)).map(channel=>({list,channel}))),name);
  }
  function current(name: string) {
    const found = locate(name);
    if (found) return found;
    const live = unique(snap.channels.filter(c=>c.type!=="category" && same(c.name,name)),name);
    if (!live || live.type==="other" || live.type==="category") throw new RequestError(`I couldn’t find #${name}. Check the name or create it first.`);
    const channel: BlueprintChannel = {name:live.name,type:live.type};
    bp.channels.push(channel);
    return {list:bp.channels,channel};
  }
  function put(item: ReturnType<typeof current>, target: string) {
    const dest = category(target).channels;
    if (dest !== item.list) {
      item.list.splice(item.list.indexOf(item.channel),1);
      dest.push(item.channel);
    }
  }
  function run(line: string): string | null {
    const s = line.replace(/^(?:also|please)\s+/i,"").replace(/^(?:add|build|make|create)\s+(?:(?:a|an|the|new)\s+)*/i,"add ");
    let m = s.match(/^(?:rename|set|name) (?:the )?server(?: name)?(?: to)? (.+)$/i);
    if (m) {
      const name = value(m[1]);
      bp.identity = {...bp.identity,name};
      return `Server name → ${name}`;
    }
    m = s.match(/^add (roles|(?:text |voice |forum |stage |announcement )?channels) (?:called |named )?(.+?)(?: (?:in|under|inside) (\S+))?$/i);
    if (m && /,|\band\b/i.test(m[2])) {
      const names = m[2].split(/\s*(?:,\s*(?:and\s+)?|\s+and\s+)\s*/i);
      if (names.length>50 || names.some(n=>!n || /\s/.test(n))) throw new RequestError("Use up to 50 names. Put names with spaces in quotes.");
      const singular = m[1].slice(0,-1);
      const destination = m[3] ? ` in ${m[3]}` : "";
      const notes = names.map(name=>run(`add ${singular} ${name}${destination}`));
      if (notes.some(n=>!n)) throw new RequestError("Check the names in this list.");
      return notes.join("\n• ");
    }
    m = s.match(/^add role (?:called |named )?@?(\S+)(?: (?:in |color |colour |with colou?r )?(#[0-9a-f]{6}))?$/i);
    if (m) {
      const name = value(m[1]);
      if (!normaliseName(name) || same(name,"everyone")) throw new RequestError("Choose a distinct role name.");
      let role = unique(bp.roles.filter(r=>same(r.name,name)),name);
      if (!role) {
        const live = unique(snap.roles.filter(r=>same(r.name,name)),name);
        if (live?.managed || live?.everyone) throw new RequestError(`Discord manages ${name}.`);
        let n = bp.roles.length + 1;
        while (bp.roles.some(r=>r.key===`custom_${n}`)) n++;
        role = {key:`custom_${n}`,name:live?.name ?? name};
        bp.roles.push(role);
      }
      if (m[2]) role.color = m[2];
      return `Role · ${name} ${m[2] ?? ""}`.trim();
    }
    m = s.match(/^add (private )?category (?:called |named )?(\S+)(?: for @?(\S+))?$/i);
    if (m) {
      const name = value(m[2]);
      const cat = category(name);
      if (m[1] || m[3]) {
        if (!m[3]) throw new RequestError("Name a role for the private category, e.g. private category Studio for @Artists.");
        const role = value(m[3]);
        const match = unique(bp.roles.filter(r=>same(r.name,role)),role);
        const existing = unique(snap.roles.filter(r=>same(r.name,role)),role);
        if (same(role,"everyone") || (!match && !existing)) throw new RequestError(`Create the ${role} role first, or choose an existing role.`);
        cat.private = true;
        cat.visibleTo = [match?.key ?? existing!.name];
      }
      return `Category · ${name}`;
    }
    m = s.match(/^add (?:(\d+) )?(read[- ]only )?(?:(text|voice|forum|announcement|stage) )?channels? (?:called |named )?#?(\S+)(?: (?:under|inside|in) (?:category )?(\S+))?(?: (?:with )?(?:limit(?: of)?|for) (\d+)(?: people| users| members)?)?$/i);
    if (m) {
      const count = Number(m[1] ?? 1);
      const type = (m[3]?.toLowerCase() ?? "text") as BlueprintChannel["type"];
      const voice = type==="voice" || type==="stage";
      if (count<1 || count>50) throw new RequestError("Choose between 1 and 50 channels per group.");
      if (m[6] && !voice) throw new RequestError("Member limits apply to voice or stage channels.");
      const base = value(m[4]);
      if (!normaliseName(base)) throw new RequestError("Give the channel a name containing letters or numbers.");
      for (let i=1;i<=count;i++) {
        const name = (base + (count>1 ? ` ${i}` : "")).replace(/\s+/g, voice ? " " : "-");
        const live = unique(snap.channels.filter(c=>c.type!=="category" && same(c.name,name)),name);
        let item = locate(name);
        if (!item && live) item = current(name);
        if (!item) {
          const channel = {name,type};
          item = {list:bp.channels,channel};
          bp.channels.push(channel);
        }
        if (item.channel.type !== type) throw new RequestError(`${name} already has a different channel type. Choose another name.`);
        if (m[2]) item.channel.readOnly = true;
        if (m[6]) item.channel.userLimit = Number(m[6]);
        if (m[5]) put(item,value(m[5]));
      }
      return `${count} × ${type} · ${base}${m[5]?` in ${value(m[5])}`:""}`;
    }
    m = s.match(/^add (?:channel )?#?(\S+) read[- ]only$/i);
    if (m && /^make /i.test(line)) {
      const c = current(value(m[1])).channel;
      c.readOnly = true;
      return `Read-only · ${c.name}`;
    }
    m = s.match(/^(move|put|rename) (?:channel )?#?(\S+) (?:to|in|under|into) (?:category )?#?(\S+)$/i);
    if (m) {
      const item = current(value(m[2])), to = value(m[3]);
      const c = item.channel;
      if (m[1].toLowerCase()==="rename") {
        if (!same(c.name,to) && (locate(to) || snap.channels.some(x=>x.type!=="category" && same(x.name,to)))) throw new RequestError(`${to} already exists.`);
        const old = c.name;
        c.renameFrom ??= old;
        c.key ??= normaliseName(old).slice(0,60);
        c.name = to;
        return `Rename ${old} → ${to}`;
      }
      put(item,to);
      return `Move ${c.name} → ${to}`;
    }
    m = s.match(/^set (?:the )?(slowmode|topic|user limit|limit) (?:on |for |of )?#?(\S+) (?:to )?(.+)$/i);
    if (m) {
      const c = current(value(m[2])).channel;
      const field = m[1].toLowerCase(), arg = value(m[3]);
      const voice = c.type==="stage" || c.type==="voice";
      if (field.includes("limit")) {
        if (!voice || !/^\d{1,2}$/.test(arg)) throw new RequestError("Set a voice limit between 0 and 99.");
        c.userLimit = Number(arg);
      } else if (voice) throw new RequestError("Choose a text channel for topics and slowmode.");
      else if (field==="topic") c.topic = arg;
      else {
        const time = arg.match(/^(\d+)\s*(s|seconds?|m|minutes?|h|hours?)?$/i);
        if (!time) throw new RequestError("Use a slowmode duration like 30s, 5m, or 1h.");
        c.slowmode = Number(time[1])*({m:60,h:3600}[time[2]?.[0].toLowerCase()] ?? 1);
      }
      return `${c.name} · ${field} → ${arg}`;
    }
    return null;
  }
  try {
    for (const part of parts) {
      const note = run(part);
      if (note) notes.push(note); else unknown.push(value(part));
    }
    if (!notes.length) return null;
    if (groups().reduce((sum,list)=>sum+list.length, bp.categories.length)>500 || bp.categories.some(cat=>cat.channels.length>50)) {
      throw new RequestError("Split this layout into smaller sections. Use up to 50 channels per category and 500 channels including categories.");
    }
    if (unknown.length) throw new Unmatched(`I couldn’t match “${unknown[0].slice(0,100)}”. Send it separately or rephrase that line.`);
    const result = blueprintSchema.safeParse(bp);
    if (!result.success) {
      const issue = result.error.issues[0];
      throw new RequestError(`Check ${issue.path.join(".")} — ${issue.message}`);
    }
    return {blueprint:result.data,reply:notes.map(n=>`• ${n}`).join("\n").slice(0,1500)};
  } catch (err) {
    if (err instanceof RequestError) return {error:err.message, unmatched:err instanceof Unmatched};
    throw err;
  }
}
