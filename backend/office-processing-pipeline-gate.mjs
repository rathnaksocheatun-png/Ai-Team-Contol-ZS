const SHA256 = /^sha256:[a-f0-9]{64}$/;
const ID = /^[A-Za-z0-9_-]{1,128}$/;

export class OfficePipelineGateError extends Error {
  constructor(code) { super(code); this.name = "OfficePipelineGateError"; this.code = code; }
}
function fail(code) { throw new OfficePipelineGateError(code); }
function isRecord(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }
function requireDigest(value, code) {
  if (typeof value !== "string" || !SHA256.test(value)) fail(code);
  return value;
}

/**
 * Evaluates the hand-off contract between Office package inspection, relationship
 * mapping, extraction, human review, and preservation comparison.
 *
 * This is a deterministic gate only. It does not authenticate parser attestations,
 * hash files, store files, run parsers, or enable export. Production must obtain
 * these reports from trusted isolated services and bind them to immutable bytes.
 */
export function evaluateOfficeProcessingGate(input) {
  if (!isRecord(input) || !isRecord(input.source) || !ID.test(input.source.sourceId || "") ||
      !["docx", "pptx"].includes(input.source.sourceType) ||
      input.source.immutable !== true) fail("office_gate_source_invalid");
  const sourceDigest = requireDigest(input.source.sha256, "office_gate_source_digest_invalid");
  const outputDigest = requireDigest(input.output?.sha256, "office_gate_output_digest_invalid");
  if (!isRecord(input.output) || input.output.sourceId !== input.source.sourceId ||
      input.output.sourceType !== input.source.sourceType) fail("office_gate_output_identity_mismatch");

  const issues = [];
  const packageReport = input.packageReport;
  if (!isRecord(packageReport) || packageReport.status !== "verified" ||
      packageReport.sourceId !== input.source.sourceId ||
      packageReport.sourceDigest !== sourceDigest ||
      packageReport.format !== input.source.sourceType ||
      packageReport.activeContentRejected !== true) {
    issues.push({ code: "package_preflight_not_verified" });
  }

  const relationshipReport = input.relationshipReport;
  if (!isRecord(relationshipReport) || relationshipReport.status !== "normalized_untrusted" ||
      relationshipReport.sourceId !== input.source.sourceId ||
      relationshipReport.readyForAdminReview !== true ||
      relationshipReport.issueCount !== 0) {
    issues.push({ code: "relationship_mapping_incomplete" });
  }

  const extractionReport = input.extractionReport;
  if (!isRecord(extractionReport) || extractionReport.status !== "normalized_untrusted" ||
      extractionReport.sourceId !== input.source.sourceId ||
      extractionReport.sourceType !== input.source.sourceType ||
      extractionReport.unsupportedObjectCount !== 0 ||
      !Number.isSafeInteger(extractionReport.unitCount) || extractionReport.unitCount < 1 ||
      !Number.isSafeInteger(extractionReport.recordCount) || extractionReport.recordCount < 1) {
    issues.push({ code: "office_extraction_incomplete" });
  }

  const reviewReport = input.reviewReport;
  if (!isRecord(reviewReport) || reviewReport.status !== "review_complete" ||
      reviewReport.sourceId !== input.source.sourceId ||
      !Number.isSafeInteger(reviewReport.reviewedRecordCount) ||
      reviewReport.reviewedRecordCount < 1 ||
      !Number.isSafeInteger(reviewReport.rejectedRecordCount) ||
      reviewReport.rejectedRecordCount < 0 ||
      reviewReport.reviewedRecordCount !== reviewReport.acceptedRecordCount +
        reviewReport.editedRecordCount + reviewReport.rejectedRecordCount) {
    issues.push({ code: "admin_content_review_incomplete" });
  }

  const preservation = input.preservationReport;
  if (!isRecord(preservation) || preservation.status !== "preservation_verified" ||
      preservation.exportAllowed !== true ||
      preservation.sourceId !== input.source.sourceId ||
      preservation.sourceDigest !== sourceDigest ||
      preservation.outputDigest !== outputDigest ||
      preservation.sourceType !== input.source.sourceType ||
      !Number.isSafeInteger(preservation.issueCount) || preservation.issueCount !== 0) {
    issues.push({ code: "content_preservation_not_verified" });
  }

  const passed = issues.length === 0;
  return Object.freeze({
    sourceId: input.source.sourceId,
    sourceType: input.source.sourceType,
    sourceDigest,
    outputDigest,
    status: passed ? "ready_for_separate_export_authorization" : "export_blocked",
    exportAllowed: false,
    gatePassed: passed,
    issues: Object.freeze(issues),
    nextRequiredAction: passed
      ? "A separate authenticated export authorization and storage operation is still required."
      : "Resolve every listed issue and rerun the complete validation pipeline."
  });
}
