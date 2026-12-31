import React from "react";
import Layout from "@theme/Layout";
import Link from "@docusaurus/Link";
import CodeBlock from "@theme/CodeBlock";
import useBaseUrl from "@docusaurus/useBaseUrl";
import useBrokenLinks from "@docusaurus/useBrokenLinks";
import useDocusaurusContext from "@docusaurus/useDocusaurusContext";
import HomepageHeader from "@site/src/components/HomepageHeader";
import styles from "./index.module.css";

// Same example as the README "Catch the made-up bits". It runs in the test
// suite (__tests__/docs/site-homepage.test.js); keep the two in sync.
const CHECK_ANSWER = `import { checkAnswer } from "@devilsdev/rag-pipeline-utils";

const check = await checkAnswer({
  answer:
    "Full-time employees receive thirty days of paid vacation per year. " +
    "Remote work is allowed two days per week.",
  sources: [
    {
      pageContent:
        "Full-time employees receive twenty days of paid vacation per year.",
    },
    {
      pageContent:
        "Remote work is allowed two days per week with manager approval.",
    },
  ],
});

console.log(check.grounded); // false
console.log(check.unsupported); // both sentences`;

const STACKBLITZ =
  "https://stackblitz.com/github/DevilsDev/rag-pipeline-utils/tree/main/examples/use-cases?file=check-your-answer.js";

const NEW_IN_4 = [
  "Tables from CSV, Word, PDF and HTML files keep their columns (4.7.2), so an amount from the wrong column is unsupported.",
  "A kept PDF page can be tied to its text (4.7.2), so an approval doesn't move to another page.",
  "Each amount is tied to its policy and coverage (4.7.1), so the right amount for the wrong policy is unsupported.",
  'A wrong "not covered" is flagged and more correct ones pass with allowAbstention. Error rates are published with each release.',
  "A scanned PDF page hidden by its header is reported, so you know to run OCR on it.",
  "4.6 marks the PDF pages you kept, tells blank pages from scans, and makes resume() skip finished nodes and reject when one fails.",
  "4.5 added keepPages for short pages that are complete, and flags a claim whose number belongs to something else in the sources.",
  "4.4 left near-empty PDF pages out of the index and added a line per PDF page to ingest --dry-run.",
];

// Same example as the README "Quick start". It runs in the test suite
// (__tests__/docs/site-homepage.test.js); keep the two in sync.
const QUICK_START = `import {
  createRagPipeline,
  LocalEmbedder,
  MemoryRetriever,
} from "@devilsdev/rag-pipeline-utils";

const docs = [
  {
    id: "vacation",
    content: "Full-time employees receive twenty days of paid vacation per year.",
  },
  {
    id: "remote",
    content: "Remote work is allowed two days per week with manager approval.",
  },
];

// Fit the offline embedder to your corpus and index the documents.
const embedder = new LocalEmbedder();
embedder.train(docs.map((doc) => doc.content));

const retriever = new MemoryRetriever();
await retriever.store(
  docs.map((doc) => ({ ...doc, vector: embedder.embed(doc.content) })),
);

const pipeline = createRagPipeline({ embedder, retriever });
const result = await pipeline.run({
  query: "How many vacation days do I get?",
});

console.log(result.results?.[0]?.id); // "vacation"`;

const PILLARS = [
  {
    title: "Citations you can check",
    text: "Each sentence of an answer is mapped to the passages that support it, with a groundedness score and a check that numbers match the sources.",
    code: `const { answer, citations } = await pipeline.run({
  query,
  options: { citations: true },
});`,
    link: "/docs/Concepts-Evaluation",
  },
  {
    title: "Evaluation built in",
    text: "Faithfulness, relevance, context precision, context recall and groundedness, per answer or over a test set.",
    code: `const { evaluation } = await pipeline.run({
  query,
  options: { evaluate: true, referenceAnswer },
});`,
    link: "/docs/Evaluation",
  },
  {
    title: "Guardrails at three stages",
    text: "Prompt-injection detection before retrieval, ACL and relevance filtering before generation, PII redaction after.",
    code: `const safe = new GuardrailsPipeline(pipeline, {
  retrieval: { enforceACL: true },
});`,
    link: "/docs/Concepts-Guardrails",
  },
  {
    title: "Production behaviour",
    text: "AbortSignal cancellation and real timeouts, retries only on transient errors, typed ESM and CommonJS exports.",
    code: `const controller = new AbortController();
await pipeline.run({
  query,
  options: { signal: controller.signal, timeout: 5000 },
});`,
    link: "/docs/API-Reference",
  },
];

