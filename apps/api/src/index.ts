import Fastify from 'fastify';
import { existsSync } from 'node:fs';
import { demoPath, readSummary } from '@nightguard/storage';

const api = Fastify();
api.get('/health', async () => ({ok:true}));
api.get('/api/demo', async () => {
  const file = demoPath();
  return { mode:'fixture', summary:existsSync(file) ? readSummary(file) : null };
});
await api.listen({ host:'127.0.0.1', port:4317 });
