import { chunkPages } from './chunk.js';
import { rankBySimilarity } from './retrieve.js';

const TRANSFORMERS = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2';
const MODEL = 'Xenova/all-MiniLM-L6-v2';
const $ = (id) => document.getElementById(id);
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const unpack = (base64) => new Float32Array(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)).buffer);
const FILE_NAMES = { 'networks-lecture.txt': 'Computer networks lecture', 'machine-learning-lecture.txt': 'Machine learning lecture' };

const data = await (await fetch('data.json')).json();
const sample = data.passages.map((p) => ({ ...p, vector: unpack(p.vector) }));
const known = new Map(Object.entries(data.sentences).map(([text, vector]) => [text, unpack(vector)]));
let passages = sample;
let own = false;

/* The model is only downloaded for a question or notes of your own. */
let loading;
function model(say) {
  loading ??= (async () => {
    say('Downloading the search model. This happens once…');
    const { pipeline } = await import(TRANSFORMERS);
    const extract = await pipeline('feature-extraction', MODEL, {
      dtype: 'q8',
      progress_callback: (p) => {
        if (p.status === 'progress' && p.file?.endsWith('.onnx')) say(`Downloading the search model: ${Math.round(p.progress)}%`);
      },
    });
    return async (texts) => (await extract(texts, { pooling: 'mean', normalize: true })).tolist().map((v) => Float32Array.from(v));
  })().catch((error) => { loading = undefined; throw error; });
  return loading;
}

const sentencesOf = (text) => text.split(/(?<=[.!?])\s+/);

async function show(vector, embed) {
  const ranked = rankBySimilarity(vector, passages);
  const covered = ranked[0].similarity >= data.minSimilarity;
  const top = ranked.slice(0, covered ? data.topK : 1);
  const missing = [...new Set(top.flatMap((p) => sentencesOf(p.text)))].filter((s) => !known.has(s));
  if (missing.length && embed) (await embed(missing)).forEach((v, i) => known.set(missing[i], v));

  const verdict = $('verdict');
  verdict.replaceChildren();
  if (covered) verdict.append(`The closest ${top.length === 1 ? 'passage' : `${top.length} passages`}, best match first. The brighter the marker, the closer the match.`);
  else verdict.append(el('b', 'no', 'Your notes don’t seem to cover this.'), ' The nearest passage is below the cut-off, so the app would refuse to answer. Here it is anyway.');
  if (!covered && !own) verdict.querySelector('b').textContent = 'These notes don’t seem to cover this.';

  $('results').classList.toggle('faded', !covered);
  $('results').replaceChildren(...top.map((p, i) => {
    const item = el('li', 'sheet');
    const where = el('div', 'where');
    where.append(el('span', '', FILE_NAMES[p.file] ?? p.file), el('span', '', `similarity ${p.similarity.toFixed(2)}`));
    const quote = el('blockquote');
    const parts = sentencesOf(p.text);
    const scores = parts.map((s) => (known.has(s) ? rankBySimilarity(vector, [{ vector: known.get(s) }])[0].similarity : -1));
    const best = scores.indexOf(Math.max(...scores));
    parts.forEach((s, j) => {
      if (j) quote.append(' ');
      if (!covered || j !== best) return quote.append(s);
      const mark = el('mark', '', s);
      mark.style.setProperty('--ink-level', `${Math.round(Math.min(1, Math.max(0.18, (scores[j] - 0.15) / 0.4)) * 100)}%`);
      quote.append(mark);
    });
    item.append(el('span', 'n', String(i + 1)), where, quote);
    return item;
  }));
}

const press = (active) => document.querySelectorAll('#presets button').forEach((b) => b.setAttribute('aria-pressed', String(b === active)));

async function busy(form, say, work) {
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try { await work(); say(''); }
  catch (error) { console.warn(error); say('The search model could not be loaded. Check your connection and try again. The sample questions work without it.'); }
  finally { button.disabled = false; }
}

$('form').addEventListener('submit', (event) => {
  event.preventDefault();
  const question = $('q').value.trim();
  if (!question) return;
  const preset = !own && data.presets.find((p) => p.question === question);
  if (preset) return void show(unpack(preset.vector));
  const say = (text) => { $('status').textContent = text; };
  press(null);
  busy(event.target, say, async () => {
    const embed = await model(say);
    say('Searching…');
    await show((await embed([question]))[0], embed);
  });
});

data.presets.forEach(({ question, vector }) => {
  const item = el('li');
  const button = el('button', '', question);
  button.type = 'button';
  button.addEventListener('click', () => {
    if (own) useSample();
    $('q').value = question;
    $('status').textContent = '';
    press(button);
    show(unpack(vector));
  });
  item.append(button);
  $('presets').append(item);
});

$('file').addEventListener('change', async (event) => {
  const file = event.target.files[0];
  if (file) $('own').value = (await file.text()).slice(0, 60000);
});

$('own-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const say = (text) => { $('own-status').textContent = text; };
  const chunks = chunkPages([{ page: null, text: $('own').value }]);
  if (!chunks.length) { say('Paste some notes first, or open a text file.'); $('own').focus(); return; }
  busy(event.target, say, async () => {
    const embed = await model(say);
    const vectors = [];
    for (let i = 0; i < chunks.length; i += 8) {
      say(`Reading passage ${i + 1} of ${chunks.length}…`);
      vectors.push(...(await embed(chunks.slice(i, i + 8).map((c) => c.text))));
    }
    passages = chunks.map((c, i) => ({ id: `own-${i}`, file: 'Your notes', text: c.text, vector: vectors[i] }));
    own = true;
    press(null);
    $('reset').hidden = false;
    $('results').replaceChildren();
    $('verdict').textContent = `Your notes are ready: ${passages.length} ${passages.length === 1 ? 'passage' : 'passages'}. Ask them something.`;
    $('q').value = '';
    $('q').focus();
  });
});

function useSample() {
  passages = sample;
  own = false;
  $('reset').hidden = true;
}
$('reset').addEventListener('click', () => { useSample(); document.querySelector('#presets button').click(); });

document.querySelectorAll('.grid').forEach((grid) => {
  for (let i = 0; i < 30; i++) grid.append(el('i', i < +grid.dataset.hit ? 'hit' : ''));
});
document.querySelector('#presets button').click();
