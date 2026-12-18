import { type Interaction } from "discord.js";
import { commandMap, componentMap, menuMap } from "./commands/index.js";
import { runCustomSlash } from "./modules/customCommands.js";
import { handleDmAppeal } from "./modules/appeals.js";
import { handleModmailInteraction } from "./modules/modmail.js";
import { hasAccess } from "./lib/permissions.js";
import { respondError } from "./lib/util.js";
import { rememberInteraction, withTheme } from "./lib/embeds.js";
import { log } from "./context.js";
import { analytics } from "./modules/analytics.js";
import { handleRating } from "./modules/auto.js";

export async function handleInteraction(i: Interaction): Promise<void> {
  rememberInteraction(i.token, i.guildId);
  return withTheme(i.guild, () => handle(i));
}

async function handle(i: Interaction): Promise<void> {
  try {
    if (await handleDmAppeal(i)) return;
    if (await handleModmailInteraction(i)) return;
    if (await handleRating(i)) return;
    if (!i.inCachedGuild()) {
      if (i.isRepliable()) await respondError(i, "MOTH commands only work inside servers.");
      return;
    }
    if (i.isAutocomplete()) {
      await commandMap.get(i.commandName)?.autocomplete?.(i).catch(() => undefined);
      return;
    }
    if (i.isChatInputCommand()) {
      analytics.command(i.guildId);
      const cmd = commandMap.get(i.commandName);
      if (!cmd) { if (!(await runCustomSlash(i))) await respondError(i, "Unknown command."); return; }
      const sub = i.options.getSubcommand(false);
      const required = (sub && cmd.subAccess?.[sub]) || cmd.access;
      if (required && required !== "member" && !(await hasAccess(i.member, required))) {
        await respondError(i, `You need **${required}** access to use this command.`);
        return;
      }
      const start = performance.now();
      try {
        await cmd.execute(i);
      } finally {
        const ms = performance.now() - start;
        if (ms > 2500) log.warn({ guild:i.guildId, command:i.commandName, ms }, "slow command");
      }
      return;
    }
    if (i.isMessageContextMenuCommand()) {
      analytics.command(i.guildId);
      await menuMap.get(i.commandName)?.execute(i);
      return;
    }
    if (i.isMessageComponent() || i.isModalSubmit()) {
      const [ns, prefix, ...args] = i.customId.split(":");
      if (ns !== "moth") return;
      const handler = componentMap.get(prefix);
      if (handler) await handler.handle(i, args);
    }
  } catch (err) {
    log.error({ err, type: i.type, guild: i.guildId }, "interaction failed");
    const code = (err as {code?:number})?.code;
    await respondError(i, code === 50013 || code === 50001
      ? "I’m missing access. Check my role position and this channel’s permissions."
      : "I couldn’t finish this request. Check what changed before trying again.");
  }
}
