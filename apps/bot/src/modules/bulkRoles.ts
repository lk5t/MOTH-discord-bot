import { randomUUID } from "node:crypto";
import { PermissionFlagsBits as P, type Guild, type GuildMember } from "discord.js";
import { eq } from "drizzle-orm";
import { getDb, getGuildConfig, ticketPanels } from "@moth/core";

const sensitive = [P.Administrator,P.ManageGuild,P.ManageRoles,P.ManageChannels,P.ManageWebhooks,
  P.ManageMessages,P.ManageThreads,P.KickMembers,P.BanMembers,P.ModerateMembers,P.MentionEveryone,
  P.ViewAuditLog,P.ManageNicknames,P.ManageEvents,P.MuteMembers,P.DeafenMembers,P.MoveMembers,
  P.ManageGuildExpressions,P.ViewGuildInsights];

export function validateRole(guild:Guild,actor:GuildMember,id:string) {
  const role=guild.roles.cache.get(id);
  if (!role || role.managed || id===guild.id || !role.editable || !guild.members.me?.permissions.has(P.ManageRoles))
    throw Error("Choose an editable role below MOTH and check its Manage Roles permission.");
  if (!actor.permissions.has(P.ManageRoles) || (actor.id!==guild.ownerId && actor.roles.highest.comparePositionTo(role)<=0))
    throw Error("You need Manage Roles and a higher role than the one selected.");
  if (role.permissions.any(sensitive)) throw Error("Staff and management roles cannot be given to everyone.");
  return role;
}

async function loadPolicy(guildId:string) {
  const [cfg,panels]=await Promise.all([getGuildConfig(guildId),getDb().select({
    staff:ticketPanels.staffRoleIds,categories:ticketPanels.categories,
  }).from(ticketPanels).where(eq(ticketPanels.guildId,guildId))]);
  const staff=panels.flatMap(p=>[...p.staff,...p.categories.flatMap(c=>c.staffRoleIds)]);
  return {cfg,staff};
}

async function inspect(guild:Guild,actorId:string,roleId:string,policy:typeof loadPolicy) {
  const [actor,{cfg,staff}]=await Promise.all([guild.members.fetch({user:actorId,force:true}),policy(guild.id)]);
  const role=validateRole(guild,actor,roleId);
  const restricted=[...staff,...cfg.moderation.adminRoleIds,...cfg.moderation.moderatorRoleIds,...cfg.dashboard.moderatorRoleIds,
    ...cfg.dashboard.viewerRoleIds,...cfg.security.trustedRoleIds,...cfg.automod.exemptRoleIds,...cfg.modmail.staffRoleIds,
    ...cfg.suggestions.staffRoleIds,...cfg.community.giveawayManagerRoleIds,cfg.verification.unverifiedRoleId];
  if (restricted.includes(roleId)) throw Error("This role is reserved for staff, special access or unverified members.");
  const channels=guild.channels.cache.filter(c=>!c.isThread() && c.permissionOverwrites.cache.has(roleId));
  const grants:string[]=[];
  for (const c of channels.values()) {
    if (c.isThread()) continue;
    const allow=c.permissionOverwrites.cache.get(roleId)?.allow;
    if (allow?.any(sensitive)) throw Error("This role has management permissions in a channel.");
    if (allow?.has(P.ViewChannel)) grants.push(c.id);
  }
  const verified=cfg.verification.verifiedRoleId===roleId;
  return {actor,role,verified,channels:grants.length,signature:JSON.stringify([role.name,role.permissions.bitfield.toString(),verified,grants.sort()])};
}

