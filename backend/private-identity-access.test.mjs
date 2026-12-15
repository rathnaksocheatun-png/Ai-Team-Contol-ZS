import test from "node:test";
import assert from "node:assert/strict";
import { createPrivateIdentityPolicy } from "./private-identity-access.mjs";
const issuer = "https://identity.example.test/";
const policy = createPrivateIdentityPolicy({ issuer, adminSubject: "admin-subject" });
test("allows any verified subject from the configured issuer without a member-count cap", () => {
 for (const subject of ["admin-subject","member-one","member-two",...Array.from({length:250},(_,i)=>"member-"+i)]) assert.equal(policy.isAllowed({issuer,subject}),true);
 assert.equal(policy.isAllowed({issuer:"https://other.example.test/",subject:"member-999"}),false);
});
test("identifies exactly the configured admin subject", () => {
 assert.equal(policy.isAdmin({issuer,subject:"admin-subject"}),true);
 for (const subject of ["member-one","member-two","admin-subject-2"]) assert.equal(policy.isAdmin({issuer,subject}),false);
});
test("fails closed for missing, malformed, or unsafe admin and issuer configuration", () => {
 for (const adminSubject of [undefined,""," ","x".repeat(256)," admin "]) assert.throws(()=>createPrivateIdentityPolicy({issuer,adminSubject}));
 for (const badIssuer of ["http://identity.example.test","https://user:pass@identity.example.test","not-url"]) assert.throws(()=>createPrivateIdentityPolicy({issuer:badIssuer,adminSubject:"admin"}));
});
test("rejects malformed subject claims", () => {
 for (const subject of [undefined,""," "," admin ","x".repeat(256),null]) assert.equal(policy.isAllowed({issuer,subject}),false);
});
