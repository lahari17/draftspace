// Runs in every test worker before test files are imported, so src/config/env.ts and src/db.ts
// only ever see the validated test configuration.
import { loadTestEnv } from './loadTestEnv.js';

loadTestEnv();
