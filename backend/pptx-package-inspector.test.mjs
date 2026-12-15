import test from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { inspectPptxPackage, PptxPackageError } from "./pptx-package-inspector.mjs";

const crc32 = buffer => {
  let crc=0xffffffff;
  for(const byte of buffer){crc^=byte;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^(0xedb88320&-(crc&1));}
  return (crc^0xffffffff)>>>0;
};
function makeZip(parts) {
  const locals=[],centrals=[];let offset=0;
  for(const [name,value] of Object.entries(parts)){
    const nameBytes=Buffer.from(name),data=Buffer.from(value),compressed=deflateRawSync(data),crc=crc32(data);
    const local=Buffer.alloc(30+nameBytes.length);
    local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(20,4);local.writeUInt16LE(0x800,6);
    local.writeUInt16LE(8,8);local.writeUInt32LE(crc,14);local.writeUInt32LE(compressed.length,18);
    local.writeUInt32LE(data.length,22);local.writeUInt16LE(nameBytes.length,26);nameBytes.copy(local,30);
    locals.push(local,compressed);
    const central=Buffer.alloc(46+nameBytes.length);
    central.writeUInt32LE(0x02014b50,0);central.writeUInt16LE(20,4);central.writeUInt16LE(20,6);
    central.writeUInt16LE(0x800,8);central.writeUInt16LE(8,10);central.writeUInt32LE(crc,16);
    central.writeUInt32LE(compressed.length,20);central.writeUInt32LE(data.length,24);
    central.writeUInt16LE(nameBytes.length,28);central.writeUInt32LE(offset,42);nameBytes.copy(central,46);
    centrals.push(central);offset+=local.length+compressed.length;
  }
  const centralBytes=Buffer.concat(centrals),localBytes=Buffer.concat(locals),end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(Object.keys(parts).length,8);
  end.writeUInt16LE(Object.keys(parts).length,10);end.writeUInt32LE(centralBytes.length,12);
  end.writeUInt32LE(localBytes.length,16);
  return Buffer.concat([localBytes,centralBytes,end]);
}
const validParts=()=>({
  "[Content_Types].xml":"<?xml version='1.0'?><Types xmlns='http://schemas.openxmlformats.org/package/2006/content-types'><Default Extension='xml' ContentType='application/xml'/></Types>",
  "_rels/.rels":"<?xml version='1.0'?><Relationships xmlns='http://schemas.openxmlformats.org/package/2006/relationships'><Relationship Id='rId1' Type='x' Target='ppt/presentation.xml'/></Relationships>",
  "ppt/presentation.xml":"<?xml version='1.0'?><p:presentation xmlns:p='p' xmlns:r='r'><p:sldIdLst><p:sldId id='256' r:id='rId1'/></p:sldIdLst></p:presentation>",
  "ppt/_rels/presentation.xml.rels":"<?xml version='1.0'?><Relationships xmlns='http://schemas.openxmlformats.org/package/2006/relationships'><Relationship Id='rId1' Type='slide' Target='slides/slide1.xml'/></Relationships>",
  "ppt/slides/slide1.xml":"<?xml version='1.0'?><p:sld xmlns:p='p'><p:cSld/></p:sld>"
});

test("accepts a valid minimal PowerPoint package and reports safe metadata",()=>{
  const parts=validParts(),result=inspectPptxPackage(makeZip(parts));
  assert.equal(result.valid,true);assert.equal(result.slideCount,1);assert.equal(result.entryCount,5);
  assert.equal(result.totalUncompressedBytes,Object.values(parts).reduce((n,v)=>n+Buffer.byteLength(v),0));
  assert.equal(result.hasNotes,false);assert.equal(result.hasCharts,false);assert.equal(result.hasMedia,false);
});

test("rejects non-ZIP, missing PowerPoint parts, and missing slide relationships",()=>{
  assert.throws(()=>inspectPptxPackage(Buffer.from("not a zip")),e=>e instanceof PptxPackageError&&e.code==="pptx_file_size_invalid");
  const missing=validParts();delete missing["ppt/presentation.xml"];
  assert.throws(()=>inspectPptxPackage(makeZip(missing)),e=>e.code==="pptx_required_part_missing");
  const noSlide=validParts();noSlide["ppt/_rels/presentation.xml.rels"]="<Relationships/>";
  assert.throws(()=>inspectPptxPackage(makeZip(noSlide)),e=>e.code==="pptx_slide_relationship_invalid");
});


test("rejects encrypted and unsupported ZIP entry flags",()=>{
  const zip=makeZip(validParts()),encrypted=Buffer.from(zip),eocd=zip.length-22;
  const centralOffset=zip.readUInt32LE(eocd+16);
  encrypted.writeUInt16LE(0x0801,6);
  encrypted.writeUInt16LE(0x0801,centralOffset+8);
  assert.throws(()=>inspectPptxPackage(encrypted),e=>e.code==="pptx_encrypted_or_invalid_entry");
});

test("rejects path traversal",()=>{
  const traversal=validParts();traversal["ppt/../evil.xml"]="<x/>";
  assert.throws(()=>inspectPptxPackage(makeZip(traversal)),e=>e.code==="pptx_unsafe_archive_path");
});

test("rejects macro, active embedded content, and unsafe XML declarations",()=>{
  const macro={...validParts(),"ppt/vbaProject.bin":"binary"};
  assert.throws(()=>inspectPptxPackage(makeZip(macro)),e=>e.code==="pptx_active_embedded_content");
  const embedded={...validParts(),"ppt/embeddings/oleObject1.bin":"binary"};
  assert.throws(()=>inspectPptxPackage(makeZip(embedded)),e=>e.code==="pptx_active_embedded_content");
  const dtd=validParts();dtd["ppt/slides/slide1.xml"]='<!DOCTYPE x [<!ENTITY y "z">]><x/>';
  assert.throws(()=>inspectPptxPackage(makeZip(dtd)),e=>e.code==="pptx_unsafe_xml_declaration");
});

test("rejects CRC corruption, compression bombs, and oversized files",()=>{
  const zip=makeZip(validParts()),corrupted=Buffer.from(zip);const firstNameLength=Buffer.byteLength("[Content_Types].xml");corrupted[30+firstNameLength+1]^=0xff;
  assert.throws(()=>inspectPptxPackage(corrupted),e=>["pptx_entry_decompression_failed","pptx_entry_integrity_failed"].includes(e.code));
  const badLocalHeader=Buffer.from(zip);badLocalHeader.writeUInt32LE(badLocalHeader.readUInt32LE(14)^1,14);
  assert.throws(()=>inspectPptxPackage(badLocalHeader),e=>e.code==="pptx_invalid_local_header");
  const bomb={...validParts(),"ppt/slides/slide2.xml":"A".repeat(20000)};
  assert.throws(()=>inspectPptxPackage(makeZip(bomb)),e=>e.code==="pptx_compression_ratio_exceeded");
  assert.throws(()=>inspectPptxPackage(Buffer.alloc(50*1024*1024+1)),e=>e.code==="pptx_file_size_invalid");
});
