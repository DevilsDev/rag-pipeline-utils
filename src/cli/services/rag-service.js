"use strict";

/**
 * Ingest and query operations shared by the `ingest`, `query` and `run` CLI
 * commands (and the dev server). Components come from the .ragrc.json
 * pipeline via buildComponents(); the retriever must persist between
 * processes for ingest and query to be separate commands (file-store does).
 */

const { buildComponents } = require("../../config/component-factory");
const {
  readDocuments,
  checkPageOptions,
  chunkMetadata,
} = require("../../loader/document-reader");
const { embedQuery } = require("../../utils/embed-query");
const { createRagPipeline } = require("../../core/create-pipeline");
const { performance } = require("perf_hooks");
const { instrumentComponents } = require("./instrument");
const { applySearchMode } = require("./search-mode");
const { applyRerank } = require("./rerank-option");

function requireStage(components, stage) {
  if (!components[stage]) {
    throw new Error(
      `No ${stage} configured. Add a { "stage": "${stage}", ... } entry to the pipeline in .ragrc.json.`,
    );
  }
  return components[stage];
}

/**
 * A retriever that embeds text itself (PineconeRetriever on an
 * integrated-embedding index) says so with `embedsText()`, resolving true:
 * it takes document text and query text, so no embedder is needed.
 */
async function retrieverEmbedsText(retriever) {
  return Boolean(
    retriever &&
      typeof retriever.embedsText === "function" &&
      (await retriever.embedsText()),
  );
}

/**
 * The configured embedder; null when there is none and the retriever embeds
 * text itself. Otherwise no embedder is the usual "No embedder configured".
 */
async function embedderOrNone(components) {
  if (components.embedder) return components.embedder;
  if (await retrieverEmbedsText(components.retriever)) return null;
  return requireStage(components, "embedder");
}

/** Embed document text with embed() (not embedQuery), normalizing the shape. */
function embedDocument(embedder, text) {
  return embedQuery({ embed: (t) => embedder.embed(t) }, text);
}

/**
 * Corpus-fitted embedders (the built-in `local` TF-IDF embedder) keep a
 * vocabulary that must be saved with the index and restored before every
 * query. A store that can't save it (pgvector, Qdrant, custom stores) would
 * embed queries with an empty vocabulary and return wrong results, so stop
 * with a clear message instead.
 */
function assertEmbedderFits(components) {
  const { embedder, retriever, names } = components;
  const fitted =
    typeof embedder.train === "function" ||
    typeof embedder.setState === "function";
  const persists =
    typeof retriever.getEmbedderInfo === "function" &&
    typeof retriever.setEmbedderInfo === "function";
  if (fitted && !persists) {
    throw new Error(
      `The "${names.embedder}" embedder is fitted to your documents and needs a retriever ` +
        `that saves its state, such as "file-store". With "${names.retriever}", use an ` +
        "embedder like openai, ollama or cohere.",
    );
  }
}

/**
 * Restore embedder state saved with the index (e.g. LocalEmbedder's
 * vocabulary), so queries embed into the same vector space as ingestion.
 */
function restoreEmbedder(embedder, retriever) {
  const info = retriever.getEmbedderInfo?.();
  if (info?.state && typeof embedder.setState === "function") {
    embedder.setState(info.state);
  }
}

/**
 * Embed entries with the (already trained/restored) embedder, store them and
 * record the embedder metadata and state with the index.
 *
 * @returns {Promise<Array<{id: string, vector: number[]}>>} The stored vectors
 */
async function embedAndStore({
  embedder,
  embedderName,
  store,
  entries,
  previous,
}) {
  const vectors = [];
  for (const entry of entries) {
    vectors.push({
      ...entry,
      vector: await embedDocument(embedder, entry.content),
    });
  }
  const dimensions = vectors[0]?.vector?.length ?? previous?.dimensions ?? 0;
  if (vectors.some((v) => v.vector.length !== dimensions)) {
    throw new Error("Embedder returned vectors of inconsistent dimensions");
  }

  await store.store(vectors);
  await store.setEmbedderInfo?.({
    name: embedderName,
    dimensions,
    ...(typeof embedder.getState === "function" && {
      state: embedder.getState(),
    }),
  });
  await store.save?.();
  return vectors;
}

