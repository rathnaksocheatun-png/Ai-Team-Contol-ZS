const MAX_SOURCE_BYTES = 50 * 1024 * 1024;
const MAX_EXTRACTED_TEXT_BYTES = 2 * 1024 * 1024;
const MAX_OUTPUT_BYTES = 100 * 1024 * 1024;
export function validateSlideUpload({ filename, mimeType, bytes }) {
  if (typeof filename !== "string" || filename.length > 180 || /[\\/\u0000-\u001f\u007f]/.test(filename)) throw new TypeError("Use a simple PDF or PPTX filename.");
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 8 || bytes.byteLength > MAX_SOURCE_BYTES) throw new TypeError("Slide source must be between 8 bytes and 50 MiB.");
  const extension = filename.toLowerCase().split(".").pop();
  if (extension === "pdf") {
    if (mimeType !== "application/pdf" || Buffer.from(bytes.subarray(0, 5)).toString("ascii") !== "%PDF-") throw new TypeError("PDF type or file signature is invalid.");
    return Object.freeze({ format: "pdf", filename, byteLength: bytes.byteLength });
  }
  if (extension === "pptx") {
    if (mimeType !== "application/vnd.openxmlformats-officedocument.presentationml.presentation" ||
        bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 0x03 || bytes[3] !== 0x04) throw new TypeError("PPTX type or ZIP file signature is invalid.");
    return Object.freeze({ format: "pptx", filename, byteLength: bytes.byteLength });
  }
  throw new TypeError("Only PDF and PPTX source files are supported.");
}
export function createSlideDesignPipeline({ extractText, redesign, render }) {
  if (typeof extractText !== "function" || typeof redesign !== "function" || typeof render !== "function") throw new TypeError("Trusted extraction, redesign and rendering adapters are required.");
  return Object.freeze({
    async process({ filename, mimeType, bytes, instructions, includeAnimations = true }) {
      const source = validateSlideUpload({ filename, mimeType, bytes });
      if (typeof instructions !== "string" || !instructions.trim() || instructions.length > 8000) throw new TypeError("Design instructions are required and limited to 8,000 characters.");
      if (typeof includeAnimations !== "boolean") throw new TypeError("includeAnimations must be a boolean.");
      const extracted = await extractText({ source, bytes });
      if (!extracted || typeof extracted.text !== "string" || !extracted.text.trim() ||
          Buffer.byteLength(extracted.text, "utf8") > MAX_EXTRACTED_TEXT_BYTES ||
          !Number.isSafeInteger(extracted.slideCount) || extracted.slideCount < 1 || extracted.slideCount > 500) {
        throw new Error("Source extraction failed or exceeded the supported content limits.");
      }
      const design = await redesign({
        sourceFormat: source.format, originalTextAndData: extracted.text,
        slideCount: extracted.slideCount, instructions: instructions.trim(),
        preserveAllSourceText: true, includeAnimations
      });
      if (!design || design.preservedSourceText !== extracted.text || !Array.isArray(design.slides) ||
          design.slides.length !== extracted.slideCount || design.slides.some(slide => !slide || typeof slide.text !== "string") ||
          design.slides.map(slide => slide.text).join("") !== extracted.text) throw new Error("Redesign must preserve the exact extracted source text and slide count.");
      const output = await render({ design, includeAnimations, format: "pptx" });
      if (!(output instanceof Uint8Array) || output.byteLength < 8 || output.byteLength > MAX_OUTPUT_BYTES ||
          output[0] !== 0x50 || output[1] !== 0x4b || output[2] !== 0x03 || output[3] !== 0x04) {
        throw new Error("Renderer did not return a valid bounded PPTX package.");
      }
      if (includeAnimations && design.animationsIncluded !== true) throw new Error("Requested slide animations were not confirmed by the renderer.");
      return Object.freeze({ filename: filename.replace(/\.(pdf|pptx)$/i, "") + "-redesigned.pptx", mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation", bytes: output, slideCount: extracted.slideCount, sourceTextPreserved: true, animationsIncluded: includeAnimations });
    }
  });
}
