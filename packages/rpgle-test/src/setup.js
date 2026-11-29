import { expect } from 'vitest';
import { createRequire } from 'node:module';

const matchers = createRequire(import.meta.url)('./matchers.js');
expect.extend(matchers);
