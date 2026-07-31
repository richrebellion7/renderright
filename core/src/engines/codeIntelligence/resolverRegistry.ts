import type { Resolver } from './types.js';
import { missingImageResolver } from './resolvers/missingImage.js';
import { textOverflowResolver } from './resolvers/textOverflow.js';
import { horizontalOverflowResolver } from './resolvers/horizontalOverflow.js';

/**
 * Every real Resolver this milestone implements. Adding a future resolver requires
 * only a new file under resolvers/ plus one new entry here — no changes to index.ts,
 * which iterates this array generically.
 */
export const resolverRegistry: Resolver[] = [missingImageResolver, textOverflowResolver, horizontalOverflowResolver];
