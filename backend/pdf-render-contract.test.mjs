import test from "node:test";
import assert from "node:assert/strict";
import {
  calculatePdfRenderTarget,
  normalizePdfRenderedPage,
  validatePdfRenderManifest
} from "./pdf-render-contract.mjs";

test("calculates a bounded 150 DPI page render target", () => {
  const result = calculatePdfRenderTarget({ pageNumber: 1, widthPoints: 612, heightPoints: 792, dpi: 150 });
  assert.equal(result.width, 1275);
  assert.equal(result.height, 1650);
  assert.equal(result.pixelCount, 1275 * 1650);
  assert.deepEqual(result.mimeTypes, ["image/png", "image/jpeg"]);
});

test("rejects invalid page dimensions, DPI, and excessive raster targets", () => {
  assert.throws(() => calculatePdfRenderTarget({ pageNumber: 0, widthPoints: 612, heightPoints: 792 }), /pdf_render_page_number_invalid/);
  assert.throws(() => calculatePdfRenderTarget({ pageNumber: 1, widthPoints: 0, heightPoints: 792 }), /pdf_render_page_dimensions_invalid/);
  assert.throws(() => calculatePdfRenderTarget({ pageNumber: 1, widthPoints: 612, heightPoints: 792, dpi: 301 }), /pdf_render_dpi_invalid/);
  assert.throws(() => calculatePdfRenderTarget({ pageNumber: 1, widthPoints: 20_000, heightPoints: 20_000, dpi: 300 }), /pdf_render_dimension_limit_exceeded/);
});

test("normalizes rendered page metadata against the requested source page", () => {
  const result = normalizePdfRenderedPage({
    pageNumber: 2, imageId: "page_2", mimeType: "image/png", width: 1275, height: 1650, byteLength: 500_000
  }, { expectedPageNumber: 2, expectedWidth: 1275, expectedHeight: 1650 });
  assert.equal(result.status, "rendered_untrusted");
  assert.equal(result.imageId, "page_2");
});

test("rejects mismatched page, dimensions, mime type, size, and image identifiers", () => {
  const base = { pageNumber: 1, imageId: "page1", mimeType: "image/png", width: 800, height: 1000, byteLength: 1000 };
  const opts = { expectedPageNumber: 1, expectedWidth: 800, expectedHeight: 1000 };
  assert.throws(() => normalizePdfRenderedPage({ ...base, pageNumber: 2 }, opts), /pdf_render_page_mismatch/);
  assert.throws(() => normalizePdfRenderedPage({ ...base, width: 801 }, opts), /pdf_render_dimensions_mismatch/);
  assert.throws(() => normalizePdfRenderedPage({ ...base, mimeType: "image/svg+xml" }, opts), /pdf_render_mime_invalid/);
  assert.throws(() => normalizePdfRenderedPage({ ...base, byteLength: 40 * 1024 * 1024 }, opts), /pdf_render_byte_length_invalid/);
  assert.throws(() => normalizePdfRenderedPage({ ...base, imageId: "../bad" }, opts), /pdf_render_image_id_invalid/);
});

test("validates complete ordered manifests and aggregate pixel budget", () => {
  const pages = [
    { pageNumber: 1, width: 1000, height: 1000 },
    { pageNumber: 2, width: 1200, height: 1000 }
  ];
  const result = validatePdfRenderManifest(pages, { expectedPageCount: 2, maxTotalPixels: 3_000_000 });
  assert.equal(result.totalPixels, 2_200_000);
  assert.throws(() => validatePdfRenderManifest(pages, { expectedPageCount: 3 }), /pdf_render_manifest_page_count_invalid/);
  assert.throws(() => validatePdfRenderManifest([pages[1], pages[0]], { expectedPageCount: 2 }), /pdf_render_manifest_order_or_dimensions_invalid/);
  assert.throws(() => validatePdfRenderManifest(pages, { expectedPageCount: 2, maxTotalPixels: 2_000_000 }), /pdf_render_total_pixel_limit_exceeded/);
});

test("does not accept image bytes or mark render output as trusted", () => {
  const result = normalizePdfRenderedPage({
    pageNumber: 1, imageId: "page1", mimeType: "image/jpeg", width: 800, height: 1000,
    byteLength: 1000, bytes: new Uint8Array([1, 2, 3])
  }, { expectedPageNumber: 1, expectedWidth: 800, expectedHeight: 1000 });
  assert.equal(result.status, "rendered_untrusted");
  assert.equal("bytes" in result, false);
  assert.equal("trusted" in result, false);
});
