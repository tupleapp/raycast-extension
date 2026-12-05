# Publishing workflow

`tupleapp/raycast-extension` `main` is the source for `raycast/extensions/extensions/tuple`; merging locally records intent to publish. Run `node scripts/release-sync.cjs` (`check --validate`, `compare`, `stage`, `sync-from-upstream`) for validation, staging, parity, and repository-only boundaries.

1. Inspect open PRs in both repos and reconcile upstream fixes into `main` before starting a release.
2. Merge the release PR into remote `main` before opening or updating the upstream PR.
3. Cross-link the local PR, upstream PR, and Linear issue with the submitted local SHA; distinguish submitted, merged upstream, and published.
4. Merge upstream review changes into `main` before updating the upstream PR, and sync direct maintainer commits back to `main`.
5. Close the Linear issue with the Store publication link only after publication is confirmed, final files are synced to `main` and compared against the upstream merge commit, and local release PRs are merged; while pending, keep it open with the upstream link and next step.
