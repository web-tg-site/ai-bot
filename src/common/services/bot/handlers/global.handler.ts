import { Telegraf } from 'telegraf';
import { registerChatIdHandler } from './chat-id.handler';
import { registerStartHandler } from './start.handler';
import { registerTestSubHandler } from './test-sub.handler';
import { registerAiHandler } from './ai.handler';
import { registerAiToolHandlers } from './ai-tool.handler';
import { registerSupportHandler } from './support.handler';
import { registerSubHandler } from './sub.handler';
import { registerStarsPaymentHandler } from './stars-payment.handler';
import { registerSettingsHandler } from './settings.handler';
import { registerGptChatHandlers } from './gpt-chat.handler';
import { registerNotifyHandler } from './notify.handler';

import { BotHandlerDeps } from '../types/bot-handler-deps.type';

export type { BotHandlerDeps };

export const registerGlobalHandler = (bot: Telegraf, deps: BotHandlerDeps) => {
    registerChatIdHandler(bot);
    registerStartHandler(bot, deps.userModelService);
    registerTestSubHandler(bot, deps.userModelService, deps.notifyService);
    registerAiHandler(bot, deps);
    registerSupportHandler(bot, deps.userModelService, deps.supportService);
    registerSubHandler(bot, deps);
    registerStarsPaymentHandler(bot, deps);
    registerAiToolHandlers(bot, deps);
    registerSettingsHandler(bot, deps.userModelService);
    registerGptChatHandlers(bot, deps);
    registerNotifyHandler(bot, deps.notifyService);
};
