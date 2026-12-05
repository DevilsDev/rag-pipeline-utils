/**
 * Homepage hero. The version comes from the root package.json
 * through docusaurus.config.js, so nothing here needs a release bump.
 */

import React from "react";
import Link from "@docusaurus/Link";
import useDocusaurusContext from "@docusaurus/useDocusaurusContext";
import InstallCommand from "@site/src/components/InstallCommand";
import GroundingDemo from "@site/src/components/GroundingDemo";
import styles from "./index.module.css";

const STAGES = [
  "query",
  "retrieve",
  "rerank",
  "generate",
  "answer + citations",
];

export default function HomepageHeader() {
  const { siteConfig } = useDocusaurusContext();
  const version = siteConfig.customFields?.version;

  return (
    <header className={styles.hero}>
      <div className="container">
        <div className={styles.layout}>
          <div className={styles.copy}>
            <div className={styles.chips}>
              {version && (
                <Link
                  className={styles.chip}
                  href={`https://github.com/DevilsDev/rag-pipeline-utils/releases/tag/v${version}`}
                >
                  v{version} released
                </Link>
              )}
              <span className={styles.chip}>MIT</span>
              <span className={styles.chip}>Node.js ≥ 22</span>
            </div>

            <h1 className={styles.title}>
              RAG for Node.js that tells you when your LLM is{" "}
              <span className={styles.accent}>making things up</span>
            </h1>
            <p className={styles.tagline}>
              Every sentence of an answer is checked against its sources,
              numbers, &ldquo;not&rdquo;s and conditions included, with no extra
              model calls. Use it on answers from LangChain, Mastra, the AI SDK
              or LlamaIndex, or let it build the pipeline too.
            </p>

            <InstallCommand />

            <div className={styles.actions}>
              <Link
                className="button button--primary button--lg"
                to="/docs/Introduction"
              >
                Get started
              </Link>
              <Link
                className={`button button--lg ${styles.ghost}`}
                to="#check-an-answer"
              >
                Check an answer
              </Link>
              <Link
                className={`button button--lg ${styles.ghost}`}
                href="https://github.com/DevilsDev/rag-pipeline-utils"
              >
                GitHub
              </Link>
            </div>
          </div>

          <div className={styles.demo}>
            <GroundingDemo />
          </div>
        </div>

        <ol className={styles.pipeline} aria-label="Pipeline stages">
          {STAGES.map((stage, i) => (
            <li
              key={stage}
              className={
                i === STAGES.length - 1 ? styles.stageFinal : styles.stage
              }
            >
              {stage}
            </li>
          ))}
        </ol>
      </div>
    </header>
  );
}
