import {PostgresExecutionStageStore} from "./postgres-execution-stage-store.mjs";
import {PostgresProviderFailoverStore} from "./postgres-provider-failover-store.mjs";
import {PostgresExecutionArtifactMetadataStore} from "./postgres-execution-artifact-metadata-store.mjs";
import {createEncryptedExecutionArtifactStore} from "./encrypted-execution-artifact-store.mjs";
import {createProviderStageExecutionAdapter} from "./provider-stage-execution-adapter.mjs";
import {createPreferredProviderRecoveryAdapter} from "./preferred-provider-recovery-adapter.mjs";
import {createApprovedExecutionContextLoader} from "./approved-execution-context-loader.mjs";
import {createBoundedWholeRunOrchestrator} from "./bounded-whole-run-orchestrator.mjs";

/**
 * Constructs trusted provider-stage dependencies without starting a worker,
 * queue poller, provider request, or scheduler. The caller must supply private
 * object storage, envelope encryption, approved prompt construction, and a
 * same-billing-mode backup policy.
 */
export function createProductionProviderExecutionAdapters({
 pool,profileStore,gateway,artifactDriver,artifactEnvelopeCrypto,artifactCleanupQueue,
 buildPrompt,selectBackupProfile,probePreferred=null,maxArtifactBytes=400*1024
}={}){
 if(!pool||typeof pool.connect!=="function")throw new TypeError("A transactional PostgreSQL pool is required.");
 if(!profileStore||typeof profileStore.get!=="function"||typeof profileStore.list!=="function")throw new TypeError("An owner-scoped provider profile store is required.");
 if(!gateway||typeof gateway.generate!=="function")throw new TypeError("A trusted provider gateway is required.");
 if(Boolean(artifactDriver)!==Boolean(artifactEnvelopeCrypto))throw new TypeError("Private artifact driver and envelope crypto must be supplied together.");
 if(!artifactDriver||!artifactEnvelopeCrypto)throw new Error("Private encrypted execution artifact storage is not configured.");
 if(!artifactCleanupQueue||typeof artifactCleanupQueue.enqueue!=="function")throw new Error("Durable execution artifact cleanup queue is not configured.");
 const loadContext=createApprovedExecutionContextLoader({pool,profileStore});
 const stageStore=new PostgresExecutionStageStore({pool});
 const failoverStore=new PostgresProviderFailoverStore({pool});
 const metadataStore=new PostgresExecutionArtifactMetadataStore({pool});
 const artifactStore=createEncryptedExecutionArtifactStore({
  driver:artifactDriver,envelopeCrypto:artifactEnvelopeCrypto,metadataStore,cleanupQueue:artifactCleanupQueue,maxBytes:maxArtifactBytes
 });
 const executeAttempt=createProviderStageExecutionAdapter({
  profileStore,gateway,artifactStore,stageStore,buildPrompt,selectBackupProfile
 });
 const reconcileProviderAssignments=probePreferred===null?null:createPreferredProviderRecoveryAdapter({
  profileStore,failoverStore,stageStore,probePreferred
 });
 const createOrchestrator=({queueStore,heartbeatIntervalMs=30000,leaseMs=120000}={})=>createBoundedWholeRunOrchestrator({
  stageStore,failoverStore,queueStore,loadContext,executeAttempt,reconcileProviderAssignments,heartbeatIntervalMs,leaseMs
 });
 return Object.freeze({loadContext,stageStore,failoverStore,metadataStore,artifactStore,executeAttempt,reconcileProviderAssignments,createOrchestrator,workerActivation:"disabled"});
}
