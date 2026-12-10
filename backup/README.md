# Design backups

Point-in-time copies of pages before a redesign. `.bak` is deliberate: the
extension keeps TypeScript and Next from compiling them.

- `2026-12-10-cabs-results-view.tsx.bak` — /cabs/results as it shipped before
  the three-column fare card redesign (commit 998bd20). Restore it over
  `src/app/(site)/cabs/results/results-view.tsx` to roll back.
