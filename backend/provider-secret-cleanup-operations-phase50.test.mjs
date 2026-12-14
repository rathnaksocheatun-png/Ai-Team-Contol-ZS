import test from "node:test";
import assert from "node:assert/strict";
import {ProviderSecretCleanupOperations} from "./provider-secret-cleanup-operations.mjs";
test("does not construct operations without an authorization gate",()=>{
 assert.throws(()=>new ProviderSecretCleanupOperations({queue:{},authorizeAdmin:null}),/admin authorizer/);
});
