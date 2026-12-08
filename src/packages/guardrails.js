'use strict';

/**
 * @devilsdev/rag-guardrails: prompt-injection detection and the pre-
 * retrieval, retrieval and post-generation guards, and validateInput.
 */

const { PreRetrievalGuard } = require('../guardrails/pre-retrieval-guard');
const { detectInjection } = require('../guardrails/injection-detector');
const {
  patternInjectionDetector,
  patternPIIDetector,
  detectedText,
} = require('../guardrails/detectors');
const {
  evaluateDetectors,
  detectorVerdict,
  renderDetectorReport,
} = require('../guardrails/evaluate-detectors');
const { RetrievalGuard } = require('../guardrails/retrieval-guard');
const { PostGenerationGuard } = require('../guardrails/post-generation-guard');
const { GuardrailsPipeline } = require('../guardrails/guardrails-pipeline');
const { validateInput } = require('../security/validator');

module.exports = {
  PreRetrievalGuard,
  detectInjection,
  patternInjectionDetector,
  patternPIIDetector,
  detectedText,
  evaluateDetectors,
  detectorVerdict,
  renderDetectorReport,
  RetrievalGuard,
  PostGenerationGuard,
  GuardrailsPipeline,
  validateInput,
};
