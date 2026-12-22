import 'dotenv/config';
import readline from 'node:readline/promises';
import { GoogleGenAI } from '@google/genai';
import { createAgent } from './src/agent.js';
import { describeSource } from './src/answer.js';
import { loadConfig, requireGeminiKey } from './src/config.js';
import { createEmbedder } from './src/embed.js';
import { connectStore } from './src/store.js';

function printAnswer({ text, refused, sources, invalidCitations, found }) {
  console.log(`\n${text}\n`);
  if (refused) return;
  if (sources.length) {
    console.log('Sources:');
    for (const { number, chunk } of sources) {
      console.log(`  [${number}] ${describeSource(chunk)} (similarity ${chunk.similarity.toFixed(2)})`);
    }
  } else {
    console.log('Warning: this answer cites no source. Check it against these notes:');
    for (const chunk of found) console.log(`  ${describeSource(chunk)}`);
  }
  if (invalidCitations.length) {
    console.log(`Warning: the answer cites sources that do not exist: ${invalidCitations.map((n) => `[${n}]`).join(' ')}`);
  }
  console.log();
}

async function chat(agent) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  rl.setPrompt('You: ');
  rl.prompt();
  for await (const line of rl) {
    const question = line.trim();
    if (question.toLowerCase() === 'exit') break;
    if (question) {
      try {
        const answer = await agent.ask(question);
        printAnswer(answer);
        if (answer.historyError) console.error(`Not saved to history: ${answer.historyError.message}\n`);
      } catch (error) {
        console.error(`\nCould not answer: ${error.message}\n`);
      }
    }
    rl.prompt();
  }
  rl.close();
}

let store;
try {
  const config = loadConfig();
  const client = new GoogleGenAI({ apiKey: requireGeminiKey(config) });
  store = await connectStore(config.redis);
  const agent = await createAgent({
    store,
    embedder: await createEmbedder(config),
    client,
    model: config.chatModel,
    topK: config.topK,
    minSimilarity: config.minSimilarity,
  });
  console.log(`Study Helper is ready, with ${agent.chunkCount} chunks of notes. Ask a question, or type "exit" to quit.\n`);
  await chat(agent);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await store?.close();
}
