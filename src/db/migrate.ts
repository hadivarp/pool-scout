import { loadConfig } from '../config.ts';
import { Store } from './index.ts';

const store = new Store(loadConfig().databaseUrl);
await store.migrate();
await store.close();
console.log('migrations applied');
