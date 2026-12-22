import { createClient } from 'redis';

const CHUNKS_KEY = 'study_helper:chunks';
const META_KEY = 'study_helper:meta';
const HISTORY_KEY = 'agent_history';
const LEGACY_CHUNKS_KEY = 'lecture_chunks'; // text-only chunks written by version 1
const HISTORY_LIMIT = 1000;

export async function connectStore({ host, port, password }) {
  let wasReady = false;
  let reported = false;
  const client = createClient({
    password,
    // While Redis is down, fail at once instead of holding commands until it returns.
    disableOfflineQueue: true,
    socket: {
      host,
      port,
      // Give up quickly at startup, but ride out a Redis restart later on.
      reconnectStrategy: (retries) => (wasReady ? Math.min(retries * 200, 2000) : false),
    },
  });
  client.on('ready', () => {
    wasReady = true;
    reported = false;
  });
  client.on('error', (error) => {
    if (!wasReady || reported) return; // report each outage once, not every reconnect attempt
    reported = true;
    console.error('Lost connection to Redis:', error.message);
  });
  try {
    await client.connect();
  } catch (error) {
    throw new Error(`Cannot reach Redis at ${host}:${port} (${error.message || error.code}). Start it with: docker compose up -d`);
  }
  return createStore(client);
}

export function createStore(client) {
  return {
    /** Returns { embedderId, chunks } or null when nothing has been ingested. */
    async loadIndex() {
      const [meta, rows] = await Promise.all([client.get(META_KEY), client.hGetAll(CHUNKS_KEY)]);
      if (!meta) return null;
      const chunks = Object.entries(rows).map(([id, json]) => {
        const { vector, ...chunk } = JSON.parse(json);
        return { id, ...chunk, vector: decodeVector(vector) };
      });
      return { ...JSON.parse(meta), chunks };
    },

    /** Replaces the whole index in one transaction, so readers never see half of it. */
    async saveIndex({ embedderId, chunks }) {
      const transaction = client.multi().del([CHUNKS_KEY, LEGACY_CHUNKS_KEY]);
      for (const { id, vector, ...chunk } of chunks) {
        transaction.hSet(CHUNKS_KEY, id, JSON.stringify({ ...chunk, vector: encodeVector(vector) }));
      }
      transaction.set(META_KEY, JSON.stringify({ embedderId, ingestedAt: new Date().toISOString() }));
      await transaction.exec();
    },

    async addInteraction(interaction) {
      await client
        .multi()
        .lPush(HISTORY_KEY, JSON.stringify({ timestamp: new Date().toISOString(), ...interaction }))
        .lTrim(HISTORY_KEY, 0, HISTORY_LIMIT - 1)
        .exec();
    },

    close: () => client.close(),
  };
}

export function encodeVector(vector) {
  return Buffer.from(vector.buffer, vector.byteOffset, vector.byteLength).toString('base64');
}

export function decodeVector(base64) {
  // Copied because Float32Array needs 4-byte alignment, which a pooled Buffer doesn't promise.
  return new Float32Array(Uint8Array.from(Buffer.from(base64, 'base64')).buffer);
}
