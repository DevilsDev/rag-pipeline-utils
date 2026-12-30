/**
 * Version: 2.0.2
 * Path: /src/dag/dag-engine.js
 * Description: DAG executor for chained RAG pipelines with cycle detection, error handling, and optional concurrency
 * Author: Ali Kahwaji
 */

const DAGNode = require('./dag-node.js');
const {
  buildAdjacency,
  getSinkIds,
  topologicalSort,
  validateDAG,
  validateTopology,
} = require('./core/topology-validation.js');
const ExecutionScheduler = require('./core/execution-scheduler.js');
const ErrorContext = require('./core/error-context.js');
const { logger } = require('../utils/logger');

class DAG {
  constructor() {
    this.nodes = new Map();
    this.scheduler = new ExecutionScheduler({
      getSinkIds: (fwd) => getSinkIds(fwd),
    });
    this.errorContext = new ErrorContext();
  }

  /**
   * Adds a node. A source node receives the seed; a node with one input
   * receives that node's result, and with several, an array of them.
   * @param {string} id - Unique node id
   * @param {function(*): *} fn - The node's work; may be async
   * @param {Object} [options]
   * @returns {DAGNode} The node; set `optional` or `retry` on it to change how failures are handled
   */
  addNode(id, _fn, options = {}) {
    if (this.nodes.has(id)) {
      throw new Error(`Node with ID "${id}" already exists`);
    }
    const node = new DAGNode(id, _fn, options);
    this.nodes.set(id, node);
    return node;
  }

  /**
   * Adds an edge: `toId` runs after `fromId` and receives its result.
   * @param {string} fromId
   * @param {string} toId
   */
  connect(fromId, toId) {
    const from = this.nodes.get(fromId);
    const to = this.nodes.get(toId);
    if (!from || !to) throw new Error(`Invalid edge: ${fromId} → ${toId}`);
    from.outputs.push(to);
    to.inputs.push(from);
  }

  /**
   * Parse and normalize execute parameters
   * @param {any} seedOrOptions - Seed data or options object
   * @param {Object} _options - Additional options (if first param is seed)
   * @returns {Object} - Normalized {seed, options} object
   */
  _parseExecuteParams(seedOrOptions, _options = {}) {
    // Handle parameter overloading
    let seed, options;
    if (
      seedOrOptions &&
      typeof seedOrOptions === 'object' &&
      !Array.isArray(seedOrOptions) &&
      ('concurrency' in seedOrOptions ||
        'timeout' in seedOrOptions ||
        'continueOnError' in seedOrOptions ||
        'enableCheckpoints' in seedOrOptions ||
        'checkpointId' in seedOrOptions ||
        'requiredNodes' in seedOrOptions ||
        'returnFormat' in seedOrOptions ||
        'retryFailedNodes' in seedOrOptions ||
        'maxRetries' in seedOrOptions ||
        'gracefulDegradation' in seedOrOptions)
    ) {
      // First parameter is options
      options = seedOrOptions;
      seed = options.seed;
    } else {
      // First parameter is seed
      seed = seedOrOptions;
      options = _options;
    }

    // Extract options with defaults
    const normalizedOptions = {
      concurrency: parseInt(process.env.RAG_MAX_CONCURRENCY, 10) || null,
      timeout: null,
      continueOnError: false,
      gracefulDegradation: false,
      enableCheckpoints: false,
      checkpointId: null,
      requiredNodes: [],
      returnFormat: 'auto',
      retryFailedNodes: false,
      maxRetries: 3,
      ...options,
    };

    return { seed, options: normalizedOptions };
  }

  /**
   * Execute all nodes in topological order with concurrency control
   * @param {Array} order - Topologically sorted nodes
   * @param {Object} context - Execution context
   * @returns {Promise<void>}
   */
  async _runAllNodes(order, context) {
    return this.scheduler.scheduleExecution(order, context);
  }

  /**
   * Check if a node can be executed based on dependency satisfaction
   * @param {DAGNode} node - Node to check
   * @param {Object} context - Execution context
   * @returns {boolean}
   */
  _canExecuteNode(node, context) {
    return this.scheduler.canExecuteNode(node, context);
  }

