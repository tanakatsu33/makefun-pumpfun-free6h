import { runBot } from './vendor/agentfun-bot.ts';
import { Strategy } from './strategy.ts';

await runBot(new Strategy());
