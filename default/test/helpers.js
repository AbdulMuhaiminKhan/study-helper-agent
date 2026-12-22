import { normalise } from '../src/embed.js';

/** Stand-in embedder: one dimension per known concept, so matches are predictable. */
export function conceptEmbedder(concepts, id = 'fake:concepts') {
  const calls = [];
  const embed = (text) =>
    normalise([...concepts.map((words) => (words.some((word) => text.toLowerCase().includes(word)) ? 1 : 0)), 0.01]);
  return {
    id,
    calls,
    embedDocuments: async (texts) => {
      calls.push(...texts);
      return texts.map(embed);
    },
    embedQuery: async (text) => embed(text),
  };
}

export function memoryStore(index = null) {
  const interactions = [];
  return {
    interactions,
    loadIndex: async () => index,
    saveIndex: async (next) => { index = next; },
    addInteraction: async (interaction) => { interactions.push(interaction); },
  };
}

/** Stand-in Gemini client that returns the given replies in order and records requests. */
export function fakeGemini(...replies) {
  const requests = [];
  return {
    requests,
    models: {
      generateContent: async (request) => {
        requests.push(request);
        const reply = replies.shift();
        if (reply instanceof Error) throw reply;
        return { text: reply };
      },
    },
  };
}