/**
 * Load documents from a file or directory, embed their chunks and store them.
 * Re-ingesting a source replaces its previous chunks.
 *
 * @param {object} params
 * @param {object} params.config - Normalized config
 * @param {string} params.configDir - Directory of the config file
 * @param {string} params.inputPath - File or directory to ingest
 * @param {boolean} [params.rebuild=false] - Discard the existing index first
 * @param {number} [params.minPageChars=50] - PDF pages with fewer characters
 *   are left out as low-text (see readDocuments)
 * @param {Object<string, Array<number | {page: number, reason?: string, text?: string}>>} [params.keepPages=config.ingest.keepPages] -
 *   Pages to index although they are under the floor, by source
 * @returns {Promise<{files: number, chunks: number, totalChunks: number, sources: string[], withoutText: Array, pageReports: Array}>}
 */
async function ingest({
  config,
  configDir,
  inputPath,
  rebuild = false,
  warnNoText = true,
  minPageChars,
  keepPages = config?.ingest?.keepPages,
}) {
  // Before --rebuild clears the index: a config mistake must not empty it.
  checkPageOptions({ minPageChars, keepPages });
  const components = buildComponents(config, { configDir });
  const embedder = await embedderOrNone(components);
  const store = requireStage(components, "retriever");
  if (typeof store.store !== "function") {
    throw new Error(
      `Retriever "${components.names.retriever}" cannot store documents. Use "file-store".`,
    );
  }
  if (!embedder)
    return ingestText({
      store,
      configDir,
      inputPath,
      rebuild,
      warnNoText,
      minPageChars,
      keepPages,
    });

  assertEmbedderFits(components);
  const embedderName = components.names.embedder;
  // Stores may be remote (pgvector, Qdrant), so await every call.
  if (rebuild) await store.clear?.();
  const previous = await store.getEmbedderInfo?.();
  if (previous && previous.name !== embedderName && (await store.size()) > 0) {
    throw new Error(
      `The index was built with embedder "${previous.name}" but the config now uses ` +
        `"${embedderName}". Re-run with --rebuild to re-index everything.`,
    );
  }

  const documents = await readDocuments(inputPath, {
    baseDir: configDir,
    warnNoText,
    minPageChars,
    keepPages,
  });
  for (const { source } of documents) await store.removeBySource?.(source);

  let entries = documents.flatMap((doc) =>
    doc.chunks.map((content, i) => ({
      id: `${doc.source}#${i}`,
      content,
      metadata: chunkMetadata(doc, i),
    })),
  );

  // Corpus-fitted embedders (LocalEmbedder) must be retrained on everything
  // stored, and every stored chunk re-embedded into the new vector space.
  if (typeof embedder.train === "function") {
    entries = [...((await store.list?.()) || []), ...entries];
    embedder.train(entries.map((e) => e.content));
  } else {
    restoreEmbedder(embedder, store);
  }

  const vectors = await embedAndStore({
    embedder,
    embedderName,
    store,
    entries,
    previous,
  });

  return {
    files: documents.length,
    chunks: documents.reduce((n, d) => n + d.chunks.length, 0),
    totalChunks: (await store.size?.()) ?? vectors.length,
    sources: documents.map((d) => d.source),
    withoutText: withoutText(documents),
    pageReports: pageReports(documents),
  };
}

/**
 * Files with pages (PDF), each with every page's character count and status
 * ('indexed', 'blank', 'no-text', 'low-text' or 'truncated'), so that pages
 * = pages indexed + blank + flagged; `kept` marks a short page that keepPages indexed
 */
