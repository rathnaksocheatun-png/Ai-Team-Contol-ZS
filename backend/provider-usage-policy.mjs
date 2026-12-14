const MODES = Object.freeze({ free: "free_tier", paid: "paid" });

export class ProviderSelectionError extends Error {
  constructor(code) { super("Provider selection rejected (" + code + ")."); this.name = "ProviderSelectionError"; this.code = code; }
}

export function selectProviderForMode({ mode, profileId, profiles }) {
  if (!Object.hasOwn(MODES, mode)) throw new TypeError("Usage mode must be free or paid.");
  if (!Array.isArray(profiles)) throw new TypeError("Provider profiles are required.");
  const profile = profiles.find(item => item.id === profileId);
  if (!profile) throw new ProviderSelectionError("profile_not_found");
  if (profile.enabled !== true || profile.status !== "ready") throw new ProviderSelectionError("provider_not_ready");
  if ((profile.billingMode ?? "unknown") !== MODES[mode]) throw new ProviderSelectionError("billing_mode_mismatch");
  return profile;
}

export function listManualProviderAlternatives({ mode, profiles, failedProfileId }) {
  if (!Object.hasOwn(MODES, mode) || !Array.isArray(profiles)) return [];
  return profiles
    .filter(profile => profile.id !== failedProfileId && profile.enabled === true &&
      profile.status === "ready" && profile.billingMode === MODES[mode])
    .map(profile => Object.freeze({
      profileId: profile.id,
      providerId: profile.providerId,
      model: profile.model,
      billingMode: profile.billingMode
    }));
}

export function createManualSwitchNotice({ error, mode, profiles, failedProfileId }) {
  if (!error || !["rate_limited", "quota_exceeded", "provider_unavailable", "authentication"].includes(error.category)) return null;
  return Object.freeze({
    error: error.category === "rate_limited" || error.category === "quota_exceeded"
      ? "provider_limit_reached" : "provider_unavailable",
    manualSelectionRequired: true,
    automaticFallback: false,
    alternatives: Object.freeze(listManualProviderAlternatives({ mode, profiles, failedProfileId }))
  });
}


const TEMPORARY_LIMIT_ERRORS = new Set(["rate_limited", "quota_exceeded"]);

export function isTemporaryProviderLimit(error) {
  return TEMPORARY_LIMIT_ERRORS.has(error?.category);
}

/**
 * Selects a deterministic, same-billing-mode backup for a temporary provider
 * limit. This is a pure policy helper; persistence, locking, checkpoints and
 * audit events must be handled by the execution runtime before activation.
 */
export function selectAutomaticFailoverProfile({
  mode, profiles, failedProfileId, excludedProviderIds = []
}) {
  if (!Object.hasOwn(MODES, mode)) throw new TypeError("Usage mode must be free or paid.");
  if (!Array.isArray(profiles) || !Array.isArray(excludedProviderIds)) {
    throw new TypeError("Provider profiles and excluded providers are required.");
  }
  const failed = profiles.find(profile => profile.id === failedProfileId);
  if (!failed) throw new ProviderSelectionError("profile_not_found");
  const billingMode = MODES[mode];
  const excluded = new Set([...excludedProviderIds, failed.providerId]);
  const candidate = profiles
    .filter(profile => profile.id !== failedProfileId &&
      profile.enabled === true && profile.status === "ready" &&
      profile.billingMode === billingMode &&
      typeof profile.providerId === "string" && !excluded.has(profile.providerId))
    .sort((a, b) => a.providerId.localeCompare(b.providerId) || a.id.localeCompare(b.id))[0];
  if (!candidate) return null;
  return Object.freeze({
    profileId: candidate.id,
    providerId: candidate.providerId,
    model: candidate.model,
    billingMode: candidate.billingMode
  });
}
