'use strict';

/**
 * @devilsdev/rag-connectors: embedders, LLMs and vector stores for
 * @devilsdev/rag-core's createRagPipeline, and the local cross-encoder
 * reranker (CrossEncoderReranker).
 */

const { OpenAIConnector } = require('../connectors/openai-connector');
const { AnthropicConnector } = require('../connectors/anthropic-connector');
const { CohereConnector } = require('../connectors/cohere-connector');
const { OllamaConnector } = require('../connectors/ollama-connector');
const { LocalEmbedder } = require('../connectors/local-embedder');
const {
  TransformersEmbedder,
} = require('../connectors/transformers-embedder');
const {
  CrossEncoderReranker,
} = require('../reranker/cross-encoder-reranker');
const { QdrantRetriever } = require('../retrieval/qdrant-retriever');
const { PineconeRetriever } = require('../retrieval/pinecone-retriever');
const { PgVectorRetriever } = require('../retrieval/pgvector-retriever');
const { WeaviateRetriever } = require('../retrieval/weaviate-retriever');
const { createAiSdkAdapter } = require('../adapters/ai-sdk');

module.exports = {
  OpenAIConnector,
  AnthropicConnector,
  CohereConnector,
  OllamaConnector,
  LocalEmbedder,
  TransformersEmbedder,
  CrossEncoderReranker,
  QdrantRetriever,
  PineconeRetriever,
  PgVectorRetriever,
  WeaviateRetriever,
  createAiSdkAdapter,
};