function pageReports(documents) {
  return documents
    .filter((d) => d.pageStats)
    .map((d) => ({
      source: d.source,
      chunks: d.chunks.length,
      pageStats: d.pageStats,
      ...(d.truncated && { truncated: true }),
      ...(d.keepPagesMissing && { keepPagesMissing: d.keepPagesMissing }),
      ...(d.keepPagesChanged && { keepPagesChanged: d.keepPagesChanged }),
      ...(d.keepPagesWithoutText && {
        keepPagesWithoutText: d.keepPagesWithoutText,
      }),
    }));
}

/** Files with pages that gave no text (scanned PDF pages), with those pages */
function withoutText(documents) {
  return documents
    .filter((d) => d.pagesWithoutText)
    .map((d) => ({
      source: d.source,
      pages: d.pagesWithoutText,
      total: d.pageStats.length,
    }));
}

/**
 * ingest() into a retriever that embeds text itself, with no embedder: the
 * chunks are stored as text, without vectors.
 */
async function ingestText({
  store,
  configDir,
  inputPath,
  rebuild,
  warnNoText,
  minPageChars,
  keepPages,
}) {
  if (rebuild) await store.clear?.();
  const documents = await readDocuments(inputPath, {
    baseDir: configDir,
    warnNoText,
    minPageChars,
    keepPages,
  });
  for (const { source } of documents) await store.removeBySource?.(source);
  const entries = documents.flatMap((doc) =>
    doc.chunks.map((content, i) => ({
      id: `${doc.source}#${i}`,
      content,
      metadata: chunkMetadata(doc, i),
    })),
  );
  if (entries.length > 0) await store.store(entries);
  return {
    files: documents.length,
    chunks: entries.length,
    totalChunks: (await store.size?.()) ?? entries.length,
    sources: documents.map((d) => d.source),
    withoutText: withoutText(documents),
    pageReports: pageReports(documents),
  };
}

/**
 * Refit a corpus-trained embedder (only the built-in `local` TF-IDF embedder)
 * and re-embed every stored chunk with the new model.
 *
 * Without `inputPath` the embedder is fitted on the indexed chunks. With it,
 * the embedder is fitted on the documents read from that path only (they are
 * not added to the index); indexed chunks that share no term with the new
 * vocabulary embed to all-zero vectors and are counted in `zeroVectors`.
 *
 * @param {object} params
 * @param {object} params.config
 * @param {string} params.configDir
 * @param {string} [params.inputPath] - Optional training corpus
 * @returns {Promise<{trainedOn: string, trainingDocuments: number, vocabularySize: number,
 *   previousVocabularySize: number|null, reembedded: number, zeroVectors: number}>}
 */