const TOOLBOX = [
  ["Chunking", "Sentence, fixed-size, recursive, semantic and structure-aware"],
  ["Hybrid retrieval", "BM25 plus vectors, merged with reciprocal rank fusion"],
  ["Reranking", "Scoring, embedding (cached) and cascade rerankers"],
  ["Agentic RAG", "Query planning, iterative retrieval, self-critique"],
  ["GraphRAG", "Knowledge-graph construction and traversal"],
  ["Streaming", "Tokens, then a final chunk with citations and scores"],
  ["Cost control", "Token budgets and per-model cost tracking"],
  ["MCP", "Expose a pipeline as Model Context Protocol tools"],
];

const PROVIDERS = ["OpenAI", "Anthropic", "Cohere", "Ollama", "Offline TF-IDF"];

function CheckAnswer() {
  // The hero links here; register the id so the anchor check sees it.
  useBrokenLinks().collectAnchor("check-an-answer");
  return (
    <section id="check-an-answer" className={styles.section}>
      <div className="container">
        <div className={`${styles.split} ${styles.splitTop}`}>
          <div className={styles.sticky}>
            <p className={styles.eyebrow}>Check any answer</p>
            <h2>Catch the made-up bits</h2>
            <p>
              Bring an answer from anywhere, with the sources it was given.{" "}
              <code>checkAnswer</code> flags the sentence with the wrong number
              and the one that dropped &ldquo;with manager approval&rdquo;. It
              runs locally, with no API key and nothing sent anywhere.
            </p>
            <p>
              Worried about paraphrases? Add <code>judge</code> and your LLM is
              asked about the sentences that failed on wording alone, and
              nothing else.
            </p>
            <p>
              Only need the check? <code>npm install @devilsdev/rag-eval</code>{" "}
              is about 4 MB and works next to LangChain, Mastra, the AI SDK or
              LlamaIndex.
            </p>
            <div className={styles.inlineActions}>
              <Link className="button button--primary" href={STACKBLITZ}>
                Try it on StackBlitz
              </Link>
              <Link
                className="button button--secondary"
                to="/docs/Testing-RAG-TypeScript"
              >
                Test RAG in CI
              </Link>
            </div>
          </div>
          <div className={styles.codeCol}>
            <CodeBlock language="js" title="check-your-answer.mjs">
              {CHECK_ANSWER}
            </CodeBlock>
          </div>
        </div>
      </div>
    </section>
  );
}

