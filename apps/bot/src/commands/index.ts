import type { ComponentHandler, MessageMenu, SlashCommand } from "./types.js";
import { smartCommands, messageMenus } from "./smart.js";
import { pullCommands, pullComponents } from "./pull.js";
import { autoComponents } from "../modules/auto.js";
import { ticketAssistantComponents } from "../modules/ticketAssistant.js";
import { moderationCommands } from "./moderation.js";
import { ticketCommands } from "./tickets.js";
import { architectCommands, architectComponents } from "./architect.js";
import { aiCommands } from "./ai.js";
import { communityCommands } from "./community.js";
import { adminCommands, backupComponents } from "./admin.js";
import { ticketComponents } from "../modules/tickets.js";
import { verifyComponents } from "../modules/welcome.js";
import { roleMenuComponents } from "../modules/roleMenus.js";
import { giveawayComponents } from "../modules/giveaways.js";
import { pollComponents } from "../modules/polls.js";
import { appealReviewComponents } from "../modules/appeals.js";
import { toolCommands, setupComponents } from "./tools.js";
import { suggestionComponents } from "../modules/suggestions.js";
import { tempVoiceComponents } from "../modules/tempVoice.js";
import { applicationComponents } from "../modules/applications.js";
import { coOwnerComponents } from "../modules/coowner.js";

export const commands: SlashCommand[] = [...moderationCommands, ...ticketCommands, ...architectCommands, ...aiCommands, ...communityCommands, ...adminCommands, ...toolCommands, ...smartCommands, ...pullCommands];
export const menus: MessageMenu[] = messageMenus;
export const menuMap = new Map(menus.map((m) => [m.data.name, m]));
/** Everything registered with Discord: slash commands + right-click menus. */
export const commandBodies = () => [...commands.map((c) => c.data), ...menus.map((m) => m.data)];
export const commandMap = new Map(commands.map((c) => [c.data.name, c]));
export const BUILTIN_NAMES = new Set(commands.map((c) => c.data.name));

export const components: ComponentHandler[] = [ticketComponents, architectComponents, verifyComponents, roleMenuComponents, giveawayComponents, pollComponents, appealReviewComponents, backupComponents, setupComponents, suggestionComponents, tempVoiceComponents, applicationComponents, coOwnerComponents, ticketAssistantComponents, pullComponents, autoComponents];
export const componentMap = new Map(components.map((c) => [c.prefix, c]));