async function retrain({ config, configDir, inputPath }) {
  // Check the configured name before building components, so a hosted
  // embedder without credentials still gets this explanation.
  const entry = (config.pipeline || []).find((e) => e.stage === "embedder");
  if (!entry) {
    throw new Error(
      'No embedder configured. Add { "stage": "embedder", "name": "local" } to the pipeline in .ragrc.json.',
    );
  }
  if (entry.name !== "local") {
    throw new Error(
      `Training is only supported for the built-in "local" (TF-IDF) embedder; ` +
        `this pipeline uses "${entry.name}". Hosted embedders (openai, cohere, ollama) ` +
        "use fixed pre-trained models and cannot be fitted to your corpus.",
    );
  }

  const components = buildComponents(config, { configDir });
  const embedderName = components.names.embedder;
  const embedder = requireStage(components, "embedder");
  const store = requireStage(components, "retriever");
  if (typeof store.list !== "function" || typeof store.save !== "function") {
    throw new Error(
      `Retriever "${components.names.retriever}" does not persist an index. Use "file-store".`,
    );
  }

  const stored = await store.list();
  if (stored.length === 0) {
    throw new Error(
      "The index is empty. Run `rag-pipeline ingest <path>` first.",
    );
  }
  const previous = await store.getEmbedderInfo?.();
  if (previous && previous.name !== embedderName) {
    throw new Error(
      `The index was built with embedder "${previous.name}". ` +
        "Re-run `rag-pipeline ingest <path> --rebuild` with the local embedder first.",
    );
  }

  let corpus = stored.map((e) => e.content);
  let trainedOn = "index";
  if (inputPath) {
    const documents = await readDocuments(inputPath, { baseDir: configDir });
    corpus = documents.flatMap((d) => d.chunks);
    if (corpus.length === 0) {
      throw new Error(`No text found to train on in ${inputPath}`);
    }
    trainedOn = inputPath;
  }

  embedder.train(corpus);
  const vectors = await embedAndStore({
    embedder,
    embedderName,
    store,
    entries: stored,
    previous,
  });

  return {
    trainedOn,
    trainingDocuments: corpus.length,
    vocabularySize: embedder.getVocabularySize?.() ?? embedder.dimensions,
    previousVocabularySize: previous?.dimensions ?? null,
    reembedded: vectors.length,
    zeroVectors: vectors.filter((v) => v.vector.every((x) => x === 0)).length,
  };
}

/**
 * Build the configured components once and restore the embedder state saved
 * with the index, so they can be reused across several retrieve()/query()
 * calls (e.g. by `ai benchmark`).
 *
 * @returns {object} Components as returned by buildComponents()
 */
function loadComponents({ config, configDir }) {
  const components = buildComponents(config, { configDir });
  const retriever = requireStage(components, "retriever");
  // A retriever that may embed text itself is checked when it is used
  // (embedderOrNone): whether it does is only known asynchronously
  const embedder =
    components.embedder || typeof retriever.embedsText === "function"
      ? components.embedder
      : requireStage(components, "embedder");
  if (embedder) assertEmbedderFits(components);
  // A remote store's size() is a Promise; its callers check emptiness.
  if (retriever.size && retriever.size() === 0) {
    throw new Error(
      "The index is empty. Run `rag-pipeline ingest <path>` first.",
    );
  }
  if (embedder) restoreEmbedder(embedder, retriever);
  return components;
}

/**
 * Retrieval only (no llm): embed the question, retrieve and, if configured,
 * rerank.
 *
 * @param {object} params
 * @param {object} [params.components] - Prebuilt components (loadComponents)
 * @param {object} [params.config]
 * @param {string} [params.configDir]
 * @param {string} params.question
 * @param {number} [params.topK=3]
 * @returns {Promise<Array<{id: string, score: number, content: string, metadata: object}>>}
 */
async function retrieve({ components, config, configDir, question, topK = 3 }) {
  const c = components || loadComponents({ config, configDir });
  const embedder = await embedderOrNone(c);
  // A retriever that embeds text itself searches by `query`
  const queryVector = embedder
    ? await embedQuery(embedder, question)
    : undefined;
  let results = await c.retriever.retrieve({
    query: question,
    queryVector,
    topK,
  });
  if (c.reranker) {
    results = await c.reranker.rerank(question, results, { topK });
  }
  return results;
}

/**
 * Answer a question from the index. Without an llm stage this returns the
 * retrieved passages only (answer: null) instead of a placeholder answer.
 *
 * @param {object} params
 * @param {object} params.config
 * @param {string} params.configDir
 * @param {string} params.question
 * @param {number} [params.topK=3]
 * @param {object} [params.components] - Prebuilt components (loadComponents)
 * @param {number} [params.timeout] - Abort the run after this many ms
 * @param {function(string): void} [params.onToken] - Stream the answer: called
 *   with each token (only with an llm stage)
 * @param {{mode: string, weights?: {vector: number, bm25: number}}} [params.search]
 *   - Search mode from resolveSearchMode() (search-mode.js); vector by default
 * @param {{model?: string, candidates?: number}|null} [params.rerank] - From
 *   resolveRerank() (rerank-option.js): rerank with the local cross-encoder,
 *   from more candidates than topK
 * @returns {Promise<{answer: string|null, results: Array, citations?: object,
 *   timings: Array<{stage: string, ms: number}>, durationMs: number,
 *   firstTokenMs?: number|null, route?: object}>} `firstTokenMs` (streamed
 *   answers only) is when the first token arrived, from the start of the
 *   run; `route` is the model the "router" llm chose
 */