function NewIn4() {
  return (
    <section className={`${styles.section} ${styles.release}`}>
      <div className="container">
        <div className={styles.compare}>
          <div>
            <p className={styles.eyebrow}>New in 4.7</p>
            <h2>Swapped amounts caught, hidden scans reported</h2>
            <p>
              No API is removed. Upgrading from 3.x? 4.0 removed only what 3.x
              deprecated.
            </p>
            <ul>
              {NEW_IN_4.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
          <Link
            className="button button--secondary button--lg"
            to="/blog/v4-7-2-release"
          >
            Read the 4.7.2 post
          </Link>
        </div>
      </div>
    </section>
  );
}

function Pillars() {
  return (
    <section className={`${styles.section} ${styles.alt}`}>
      <div className="container">
        <div className={styles.sectionHead}>
          <p className={styles.eyebrow}>Why rag-pipeline-utils</p>
          <h2>Answers your users can verify</h2>
          <p>
            One <code>createRagPipeline()</code> call wires an embedder, a
            retriever and an LLM. Everything below is an opt-in layer on top.
          </p>
        </div>
        <div className={styles.pillars}>
          {PILLARS.map((p) => (
            <article key={p.title} className={styles.pillar}>
              <h3>{p.title}</h3>
              <p>{p.text}</p>
              <CodeBlock language="js" className={styles.pillarCode}>
                {p.code}
              </CodeBlock>
              <Link to={p.link} className={styles.more}>
                Learn more →
              </Link>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

function CliDemo() {
  const gif = useBaseUrl("/img/cli-demo.gif");
  return (
    <section className={`${styles.section} ${styles.alt}`}>
      <div className="container">
        <div className={styles.split}>
          <div>
            <p className={styles.eyebrow}>Command line</p>
            <h2>Index a folder and ask it questions</h2>
            <p>
              <code>rag-pipeline</code> builds a persistent local index from
              Markdown, HTML, CSV and text files. The default template runs
              offline with no API keys; switch templates to answer with OpenAI,
              Anthropic or Ollama.
            </p>
            <CodeBlock language="bash">
              {`npx rag-pipeline init
npx rag-pipeline ingest ./docs
npx rag-pipeline query "What is the remote work policy?"
npx rag-pipeline serve --port 3000`}
            </CodeBlock>
            <Link to="/docs/CLI" className={styles.more}>
              CLI reference →
            </Link>
          </div>
          <div className={styles.terminal}>
            <img
              src={gif}
              alt="Terminal recording: rag-pipeline init, ingest ./docs, then a query that returns the vacation policy as the top passage"
              width="1200"
              height="680"
              loading="lazy"
            />
          </div>
        </div>
      </div>
    </section>
  );
}

function QuickStart() {
  // The hero links here; register the id so the anchor check sees it.
  useBrokenLinks().collectAnchor("quick-start");
  return (
    <section id="quick-start" className={styles.section}>
      <div className="container">
        <div className={`${styles.split} ${styles.splitTop}`}>
          <div className={styles.sticky}>
            <p className={styles.eyebrow}>Quick start</p>
            <h2>Running in under a minute</h2>
            <p>
              This example needs no API keys: it uses the built-in TF-IDF
              embedder and an in-memory store. Add an LLM connector to generate
              cited answers, or swap in your own components. Each one is a plain
              object with the method its stage needs.
            </p>
            <ul className={styles.providers} aria-label="Built-in providers">
              {PROVIDERS.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
            <div className={styles.inlineActions}>
              <Link className="button button--primary" to="/docs/Introduction">
                Read the guide
              </Link>
              <Link className="button button--secondary" to="/docs/Examples">
                See examples
              </Link>
            </div>
          </div>
          <div className={styles.codeCol}>
            <CodeBlock language="js" title="quick-start.mjs">
              {QUICK_START}
            </CodeBlock>
          </div>
        </div>
      </div>
    </section>
  );
}

function Toolbox() {
  return (
    <section className={styles.section}>
      <div className="container">
        <div className={styles.sectionHead}>
          <p className={styles.eyebrow}>Also in the box</p>
          <h2>The rest of a RAG stack</h2>
        </div>
        <ul className={styles.toolbox}>
          {TOOLBOX.map(([name, text]) => (
            <li key={name}>
              <strong>{name}</strong>
              <span>{text}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Compare() {
  return (
    <section className={`${styles.section} ${styles.alt}`}>
      <div className="container">
        <div className={styles.compare}>
          <div>
            <p className={styles.eyebrow}>How it compares</p>
            <h2>Narrow on purpose</h2>
            <p>
              LangChain.js and Mastra are broad frameworks for agents and
              workflows, and the AI SDK is a model layer. This library focuses
              on RAG and ships deterministic evaluation, citations and
              guardrails as part of the pipeline, on its own or next to any of
              them, with a small surface to review.
            </p>
          </div>
          <Link
            className="button button--secondary button--lg"
            to="/docs/Comparison"
          >
            Read the comparison
          </Link>
        </div>
      </div>
    </section>
  );
}

function CallToAction() {
  return (
    <section className={styles.cta}>
      <div className="container">
        <h2>Build RAG you can check</h2>
        <p>
          Start offline, then add a model, citations, evaluation and guardrails
          as you need them.
        </p>
        <div className={styles.inlineActions}>
          <Link
            className="button button--primary button--lg"
            to="/docs/Introduction"
          >
            Get started
          </Link>
          <Link
            className={`button button--lg ${styles.ctaGhost}`}
            href="https://github.com/DevilsDev/rag-pipeline-utils"
          >
            Star on GitHub
          </Link>
        </div>
      </div>
    </section>
  );
}

export default function Home() {
  const { siteConfig } = useDocusaurusContext();
  return (
    <Layout
      title="RAG for Node.js that catches made-up answers"
      description={siteConfig.tagline}
    >
      <HomepageHeader />
      <main>
        <CheckAnswer />
        <Pillars />
        <QuickStart />
        <CliDemo />
        <Toolbox />
        <Compare />
        <NewIn4 />
        <CallToAction />
      </main>
    </Layout>
  );
}