  /**
   * Initialize execution state and validate DAG
   * @returns {Object} - Execution state object
   */
  _initializeExecutionState() {
    this.validate();

    // Initialize execution state
    const results = new Map();
    const errors = new Map();
    const order = this.topoSort();
    const { fwd, rev } = this._buildAdjacency();
    const requiredIds = this._getRequiredIds(fwd, rev);

    return { results, errors, order, fwd, rev, requiredIds };
  }

  /**
   * Handle execution errors with appropriate wrapping
   * @param {Error} error - Error to handle
   * @throws {Error} - Appropriately wrapped error
   */
  _handleExecutionError(error) {
    throw this.errorContext.wrapExecutionError(error);
  }

  /**
   * Execute function with optional timeout
   * @param {Function} runFn - Function to execute
   * @param {number} timeout - Timeout in milliseconds
   * @returns {Promise<void>}
   */
  async _executeWithTimeout(runFn, timeout) {
    return this.scheduler.executeWithTimeout(runFn, timeout);
  }

  /**
   * Turn the finished nodes' results into what execute() returns
   * @param {Map} results - Node execution results
   * @param {Map} errors - Node execution errors
   * @param {Map} fwd - Forward adjacency map
   * @param {Object} options - Processing options
   * @returns {any} - Processed results
   */
  _processResults(results, errors, fwd, options) {
    const { gracefulDegradation, retryFailedNodes } = options;

    // Check for multiple errors first
    const aggregatedError = this.errorContext.aggregateErrors(errors);
    if (aggregatedError && errors.size >= 2) {
      throw aggregatedError;
    }

    // Determine sink nodes and successful sinks
    const sinkIds = this._getSinkIds(fwd);

    if (sinkIds.length === 0) {
      // Check for single error first before generic "no sink nodes"
      if (errors.size === 1) {
        throw [...errors.values()][0];
      }
      throw new Error('DAG has no sink nodes - no final output available');
    }

    const successfulSinks = sinkIds.filter((id) => results.has(id));

    if (successfulSinks.length === 0) {
      // Check for single error first before generic "no sink nodes"
      if (errors.size === 1) {
        throw [...errors.values()][0];
      }
      throw new Error('DAG has no sink nodes - no final output available');
    }

    // For graceful degradation or retry scenarios, always return object with Map-like methods
    if (gracefulDegradation || retryFailedNodes || successfulSinks.length > 1) {
      // Multiple successful sinks OR graceful degradation - return POJO with sink keys enumerable and non-enumerable helpers
      const sinkEntries = successfulSinks.map((id) => [id, results.get(id)]);
      const obj = Object.fromEntries(sinkEntries);

      // Attach non-enumerable helpers backed by ALL results
      Object.defineProperty(obj, '__allResults', {
        value: new Map(results),
        enumerable: false,
      });
      Object.defineProperty(obj, 'get', {
        value: (k) => obj.__allResults.get(k),
        enumerable: false,
      });
      Object.defineProperty(obj, 'has', {
        value: (k) => obj.__allResults.has(k),
        enumerable: false,
      });

      return obj;
    } else if (successfulSinks.length === 1) {
      // Single successful sink without graceful degradation - return its value directly
      return results.get(successfulSinks[0]);
    }
  }

  /**
   * Executes the DAG with optional seed data and configuration. With
   * `enableCheckpoints: true` and a `checkpointId`, the results so far are
   * saved in memory when the run ends, also when it fails: continue it with
   * `dag.resume(dag.loadCheckpoint(checkpointId))`.
   * @param {any} seedOrOptions - Seed data or options object
   * @param {Object} _options - Additional options (if first param is seed)
   * @returns {Promise<any>} - The final node's result; when several final
   *   nodes succeed, an object of their results by node id
   */
  async execute(seedOrOptions, _options = {}) {
    const { seed, options } = this._parseExecuteParams(seedOrOptions, _options);
    return (await this._run(seed, options)).output;
  }

