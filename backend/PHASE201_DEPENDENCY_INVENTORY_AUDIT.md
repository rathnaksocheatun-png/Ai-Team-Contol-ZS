# Phase 201 — Dependency Inventory and CI Coverage Audit

## Scope

Audit the repository tree and the dependency-related CI configuration at the Phase 200 reviewed commit. This is a read-only inventory and documentation change; it does not install packages, modify dependency manifests, or change runtime behavior.

## Repository inventory

The reviewed Git tree contains one package manifest:

- `backend/package.json`

Its declared runtime metadata is:

- Package: `ai-team-control-center-backend`
- Node.js engine: `>=20`
- Module type: ESM
- Scripts: `start` and `test`
- Declared `dependencies`: none
- Declared `devDependencies`: none

The reviewed tree contains no npm lockfile (`package-lock.json` or `npm-shrinkwrap.json`) and no other recognized package/dependency manifest or lockfile for the inspected project.

## CI dependency behavior

The PostgreSQL integration job in `.github/workflows/backend-tests.yml` installs the PostgreSQL Node.js client using:

```sh
npm install --no-save --no-package-lock pg@8.16.3
```

This pins the direct package version in the workflow command, but deliberately does not record a dependency in the package manifest or create a lockfile. Transitive dependency resolution is therefore not captured by a committed npm lockfile.

## Dependency Review interpretation

The Phase 200 Dependency Review check passed. The earlier Phase 196 output reported `Scanned Files: None`. Dependency Review is a pull-request dependency-change review, not a complete software bill of materials or a general audit of every installed package.

For a documentation-only pull request with no dependency manifest or lockfile changes, a successful check does not demonstrate that the repository's installed dependency graph was inventoried. The passing result should be interpreted narrowly: the action completed successfully for the pull request it evaluated.

## Recommended follow-up controls

Before treating dependency coverage as a release gate:

1. Decide whether `pg` is a test dependency that should be declared in `backend/package.json`.
2. If adopted, commit a lockfile and use deterministic installation (for example, `npm ci`) in CI rather than an untracked, no-lockfile install.
3. Add an explicit dependency audit/SBOM workflow that runs against the committed manifest and lockfile, and verify its output contains the expected package inventory.
4. Keep Dependency Review for pull-request dependency changes; do not treat it as a substitute for the inventory/audit workflow.
5. Review tool output and transitive dependencies before enabling any production execution path.

These are recommendations only. This phase does not add dependencies, generate a lockfile, run a live provider write, change production state, or enable workers/schedulers.

## Safety and release status

- No PR was merged.
- No deployment or production database migration was performed.
- No GitHub provider write execution, worker, or scheduler was enabled.
- PR #49 remains the parent review in the sequential draft chain; this phase is based on its reviewed head commit.
- CI success is evidence for tested checks only, not production readiness.

## Conclusion

The repository currently has a minimal backend manifest with no declared dependencies and no committed npm lockfile. CI installs `pg@8.16.3` transiently for PostgreSQL integration tests. Dependency Review passing on a documentation-only PR does not establish full dependency inventory coverage. A committed lockfile and a separate manifest-driven audit/SBOM gate are recommended before release readiness is considered.
