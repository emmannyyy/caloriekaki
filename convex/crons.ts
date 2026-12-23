import { cronJobs } from 'convex/server';
import { internal } from './_generated/api';

const crons = cronJobs();
crons.interval('clear old counters', { hours: 1 }, internal.ai.cleanUp, {});
export default crons;