  /**
   * Run the nodes that aren't in `finished`; execute() and resume() share it,
   * so both treat a failure the same way.
   * @param {any} seed - Input of the source nodes
   * @param {Object} options - Options from _parseExecuteParams
   * @param {Map} [finished] - Results of the nodes not to run, by node id
   * @returns {Promise<{output: any, results: Map}>}
   */
  async _run(seed, options, finished = new Map()) {
    const {
      concurrency,
      timeout,
      continueOnError,
      gracefulDegradation,
      enableCheckpoints,
      checkpointId,
      requiredNodes,
      retryFailedNodes,
      maxRetries,
    } = options;

    let executionState = null;
    try {
      executionState = this._initializeExecutionState();

      const { results, errors, order, fwd, requiredIds } = executionState;
      for (const [id, result] of finished) results.set(id, result);

      // Execute nodes with optional timeout
      await this._executeWithTimeout(
        () =>
          this._runAllNodes(
            order.filter((node) => !finished.has(node.id)),
            {
              concurrency,
              results,
              errors,
              fwd,
              continueOnError,
              requiredIds,
              seed,
              gracefulDegradation,
              requiredNodes,
              retryFailedNodes,
              maxRetries,
              finished: finished.keys(),
            },
          ),
        timeout,
      );

      const output = this._processResults(results, errors, fwd, {
        gracefulDegradation,
        retryFailedNodes,
      });
      return { output, results };
    } catch (error) {
      this._handleExecutionError(error);
    } finally {
      // Also when the run failed: that is the run to resume
      if (executionState && enableCheckpoints && checkpointId) {
        const { results, errors } = executionState;
        this.saveCheckpoint(checkpointId, { results, errors, seed, options });
      }
    }
  }

  /**
   * Helper for running with optional global timeout
   * @param {Function} runFn - Function to run
   * @param {number} timeout - Timeout in milliseconds
   * @returns {Promise} - Promise that resolves/rejects with timeout handling
   */
  async _runWithOptionalGlobalTimeout(runFn, timeout) {
    const run = Promise.resolve().then(runFn);
    if (!timeout || timeout <= 0) return run;
    return Promise.race([
      run,
      new Promise((_, reject) => {
        const t = setTimeout(
          () => reject(new Error('Execution timeout')),
          timeout,
        );
        run.finally(() => clearTimeout(t));
      }),
    ]);
  }

  /**
   * Build adjacency lists for the DAG
   * @returns {Object} - Object with fwd and rev adjacency maps
   */
  _buildAdjacency() {
    return buildAdjacency(this.nodes);
  }

  /**
   * Get sink node IDs (nodes with no outgoing edges)
   * @param {Map} fwd - Forward adjacency map
   * @returns {Array} - Array of sink node IDs
   */
  _getSinkIds(fwd) {
    return getSinkIds(fwd);
  }

  /**
   * Get required node IDs (all sinks + all their ancestors)
   * @param {Map} fwd - Forward adjacency map
   * @param {Map} rev - Reverse adjacency map
   * @returns {Set} - Set of required node IDs
   */
  _getRequiredIds(fwd, rev) {
    const sinkIds = this._getSinkIds(fwd);
    const required = new Set();
    const visited = new Set();

    const addAncestors = (nodeId) => {
      if (visited.has(nodeId)) return;
      visited.add(nodeId);
      required.add(nodeId);

      const parents = rev.get(nodeId) || new Set();
      for (const parentId of parents) {
        addAncestors(parentId);
      }
    };

    for (const sinkId of sinkIds) {
      addAncestors(sinkId);
    }

    return required;
  }

  /**
   * Build adjacency list for the DAG (legacy method for compatibility)
   * @returns {Map} - Adjacency list mapping node IDs to arrays of dependent node IDs
   */
  buildAdjacencyList() {
    const { fwd } = this._buildAdjacency();
    const adjacency = new Map();

    for (const [nodeId, children] of fwd) {
      adjacency.set(nodeId, Array.from(children));
    }

    return adjacency;
  }

  /**
   * Validates the DAG structure
   * @returns {boolean} - True if valid
   * @throws {Error} - If validation fails
   */
  validate() {
    return validateDAG(this.nodes);
  }

  /**
   * Execute a single node with input data
   * @param {DAGNode} node - Node to execute
   * @param {Object} context - Execution context
   * @returns {Promise<any>} Node execution result
   */
  async executeNode(node, context) {
    return this.scheduler.executeNode(node, context);
  }

  /**
   * Validate topology with advanced options
   * @param {Object} _options - Validation options
   * @returns {Array} - Array of warnings (empty if no issues)
   */
  validateTopology(_options = {}) {
    return validateTopology(this.nodes, _options);
  }

  /**
   * Performs topological sort with cycle detection
   * @returns {DAGNode[]} Topologically sorted nodes
   * @throws {Error} If cycles are detected
   */
  topoSort() {
    return topologicalSort(this.nodes);
  }

