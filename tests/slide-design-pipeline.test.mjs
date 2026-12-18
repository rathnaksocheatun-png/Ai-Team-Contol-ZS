import test from "node:test";
import assert from "node:assert/strict";
import { validateSlideUpload, createSlideDesignPipeline } from "../backend/slides/design-pipeline.mjs";
const pdf=Buffer.from("%PDF-1.7\nsource");
const pptx=Buffer.from([0x50,0x4b,0x03,0x04,1,2,3,4]);
test("slide intake validates extension, MIME, magic bytes and size",()=>{
 assert.equal(validateSlideUpload({filename:"deck.pdf",mimeType:"application/pdf",bytes:pdf}).format,"pdf");
 assert.equal(validateSlideUpload({filename:"deck.pptx",mimeType:"application/vnd.openxmlformats-officedocument.presentationml.presentation",bytes:pptx}).format,"pptx");
 assert.throws(()=>validateSlideUpload({filename:"deck.pdf",mimeType:"text/plain",bytes:pdf}),/signature/);
 assert.throws(()=>validateSlideUpload({filename:"../deck.pdf",mimeType:"application/pdf",bytes:pdf}),/filename/);
});
test("slide pipeline preserves exact extracted text and requires animation confirmation",async()=>{
 const calls=[];
 const pipeline=createSlideDesignPipeline({
  extractText:async()=>({text:"Revenue 2026: $100",slideCount:1}),
  redesign:async input=>{calls.push(input);return{preservedSourceText:input.originalTextAndData,slides:[{text:input.originalTextAndData}],animationsIncluded:true};},
  render:async()=>pptx
 });
 const result=await pipeline.process({filename:"deck.pdf",mimeType:"application/pdf",bytes:pdf,instructions:"Modern green style"});
 assert.equal(result.sourceTextPreserved,true);assert.equal(result.animationsIncluded,true);assert.equal(calls[0].preserveAllSourceText,true);
});
test("slide pipeline refuses to export when original text is missing",async()=>{
 const pipeline=createSlideDesignPipeline({extractText:async()=>({text:"Important data",slideCount:1}),redesign:async()=>({preservedSourceText:"",slides:[{text:""}],animationsIncluded:true}),render:async()=>pptx});
 await assert.rejects(()=>pipeline.process({filename:"deck.pdf",mimeType:"application/pdf",bytes:pdf,instructions:"Redesign"}),/preserve/);
});
