<p align="center">
  <img src="docs/banner.svg" alt="Study Helper Agent: grounded RAG study assistant" width="100%">
</p>

<p align="center">
  <img alt="Node.js" src="https://img.shields.io/badge/Node.js-22.3%2B-339933?style=flat-square&logo=nodedotjs&logoColor=white">
  <img alt="Gemini" src="https://img.shields.io/badge/Google%20Gemini-3.8%20Flash-8E75B2?style=flat-square&logo=googlegemini&logoColor=white">
  <img alt="Redis" src="https://img.shields.io/badge/Redis-7-DC382D?style=flat-square&logo=redis&logoColor=white">
  <img alt="Docker" src="https://img.shields.io/badge/Docker-Compose-2496ED?style=flat-square&logo=docker&logoColor=white">
  <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-green?style=flat-square">
</p>

<p align="center">
  Ask questions about your own lecture notes and get answers with page citations.<br>
  Semantic search finds the right passages, <b>Google Gemini</b> answers from them. If your notes don't cover it, it is told to say so.
</p>

<p align="center"><b><a href="https://abdulmuhaiminkhan.github.io/study-helper-agent/">Try the search in your browser</a></b></p>

## What it does

- Reads PDF, TXT and Markdown notes and splits them into overlapping passages.
- Finds passages by meaning, using embeddings, so a question doesn't have to use the same words as your notes.
- Answers from those passages only, and lists the file and page of each source it cites.
- Refuses when your notes don't cover the question.
- Remembers the last three exchanges, so you can ask follow-ups such as "why does that happen?".

Embeddings run on your own machine by default. Your question, the matching passages and the recent exchanges are sent to Gemini to write the answer.

## Quick start

You need [Node.js](https://nodejs.org/) 22.3 or newer, [Docker](https://docs.docker.com/get-docker/), and a [Gemini API key](https://aistudio.google.com/app/apikey).

```bash
git clone https://github.com/AbdulMuhaiminKhan/study-helper-agent.git
cd study-helper-agent/default
npm install
cp .env.example .env        # then add your Gemini key to .env
docker compose up -d        # starts Redis
npm run ingest              # indexes everything in lecture_notes/
npm start
```

The first `npm run ingest` downloads the embedding model (about 90 MB). After that, indexing and search work offline; only the answers need Gemini.

To use your own material, put files in `default/lecture_notes/` and run `npm run ingest` again. Only new or changed passages are embedded again. Restart `npm start` afterwards to load the new index.

## How it works

```
lecture_notes/  ->  extract text per page  ->  split into passages  ->  embed  ->  Redis

question  ->  embed  ->  rank all passages by cosine similarity
                             |
                             |-- best one below the cut-off  ->  refuse, no Gemini call
                             |
                             '-- top 5 passages  ->  Gemini  ->  answer with citations, or refuse
```

- **Passages** are up to 800 characters of whole sentences, with up to 150 characters of overlap. Page headers and footers are removed first.
- **Embeddings** come from [all-MiniLM-L6-v2](https://huggingface.co/Xenova/all-MiniLM-L6-v2), an English model. Set `EMBEDDING_PROVIDER=gemini` to use `gemini-embedding-2` instead, which is the better choice for notes in other languages.
- **Search** compares the question with every passage in memory. That is exact and quick for a few thousand passages, so it needs no vector index. Redis stores the passages, their vectors and the question history.
- **Refusals** happen in two places. Clearly unrelated questions are stopped by a similarity cut-off. For related topics that your notes don't answer, Gemini is told to refuse.
- **Citations** are checked: only passages the answer cites are listed, and a citation to a source that doesn't exist triggers a warning.

## Search quality

`npm run eval` checks how often search finds the passage that answers a question, using the two sample files in `lecture_notes/`. Settings were chosen on 14 other questions, so these 30 are held out:

| Held-out questions | Word overlap (version 1, top 3) | Semantic, top 3 | Semantic, top 5 (default) |
|---|---|---|---|
| All (30) | 0% | 73% | 80% |
| Worded like the notes (12) | 0% | 83% | 92% |
| Reworded (18) | 0% | 67% | 72% |

Version 1 scored so low because it counted a match whenever a short word such as "a" appeared inside a question word, so most passages scored close to 100%. The table uses a copy of its search in `eval/baseline.js`. Running the original version 1 code on the same questions found 1 of 30.

The similarity cut-off stopped 8 of 16 questions the notes don't cover, and none of the 30 they do. The other 8 are mostly machine learning topics missing from the notes, and rely on Gemini to refuse.

What this does not show:

- The question set is small and was written for this project, so treat the numbers as a guide.
- It measures search only. The quality of Gemini's answers and refusals has not been measured.
- `EMBEDDING_PROVIDER=gemini` has not been measured, and has no tuned cut-off. Run `EMBEDDING_PROVIDER=gemini npm run eval` with your key to compare.

## Settings

Set these in `default/.env`.

| Variable | Default | Meaning |
|---|---|---|
| `GEMINI_API_KEY` | | Required |
| `GEMINI_MODEL` | `gemini-3.8-flash` | Model that writes the answers |
| `EMBEDDING_PROVIDER` | `local` | `local` or `gemini`. Run `npm run ingest` after changing it |
| `EMBEDDING_MODEL` | depends on provider | Another model for the chosen provider |
| `TOP_K` | `5` | Passages given to Gemini per question |
| `MIN_SIMILARITY` | `0.2` for the default model, otherwise `0` | Below this, refuse without calling Gemini |
| `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD` | `localhost`, `6379`, none | Redis connection |
| `NOTES_DIR` | `lecture_notes` | Folder to read |
| `LOCAL_MODEL_PATH` | | Folder with an already downloaded model |

## Development

```bash
npm test                                              # no key, network or Redis needed
TEST_REDIS_URL=redis://localhost:6379 npm test        # also tests Redis storage, using and clearing database 15
npm run eval                                          # search quality
npm run dev                                           # restart on file changes
npm run site                                          # rebuild the data for the demo page in docs/
```

GitHub Actions runs the tests with Redis, and fails if search quality on the held-out questions drops below 70%.

```
default/
  index.js          chat in the terminal
  rag-ingest.js     indexing command
  src/              extract, chunk, embed, store, retrieve, answer
  test/             tests
  eval/             question set and search quality script
  lecture_notes/    your notes
  scripts/          builds the demo page's data
docs/               the demo page
site/notes/         sample notes for the demo page
```

## Troubleshooting

- **"Cannot reach Redis"**: run `docker compose up -d` in `default/`.
- **"No notes have been ingested yet"**: run `npm run ingest`.
- **"no text found"** for a PDF: it is probably a scan. Run it through OCR first.
- **It refuses a question your notes do cover**: ask it closer to the wording in your notes, or lower `MIN_SIMILARITY`.
- **See the question history**: `docker exec study-helper-redis redis-cli lrange agent_history 0 -1`

## Ideas for later

- Read images and diagrams in slides
- A web interface with written answers (the [demo page](https://abdulmuhaiminkhan.github.io/study-helper-agent/) covers the search only)
- Export the question history to Markdown

## License

MIT, see [LICENSE](LICENSE).

---

<p align="center">Built by <a href="https://github.com/AbdulMuhaiminKhan">Abdul Muhaimin Khan</a></p>