  /**
   * Resume execution from a checkpoint: nodes with a saved result are not run
   * again, and the others run with the saved results as their inputs. A
   * failure is treated as in `execute()`: when a node that isn't optional
   * fails, the nodes after it don't run and this rejects. A checkpoint from
   * `loadCheckpoint()` is updated when the resume ends, also when it fails,
   * so it can be resumed again.
   * @param {Object} checkpointData - What `loadCheckpoint()` returns, or an
   *   object with `results` (a Map or a plain object, by node id), and
   *   optionally `completed` (the ids of the nodes to skip; by default those
   *   with a result), `seed` (the input of source nodes) and `options`
   *   (options for `execute()`)
   * @param {Object} [options] - Options for `execute()`, such as `timeout`,
   *   that replace the ones the checkpoint was saved with
   * @returns {Promise<Map>} - The result of every finished node by its id,
   *   the saved ones included
   * @throws {Error} When `checkpointData` is null: no checkpoint was saved
   *   under that id
   */
  async resume(checkpointData = {}, options = {}) {
    if (checkpointData === null || typeof checkpointData !== 'object') {
      throw new Error(
        'No checkpoint to resume: loadCheckpoint() returns null when nothing was saved under that id. ' +
          'Run execute() with enableCheckpoints: true and a checkpointId first; listCheckpoints() shows what is saved.',
      );
    }
    const { results: saved = {}, completed } = checkpointData;
    const results = new Map(
      saved instanceof Map ? saved : Object.entries(saved),
    );
    // A node that runs again starts without its old result
    const finished = completed
      ? new Map([...completed].map((id) => [id, results.get(id)]))
      : results;
    const seed = 'seed' in checkpointData ? checkpointData.seed : null;
    const { options: runOptions } = this._parseExecuteParams(undefined, {
      ...checkpointData.options,
      ...options,
    });
    return new Map((await this._run(seed, runOptions, finished)).results);
  }

  /**
   * Save execution checkpoint
   * @param {string} checkpointId - Unique checkpoint identifier
   * @param {Object} state - Execution state to save: the `results` and
   *   `errors` Maps, the `seed` and the `options` of the run
   */
  saveCheckpoint(checkpointId, state) {
    if (!this.checkpoints) {
      this.checkpoints = new Map();
    }
    this.checkpoints.set(checkpointId, {
      timestamp: Date.now(),
      results: new Map(state.results),
      errors: new Map(state.errors),
      seed: state.seed,
      // Resuming this checkpoint saves its progress under the same id
      options: { ...state.options, enableCheckpoints: true, checkpointId },
    });
  }

  /**
   * Load execution checkpoint
   * @param {string} checkpointId - Unique checkpoint identifier
   * @returns {Object|null} - Saved execution state or null if not found
   */
  loadCheckpoint(checkpointId) {
    if (!this.checkpoints) {
      return null;
    }
    return this.checkpoints.get(checkpointId) || null;
  }

  /**
   * List all available checkpoints
   * @returns {Array} - Array of checkpoint IDs with metadata
   */
  listCheckpoints() {
    if (!this.checkpoints) {
      return [];
    }
    return Array.from(this.checkpoints.entries()).map(([id, data]) => ({
      id,
      timestamp: data.timestamp,
      resultCount: data.results.size,
      errorCount: data.errors.size,
    }));
  }

  /**
   * Clear execution checkpoint
   * @param {string} checkpointId - Unique checkpoint identifier
   */
  clearCheckpoint(checkpointId) {
    if (this.checkpoints) {
      this.checkpoints.delete(checkpointId);
    }
  }

  /**
   * Get all downstream nodes that depend on the given node
   * @param {DAGNode} node - Node to find downstream dependencies for
   * @returns {DAGNode[]} Array of downstream nodes
   */
  getDownstreamNodes(node) {
    const downstream = new Set();
    const visited = new Set();

    const traverse = (currentNode) => {
      if (visited.has(currentNode.id)) return;
      visited.add(currentNode.id);

      for (const output of currentNode.outputs) {
        downstream.add(output);
        traverse(output);
      }
    };

    traverse(node);
    return Array.from(downstream);
  }
}

// Export classes
module.exports = { DAG, DAGNode };