async function query({
  config,
  configDir,
  question,
  topK = 3,
  components,
  timeout,
  onToken,
  search,
  rerank,
}) {
  const loaded = components || loadComponents({ config, configDir });
  // No embedder only for a retriever that embeds text itself
  await embedderOrNone(loaded);
  const searched = applyRerank(
    await applySearchMode(loaded, search),
    rerank,
    topK,
  );
  const { components: c, timings, captured } = instrumentComponents(searched);
  const started = performance.now();

  const pipeline = createRagPipeline({
    embedder: c.embedder,
    retriever: c.retriever,
    llm: c.llm,
    reranker: c.reranker,
  });
  const stream = Boolean(onToken && c.llm);
  const result = await pipeline.run({
    query: question,
    options: {
      topK,
      citations: Boolean(c.llm),
      // "The documents don't say ..." is the right answer to an out-of-scope
      // question, not a hallucination, and "A few related points:" or
      // "Please check with HR." makes no claim (see checkAnswer's
      // allowAbstention and allowFraming)
      ...(c.llm && {
        citationOptions: { allowAbstention: true, allowFraming: true },
      }),
      ...(timeout && { timeout }),
      ...(stream && { stream: true }),
    },
  });
  if (result && result.success === false) {
    // Rethrow the stage's own error (provider, status, the API's detail)
    // when it is what failed the run, not a timeout or an abort
    const cause = captured.error;
    throw cause && cause.message === result.error
      ? cause
      : new Error(result.error);
  }

  if (stream) {
    let answer = "";
    let citations;
    let firstTokenMs = null;
    let route;
    for await (const chunk of result) {
      if (chunk.token) {
        answer += chunk.token;
        onToken(chunk.token);
      }
      if (chunk.done) {
        citations = chunk.citations;
        firstTokenMs = chunk.timing ? chunk.timing.firstTokenMs : null;
        route = chunk.route;
      }
    }
    return {
      answer,
      results: captured.results || [],
      citations,
      timings,
      durationMs: performance.now() - started,
      firstTokenMs,
      ...(route && { route }),
    };
  }

  return {
    answer: c.llm ? result.answer : null,
    results: result.results,
    ...(result.citations && { citations: result.citations }),
    ...(result.route && { route: result.route }),
    timings,
    durationMs: performance.now() - started,
  };
}

/**
 * A createRagPipeline() pipeline over the configured components and index,
 * for running many questions (rag-pipeline eval).
 *
 * @param {object} params
 * @param {object} params.config
 * @param {string} params.configDir
 * @returns {{ pipeline: object, hasLlm: boolean, captured: { error: * } }}
 *   `captured.error` is the last error a stage threw (see instrument.js)
 */
function createPipeline({ config, configDir }) {
  const loaded = loadComponents({ config, configDir });
  const { components: c, captured } = instrumentComponents(loaded);
  const pipeline = createRagPipeline({
    embedder: c.embedder,
    retriever: c.retriever,
    llm: c.llm,
    reranker: c.reranker,
  });
  return {
    pipeline,
    hasLlm: Boolean(loaded.llm),
    captured,
    retriever: loaded.retriever,
  };
}

module.exports = {
  ingest,
  retrain,
  query,
  createPipeline,
  retrieve,
  loadComponents,
  restoreEmbedder,
};
