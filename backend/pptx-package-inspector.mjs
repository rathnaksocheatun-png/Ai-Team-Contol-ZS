import { inflateRawSync } from "node:zlib";

const MAX_FILE_BYTES = 50 * 1024 * 1024;
const MAX_ENTRIES = 2000;
const MAX_ENTRY_BYTES = 25 * 1024 * 1024;
const MAX_TOTAL_UNCOMPRESSED = 100 * 1024 * 1024;
const MAX_COMPRESSION_RATIO = 100;
const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const REQUIRED_PARTS = ["[Content_Types].xml", "_rels/.rels", "ppt/presentation.xml"];
const FORBIDDEN_PATHS = [
  /^ppt\/vbaProject\.bin$/i,
  /^ppt\/activeX\//i,
  /^ppt\/embeddings\//i,
  /^customUI\//i
];

export class PptxPackageError extends Error {
  constructor(code) {
    super(code);
    this.name = "PptxPackageError";
    this.code = code;
  }
}

function fail(code) { throw new PptxPackageError(code); }

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function safeEntryName(raw) {
  if (!raw || raw.includes("\\") || raw.startsWith("/") || /^[a-z]+:/i.test(raw) ||
      raw.split("/").some(part => part === ".." || part === ".")) fail("pptx_unsafe_archive_path");
  if (raw.includes("\0") || raw.length > 512) fail("pptx_invalid_archive_path");
  return raw;
}

function findEndOfCentralDirectory(buffer) {
  const min = Math.max(0, buffer.length - 22 - 65535);
  for (let i = buffer.length - 22; i >= min; i--) {
    if (buffer.readUInt32LE(i) === EOCD_SIGNATURE) {
      const commentLength = buffer.readUInt16LE(i + 20);
      if (i + 22 + commentLength !== buffer.length) fail("pptx_invalid_zip_comment");
      return i;
    }
  }
  fail("pptx_invalid_zip_directory");
}

function decodeUtf8(buffer) {
  try { return new TextDecoder("utf-8", { fatal: true }).decode(buffer); }
  catch { fail("pptx_invalid_utf8"); }
}

function inspectXmlText(name, bytes) {
  if (!/\.(?:xml|rels)$/i.test(name)) return;
  const xml = decodeUtf8(bytes);
  if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(xml)) fail("pptx_unsafe_xml_declaration");
  if (/\b(?:vbaProject|oleObject|embeddedPackage)\b/i.test(xml)) fail("pptx_active_embedded_content");
}

