import * as Crypto from 'expo-crypto';

import { expoTileStore } from './expoTileStore';
import { TileCache } from './tileCache';

/** One cache per app process so the 3-request limit and the index are shared. */
const requestSalt = Crypto.randomUUID();
export const tileCache = new TileCache(expoTileStore, {
  fetch: (...args) => fetch(...args),
  identify: (request) => Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    JSON.stringify([requestSalt, request.url, Object.entries(request.headers).sort(([a], [b]) => a.localeCompare(b))]),
  ),
  log: (message) => { if (__DEV__) console.warn(message); },
  uniqueId: () => Crypto.randomUUID().replaceAll('-', ''),
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
});