type Job={
  id:string; actorId:string; roleId:string; name:string; verified:boolean; channels:number; signature:string;
  state:"scanning"|"ready"|"running"|"stopping"|"cancelled"|"done"|"failed";
  bots:number; existing:number; total:number; added:number; skipped:number; failed:number; error?:string;
  targets:string[];
};
const jobs=new Map<string,Job>();
function expire(guildId:string,job:Job) {
  setTimeout(()=>{
    if (jobs.get(guildId)===job && !["running","stopping"].includes(job.state)) jobs.delete(guildId);
  },600_000).unref();
}
export function bulkStatus(guild:Guild,actorId:string) {
  const j=jobs.get(guild.id);
  if (!j || j.actorId!==actorId) return null;
  const {targets,signature,actorId:owner,...view}=j;
  return view;
}

export function countMember(m:GuildMember,j:Pick<Job,"bots"|"existing"|"roleId"|"targets">) {
  if (m.user.bot) j.bots++;
  else if (m.roles.cache.has(j.roleId)) j.existing++;
  else j.targets.push(m.id);
}

async function scan(guild:Guild,j:Job) {
  let after="0";
  while (j.state==="scanning") {
    const batch=await guild.members.list({limit:1000,after});
    for (const m of batch.values()) countMember(m,j);
    if (batch.size<1000) break;
    after=batch.lastKey()!;
  }
  j.total=j.targets.length;
  j.state=j.state==="stopping"?"cancelled":"ready";
}

async function apply(guild:Guild,j:Job,policy:typeof loadPolicy) {
  let actor:GuildMember|undefined;
  for (const [index,id] of j.targets.entries()) {
    if (j.state!=="running") break;
    if (!actor || index%25===0) {
      const check=await inspect(guild,j.actorId,j.roleId,policy);
      if (check.signature!==j.signature) throw Error("Role or channel access changed. Preview again.");
      actor=check.actor;
    }
    const m=await guild.members.fetch(id).catch(()=>null);
    if (!m) { j.failed++; continue; }
    if (m.user.bot || m.roles.cache.has(j.roleId)) { j.skipped++; continue; }
    if (j.state!=="running") break;
    const current=guild.members.cache.get(actor.id);
    if (!current) throw Error("The admin is no longer available.");
    const role=validateRole(guild,current,j.roleId);
    if (role.name!==j.name) throw Error("The role changed. Preview again.");
    try {
      await m.roles.add(j.roleId,`Dashboard bulk role by ${j.actorId}`);
      j.added++;
    } catch { j.failed++; }
  }
  j.state=j.state==="stopping"?"cancelled":"done";
}

function background(guild:Guild,j:Job,task:Promise<void>) {
  void task.catch(e=>{j.state="failed";j.error=e instanceof Error?e.message:"Discord request failed";})
    .finally(()=>{if(j.state!=="ready") j.targets=[];expire(guild.id,j);});
}

export async function bulkAction(guild:Guild,actorId:string,action:"preview"|"apply"|"stop",roleId:string,id?:string,policy=loadPolicy) {
  const current=jobs.get(guild.id);
  if (action==="preview") {
    if (current && ["scanning","running","stopping"].includes(current.state)) throw Error("A bulk role job is already in progress.");
    const check=await inspect(guild,actorId,roleId,policy);
    if (jobs.get(guild.id)!==current || (current && ["running","stopping"].includes(current.state))) throw Error("Another preview started. Refresh and try again.");
    const j:Job={id:randomUUID(),actorId,roleId,name:check.role.name,verified:check.verified,channels:check.channels,
      signature:check.signature,state:"scanning",bots:0,existing:0,total:0,added:0,skipped:0,failed:0,targets:[]};
    jobs.set(guild.id,j);
    background(guild,j,scan(guild,j));
  } else {
    if (!current || current.id!==id || current.actorId!==actorId || current.roleId!==roleId)
      throw Error("Preview expired. Preview the role again.");
    if (action==="apply") {
      if (current.state!=="ready" || !current.total) throw Error("No pending assignment to confirm.");
      current.state="running";
      background(guild,current,apply(guild,current,policy));
    } else if (current.state==="running" || current.state==="scanning") current.state="stopping";
  }
  return bulkStatus(guild,actorId);
}