export function inspectPptxPackage(input) {
  if (!(input instanceof Uint8Array)) fail("pptx_input_invalid");
  const buffer = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  if (buffer.length < 22 || buffer.length > MAX_FILE_BYTES) fail("pptx_file_size_invalid");

  const eocd = findEndOfCentralDirectory(buffer);
  const diskNumber = buffer.readUInt16LE(eocd + 4);
  const directoryDisk = buffer.readUInt16LE(eocd + 6);
  const entriesOnDisk = buffer.readUInt16LE(eocd + 8);
  const entryCount = buffer.readUInt16LE(eocd + 10);
  const directorySize = buffer.readUInt32LE(eocd + 12);
  const directoryOffset = buffer.readUInt32LE(eocd + 16);

  if (diskNumber !== 0 || directoryDisk !== 0 || entriesOnDisk !== entryCount) fail("pptx_multidisk_archive_unsupported");
  if (entryCount === 0xffff || directorySize === 0xffffffff || directoryOffset === 0xffffffff) fail("pptx_zip64_unsupported");
  if (entryCount < 3 || entryCount > MAX_ENTRIES) fail("pptx_archive_entry_count_invalid");
  if (directoryOffset + directorySize !== eocd) fail("pptx_invalid_zip_directory");

  const entries = new Map();
  let cursor = directoryOffset;
  let totalUncompressed = 0;
  for (let index = 0; index < entryCount; index++) {
    if (cursor + 46 > eocd || buffer.readUInt32LE(cursor) !== CENTRAL_SIGNATURE) fail("pptx_invalid_zip_directory");
    const flags = buffer.readUInt16LE(cursor + 8);
    const method = buffer.readUInt16LE(cursor + 10);
    const expectedCrc = buffer.readUInt32LE(cursor + 16);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const diskStart = buffer.readUInt16LE(cursor + 34);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    const end = cursor + 46 + nameLength + extraLength + commentLength;
    if (end > eocd || diskStart !== 0 || (flags & 1) !== 0 || (flags & 0x40) !== 0) fail("pptx_encrypted_or_invalid_entry");
    if (method !== 0 && method !== 8) fail("pptx_compression_method_unsupported");
    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff || localOffset === 0xffffffff) fail("pptx_zip64_unsupported");
    if (uncompressedSize > MAX_ENTRY_BYTES) fail("pptx_entry_too_large");
    if (compressedSize === 0 && uncompressedSize > 0) fail("pptx_invalid_compression_size");
    if (compressedSize > 0 && uncompressedSize / compressedSize > MAX_COMPRESSION_RATIO) fail("pptx_compression_ratio_exceeded");
    totalUncompressed += uncompressedSize;
    if (totalUncompressed > MAX_TOTAL_UNCOMPRESSED) fail("pptx_total_uncompressed_size_exceeded");

    const name = safeEntryName(decodeUtf8(buffer.subarray(cursor + 46, cursor + 46 + nameLength)));
    if (entries.has(name)) fail("pptx_duplicate_archive_path");
    if (FORBIDDEN_PATHS.some(pattern => pattern.test(name))) fail("pptx_active_embedded_content");
    entries.set(name, { name, flags, method, expectedCrc, compressedSize, uncompressedSize, localOffset });
    cursor = end;
  }
  if (cursor !== eocd) fail("pptx_invalid_zip_directory");

  const contents = new Map();
  for (const entry of entries.values()) {
    const offset = entry.localOffset;
    if (offset + 30 > directoryOffset || buffer.readUInt32LE(offset) !== LOCAL_SIGNATURE) fail("pptx_invalid_local_header");
    const localFlags = buffer.readUInt16LE(offset + 6);
    const localMethod = buffer.readUInt16LE(offset + 8);
    const localCrc = buffer.readUInt32LE(offset + 14);
    const localCompressedSize = buffer.readUInt32LE(offset + 18);
    const localUncompressedSize = buffer.readUInt32LE(offset + 22);
    const localNameLength = buffer.readUInt16LE(offset + 26);
    const localExtraLength = buffer.readUInt16LE(offset + 28);
    const localNameStart = offset + 30;
    const dataStart = localNameStart + localNameLength + localExtraLength;
    const dataEnd = dataStart + entry.compressedSize;
    if (localFlags !== entry.flags || localMethod !== entry.method || dataEnd > directoryOffset) fail("pptx_invalid_local_header");
    if ((entry.flags & 0x0008) === 0 && (localCrc !== entry.expectedCrc || localCompressedSize !== entry.compressedSize || localUncompressedSize !== entry.uncompressedSize)) fail("pptx_invalid_local_header");
    const localName = decodeUtf8(buffer.subarray(localNameStart, localNameStart + localNameLength));
    if (localName !== entry.name) fail("pptx_invalid_local_header");
    const compressed = buffer.subarray(dataStart, dataEnd);
    let uncompressed;
    try {
      uncompressed = entry.method === 0
        ? Buffer.from(compressed)
        : inflateRawSync(compressed, { maxOutputLength: MAX_ENTRY_BYTES });
    } catch { fail("pptx_entry_decompression_failed"); }
    if (uncompressed.length !== entry.uncompressedSize || crc32(uncompressed) !== entry.expectedCrc) fail("pptx_entry_integrity_failed");
    inspectXmlText(entry.name, uncompressed);
    contents.set(entry.name, uncompressed);
  }

  for (const required of REQUIRED_PARTS) if (!contents.has(required)) fail("pptx_required_part_missing");
  const presentationXml = decodeUtf8(contents.get("ppt/presentation.xml"));
  const slideReferences = [...presentationXml.matchAll(/<p:sldId\b[^>]*\br:id\s*=\s*["']([^"']+)["']/g)];
  if (slideReferences.length === 0 || slideReferences.length > 500) fail("pptx_slide_count_invalid");
  const rels = decodeUtf8(contents.get("ppt/_rels/presentation.xml.rels") ?? Buffer.alloc(0));
  const relationTargets = new Map([...rels.matchAll(/<Relationship\b[^>]*\bId\s*=\s*["']([^"']+)["'][^>]*\bTarget\s*=\s*["']([^"']+)["'][^>]*\/?>/g)].map(match => [match[1], match[2]]));
  for (const reference of slideReferences) {
    const target = relationTargets.get(reference[1]);
    if (!target || !/^slides\/slide\d+\.xml$/i.test(target)) fail("pptx_slide_relationship_invalid");
    if (!contents.has("ppt/" + target)) fail("pptx_slide_part_missing");
  }

  return Object.freeze({
    valid: true,
    slideCount: slideReferences.length,
    entryCount,
    totalUncompressedBytes: totalUncompressed,
    hasNotes: [...contents.keys()].some(name => /^ppt\/notesSlides\/notesSlide\d+\.xml$/i.test(name)),
    hasCharts: [...contents.keys()].some(name => /^ppt\/charts\/chart\d+\.xml$/i.test(name)),
    hasMedia: [...contents.keys()].some(name => name.startsWith("ppt/media/"))
  });
}
