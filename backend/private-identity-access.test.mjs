import test from "node:test";
import assert from "node:assert/strict";
import { createPrivateIdentityPolicy } from "./private-identity-access.mjs";
const issuer = "https://identity.example.test/";
const subjects = ["admin-subject", "member-one", "member-two"];
const create = (overrides = {}) => createPrivateIdentityPolicy({ issuer, allowedSubjectsJson: JSON.stringify(subjects), adminSubject: subjects[0], ...overrides });
test("accepts exactly one admin and two member subjects from the configured issuer", () => {
 const policy=create();
 for (const subject of subjects) assert.equal(policy.isAllowed({issuer,subject}),true);
 assert.equal(policy.isAllowed({issuer,subject:"outsider"}),false);
 assert.equal(policy.isAllowed({issuer:"https://other.example.test/",subject:subjects[0]}),false);
 assert.equal(policy.memberCount,2);
});
test("fails closed for missing, malformed, duplicate, or non-three-member allowlists", () => {
 for (const allowedSubjectsJson of [undefined,"","not-json","[]",JSON.stringify(["a","b"]),JSON.stringify(["a","b","c","d"]),JSON.stringify(["a","b","b"])]) assert.throws(()=>create({allowedSubjectsJson}));
});
test("requires the single admin subject to be one of the three allowed subjects", () => {
 assert.throws(()=>create({adminSubject:"not-listed"})); assert.throws(()=>create({adminSubject:""}));
});
test("rejects malformed subject values and unsafe issuers", () => {
 for (const values of [[1,"b","c"],["","b","c"],["x".repeat(256),"b","c"]]) assert.throws(()=>create({allowedSubjectsJson:JSON.stringify(values)}));
 assert.throws(()=>create({issuer:"http://identity.example.test"}));
});
