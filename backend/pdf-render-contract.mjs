const MAX_PAGES = 500;
const MIN_DPI = 72;
const MAX_DPI = 300;
const MAX_DIMENSION = 10_000;
const MAX_PIXELS_PER_PAGE = 40_000_000;
const MAX_TOTAL_PIXELS = 500_000_000;
const MAX_RENDER_BYTES_PER_PAGE = 30 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(["image/png", "image/jpeg"]);

export class PdfRenderContractError extends Error {
  constructor(code) {
    super(code);
    this.name = "PdfRenderContractError";
    this.code = code;
  }
}
function fail(code) { throw new PdfRenderContractError(code); }
function isRecord(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }

/** Calculates a bounded raster target from PDF points (1/72 inch). */
export function calculatePdfRenderTarget({ pageNumber, widthPoints, heightPoints, dpi = 150 }) {
  if (!Number.isSafeInteger(pageNumber) || pageNumber < 1 || pageNumber > MAX_PAGES) fail("pdf_render_page_number_invalid");
  if (![widthPoints, heightPoints].every(value => typeof value === "number" && Number.isFinite(value) && value > 0 && value <= 20_000)) {
    fail("pdf_render_page_dimensions_invalid");
  }
  if (!Number.isSafeInteger(dpi) || dpi < MIN_DPI || dpi > MAX_DPI) fail("pdf_render_dpi_invalid");
  const width = Math.ceil(widthPoints * dpi / 72);
  const height = Math.ceil(heightPoints * dpi / 72);
  if (width > MAX_DIMENSION || height > MAX_DIMENSION) fail("pdf_render_dimension_limit_exceeded");
  const pixelCount = width * height;
  if (!Number.isSafeInteger(pixelCount) || pixelCount > MAX_PIXELS_PER_PAGE) fail("pdf_render_pixel_limit_exceeded");
  return Object.freeze({ pageNumber, dpi, width, height, pixelCount, mimeTypes: Object.freeze(["image/png", "image/jpeg"]) });
}

/** Validates metadata emitted by an isolated PDF renderer; image bytes stay outside this contract. */
export function normalizePdfRenderedPage(input, { expectedPageNumber, expectedWidth, expectedHeight } = {}) {
  if (!isRecord(input) || !Number.isSafeInteger(expectedPageNumber) || expectedPageNumber < 1 ||
      !Number.isSafeInteger(expectedWidth) || !Number.isSafeInteger(expectedHeight)) fail("pdf_render_result_shape_invalid");
  if (input.pageNumber !== expectedPageNumber) fail("pdf_render_page_mismatch");
  if (input.width !== expectedWidth || input.height !== expectedHeight) fail("pdf_render_dimensions_mismatch");
  if (!ALLOWED_MIME_TYPES.has(input.mimeType)) fail("pdf_render_mime_invalid");
  if (!Number.isSafeInteger(input.byteLength) || input.byteLength < 1 || input.byteLength > MAX_RENDER_BYTES_PER_PAGE) {
    fail("pdf_render_byte_length_invalid");
  }
  if (typeof input.imageId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(input.imageId)) fail("pdf_render_image_id_invalid");
  return Object.freeze({
    pageNumber: expectedPageNumber,
    imageId: input.imageId,
    mimeType: input.mimeType,
    width: expectedWidth,
    height: expectedHeight,
    byteLength: input.byteLength,
    status: "rendered_untrusted"
  });
}

/** Checks a complete ordered render manifest and aggregate pixel budget. */
export function validatePdfRenderManifest(pages, { expectedPageCount, maxTotalPixels = MAX_TOTAL_PIXELS } = {}) {
  if (!Array.isArray(pages) || !Number.isSafeInteger(expectedPageCount) ||
      expectedPageCount < 1 || expectedPageCount > MAX_PAGES || pages.length !== expectedPageCount) {
    fail("pdf_render_manifest_page_count_invalid");
  }
  if (!Number.isSafeInteger(maxTotalPixels) || maxTotalPixels < 1 || maxTotalPixels > MAX_TOTAL_PIXELS) {
    fail("pdf_render_total_pixel_limit_invalid");
  }
  let totalPixels = 0;
  const normalized = pages.map((page, index) => {
    if (!isRecord(page) || page.pageNumber !== index + 1 ||
        !Number.isSafeInteger(page.width) || page.width < 1 || page.width > MAX_DIMENSION ||
        !Number.isSafeInteger(page.height) || page.height < 1 || page.height > MAX_DIMENSION) {
      fail("pdf_render_manifest_order_or_dimensions_invalid");
    }
    const pixels = page.width * page.height;
    if (!Number.isSafeInteger(pixels) || pixels > MAX_PIXELS_PER_PAGE) fail("pdf_render_pixel_limit_exceeded");
    totalPixels += pixels;
    if (!Number.isSafeInteger(totalPixels) || totalPixels > maxTotalPixels) fail("pdf_render_total_pixel_limit_exceeded");
    return Object.freeze({ pageNumber: page.pageNumber, width: page.width, height: page.height, pixelCount: pixels });
  });
  return Object.freeze({ pageCount: normalized.length, totalPixels, pages: Object.freeze(normalized) });
}
