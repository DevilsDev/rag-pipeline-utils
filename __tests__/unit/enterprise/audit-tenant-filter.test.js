/**
 * Tenant filtering in AuditLogger.queryLogs() and generateComplianceReport():
 * a tenantId that is present but null, undefined or not a string is an error
 * (it used to match every tenant), and the underscore form is only read when
 * `tenantId` itself is absent.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");

const auditLoggingPath = path.resolve(
  __dirname,
  "../../../src/enterprise/audit-logging.js",
);

// Deprecated in 3.8.2; since 4.0 a report without a tenant throws instead.
const WARNING_CODE = "RAG_DEP_AUDIT_REPORT_NO_TENANT";

let dir;
let logger;

beforeAll(() => jest.useRealTimers());

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "audit-tenant-"));
  const { AuditLogger } = require(auditLoggingPath);
  logger = new AuditLogger({
    logDir: dir,
    realtimeEnabled: false,
    encryptionKey: "k".repeat(32),
    signingKey: "tenant filter test key",
  });
  await new Promise((r) => logger.once("audit_system_initialized", r));
  for (const [tenant, user] of [
    ["tenant-a", "alice"],
    ["tenant-a", "amy"],
    ["tenant-b", "bob"],
  ]) {
    await logger.logAuthentication({
      _action: "login",
      _tenantId: tenant,
      _userId: user,
      result: "success",
    });
  }
  await logger._flushLogs();
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
  jest.restoreAllMocks();
});

const warningsFor = (spy) =>
  spy.mock.calls.filter(
    (c) => c[1] && typeof c[1] === "object" && c[1].code === WARNING_CODE,
  );

describe("queryLogs() tenant filter", () => {
  test.each([
    ["null", null],
    ["undefined", undefined],
    ["a number", 42],
    ["an object", { $ne: "x" }],
    ["an array", ["tenant-a"]],
  ])("rejects tenantId that is %s", async (_label, value) => {
    await expect(logger.queryLogs({ tenantId: value })).rejects.toThrow(
      TypeError,
    );
    await expect(logger.queryLogs({ tenantId: value })).rejects.toThrow(
      /tenantId/,
    );
  });

  test.each([
    ["null", null],
    ["undefined", undefined],
    ["a number", 42],
  ])("rejects _tenantId that is %s", async (_label, value) => {
    await expect(logger.queryLogs({ _tenantId: value })).rejects.toThrow(
      TypeError,
    );
  });

  test("does not read _tenantId when tenantId is present", async () => {
    await expect(
      logger.queryLogs({ tenantId: undefined, _tenantId: "tenant-b" }),
    ).rejects.toThrow(TypeError);
    const { results } = await logger.queryLogs({
      tenantId: "tenant-a",
      _tenantId: "tenant-b",
    });
    expect(results.map((r) => r.tenantId)).toEqual(["tenant-a", "tenant-a"]);
  });

  test("still filters by a string tenantId or _tenantId, and allows no tenant key", async () => {
    expect((await logger.queryLogs({ tenantId: "tenant-b" })).total).toBe(1);
    expect((await logger.queryLogs({ _tenantId: "tenant-a" })).total).toBe(2);
    expect((await logger.queryLogs({ tenantId: "nobody" })).total).toBe(0);
    expect((await logger.queryLogs({})).total).toBe(3);
  });

  test("_matchesQuery() applies the same rules", () => {
    const log = {
      tenantId: "tenant-a",
      metadata: { timestamp: new Date().toISOString() },
    };
    expect(() => logger._matchesQuery(log, { tenantId: null })).toThrow(
      TypeError,
    );
    expect(() =>
      logger._matchesQuery(log, { tenantId: undefined, _tenantId: "tenant-a" }),
    ).toThrow(TypeError);
    expect(logger._matchesQuery(log, { tenantId: "tenant-b" })).toBe(false);
    expect(logger._matchesQuery(log, { _tenantId: "tenant-a" })).toBe(true);
  });
});

describe("generateComplianceReport() tenant scope", () => {
  test.each([
    ["null", null],
    ["undefined", undefined],
    ["a number", 7],
  ])("rejects tenantId that is %s", async (_label, value) => {
    await expect(
      logger.generateComplianceReport({ standard: "SOC2", tenantId: value }),
    ).rejects.toThrow(TypeError);
  });

  test("a report for one tenant covers only that tenant and does not warn", async () => {
    const emit = jest.spyOn(process, "emitWarning");
    const report = await logger.generateComplianceReport({
      standard: "SOC2",
      tenantId: "tenant-a",
    });
    expect(report.metadata.totalEvents).toBe(2);
    expect(warningsFor(emit)).toHaveLength(0);
  });

  test.each([
    ["no options", undefined],
    ["options without a tenant", { standard: "SOC2" }],
    ["allTenants: false", { standard: "SOC2", allTenants: false }],
  ])("a report with %s is an error (4.0)", async (_label, options) => {
    await expect(logger.generateComplianceReport(options)).rejects.toThrow(
      /needs a tenant \(since 4\.0\).*allTenants: true/,
    );
    await expect(logger.generateComplianceReport(options)).rejects.toThrow(
      TypeError,
    );
  });

  test("allTenants: true covers all tenants without a warning", async () => {
    const emit = jest.spyOn(process, "emitWarning");
    const report = await logger.generateComplianceReport({
      standard: "SOC2",
      allTenants: true,
    });
    expect(report.metadata.totalEvents).toBe(3);
    expect(warningsFor(emit)).toHaveLength(0);
  });

  test("allTenants: true together with a tenantId is an error", async () => {
    await expect(
      logger.generateComplianceReport({
        standard: "SOC2",
        allTenants: true,
        tenantId: "tenant-a",
      }),
    ).rejects.toThrow(/allTenants/);
    await expect(
      logger.generateComplianceReport({
        standard: "SOC2",
        allTenants: true,
        _tenantId: "tenant-a",
      }),
    ).rejects.toThrow(/allTenants/);
  });

  test("the underscore tenant key is still accepted when tenantId is absent", async () => {
    const report = await logger.generateComplianceReport({
      standard: "SOC2",
      _tenantId: "tenant-b",
    });
    expect(report.metadata.totalEvents).toBe(1);
  });
});

describe("verifyIntegrity() tenant filter", () => {
  test.each([
    ["null", null],
    ["undefined", undefined],
    ["a number", 42],
    ["an object", { $ne: "x" }],
    ["an array", ["tenant-a"]],
  ])("rejects tenantId that is %s", async (_label, value) => {
    await expect(logger.verifyIntegrity({ tenantId: value })).rejects.toThrow(
      TypeError,
    );
    await expect(logger.verifyIntegrity({ tenantId: value })).rejects.toThrow(
      /tenantId must be a string/,
    );
  });

  test.each([
    ["null", null],
    ["undefined", undefined],
  ])("rejects _tenantId that is %s", async (_label, value) => {
    await expect(logger.verifyIntegrity({ _tenantId: value })).rejects.toThrow(
      /_tenantId must be a string/,
    );
  });

  test("does not read _tenantId when tenantId is present", async () => {
    await expect(
      logger.verifyIntegrity({ tenantId: undefined, _tenantId: "tenant-b" }),
    ).rejects.toThrow(TypeError);
    const result = await logger.verifyIntegrity({
      tenantId: "tenant-a",
      _tenantId: "tenant-b",
    });
    expect(result.totalLogs).toBe(2);
  });

  test("a string tenantId scopes the count and no tenant key covers all", async () => {
    expect(
      (await logger.verifyIntegrity({ tenantId: "tenant-b" })).totalLogs,
    ).toBe(1);
    expect((await logger.verifyIntegrity({})).totalLogs).toBe(3);
    expect((await logger.verifyIntegrity()).totalLogs).toBe(3);
  });
});
