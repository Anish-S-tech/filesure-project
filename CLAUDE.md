# FileSure project guide

Build a single responsive page that helps a business owner understand a fictional company's filings in one minute. Show the year-by-year story, revenue and profit, and how we handled unreliable records. FileSure is the product brand. Read the company name and financial facts from the supplied JSON.

## Working agreement

- Work on the requested phase only. Inspect existing files and Git status before editing. Preserve unrelated changes, project instructions, skills, wireframes and source data. Never scaffold destructively over a populated directory.
- Use the repository's existing package manager and lockfile. Default to npm for a new project. Keep the app frontend-only. Avoid extra dependencies, backend services, external AI calls and global state libraries.
- Finish each phase with changed files, decisions, commands and actual results, remaining risks and a short manual verification step. Distinguish passed, failed and unrun checks. Stop for review before the next phase. Do not commit, push or deploy unless asked.
- Keep this guide stable. Record approved changes to project decisions here. Keep temporary progress in the phase report.

## Architecture

React, strict TypeScript, Vite, Tailwind CSS, Recharts and Zod. Use Vitest, React Testing Library and jsdom for tests, ESLint and Prettier for quality checks. Use compatible versions and consult version-specific documentation when needed.

Create files when they have a purpose. Follow this division of responsibility.

- `public/filings.json` holds the original fictional dataset. Fetch it at runtime, respecting the Vite base path. Keep raw text and records available for inspection.
- `src/data/` handles schemas, per-field recovery, normalization, duplicate and revision resolution, anomaly detection and pipeline orchestration.
- `src/insights/` derives financial metrics, timeline events and evidence-based narrative using pure TypeScript.
- `src/types/report.ts` defines shared contracts. Separate raw input, validated values and derived output. Use `src/utils/` for currency and date helpers.
- `src/hooks/useCompanyReport.ts` handles loading, errors and the processed report. Process once per input change. Keep report data separate from interaction state.
- `src/App.tsx` coordinates shared selections. Components in `src/components/` present the same report. Keep financial calculations out of JSX.
- `tests/` holds regression tests and fixtures. Generate large test inputs in memory.

## Data rules

1. Preserve reported facts. Track each record by original array position plus filing ID when available. Every metric, claim and warning must lead back to its source fields, transformation and calculation. For missing periods, cite the coverage and neighboring records. Preserve superseded and duplicate records for audit.
2. Treat input as unknown. Handle fetch failure, invalid JSON, malformed root, empty arrays and no usable records distinctly. Validate each record independently and recover usable fields. A missing profit must not discard valid revenue. Preserve unknown forms without guessing their meaning.
3. Strictly validate ISO dates and DD/MM/YYYY dates. Use financial_year for accounts and returns. Group undated-by-FY events by filing date using April–March, clearly labeled as a convention. A null financial year is expected for many events. Filing dates alone do not establish effective dates. During normalization preserve null event years without an issue and leave timeline-year derivation to Phase 4. Flag accounts and annual returns without a valid financial year, keep them visible and exclude them from period-dependent analysis.
4. Normalize recognized rupees, lakhs and crores using factors 1, 100000 and 10000000. Accept singular and plural unit names, ignoring case and outer spaces. Accept JSON numbers and plain decimal strings such as "402.9". Reject strings with separators, spaces, symbols, plus signs, exponents or leading zeros. Use exact decimal conversion to safe integer paise. Accept an amount only when it is a whole number of paise in its unit (up to 2 decimal places for rupees, 7 for lakhs, 9 for crores) within ±Number.MAX_SAFE_INTEGER paise. Refuse a JSON number when a neighboring paise amount would parse to the same number. Reject unsupported precision, unsafe ranges and unknown units for affected calculations. Round only for display. Never substitute zero for missing data.
5. Compare normalized records before deduplication. A repeated ID alone is insufficient. Keep conflicting versions visible and withhold unresolved figures. Prefer an unambiguous explicit revision for the same period and retain the original.
6. Preserve missing years as gaps. Flag suspected unit errors using documented, testable rules. Compare revenue and profit separately with the nearest same-sign, non-zero figures up to 2 years away. Flag a figure at least 20 times below or above both neighbors, or its only neighbor when a unit mix-up also fits, meaning another unit lands it within 3 times of every neighbor. Treat single-neighbor flags as low confidence. Keep these thresholds configurable. Judge single-neighbor years after setting aside outlying middle years. Do not flag a profit that moves alone unless it exceeds revenue or revenue cannot be compared and a unit mix-up fits both neighbors. Show reported values. Withhold each flagged field's own growth comparisons. Withhold that year's margin too, unless revenue and profit are both flagged and share the same suspected unit mix-up; then show the margin with a clear warning. Never infer a corrected unit, a loan balance, a cause for a loss or the exact timing of an unobserved recovery.
7. Use comparable consecutive years for annual growth. Require positive prior revenue for revenue growth and two positive profits for percentage profit growth. Describe loss transitions in words. Profit margin requires positive revenue and valid same-year profit. Label the reporting period for every KPI. Preserve negative revenue as reported, flag it for verification and exclude that year from revenue growth and margin calculations. It does not affect profit growth, which depends only on valid profits. Negative profit is valid.
8. Index with maps and sets, sort once and bound gap expansion. Avoid rescanning raw records on interaction. Test long strings, large arrays, extreme year ranges and malformed records. Never render raw input as HTML.

## Regression checks for the supplied fixture only

Never hardcode these facts into application logic. Verify them in tests.

- 19 raw records, 18 distinct IDs, eight selected accounts across nine financial years from FY 2016–17 through FY 2024–25.
- S1081 appears twice with equivalent dates. Count it once. FY 2020–21 has no accounts, although two director changes were filed in that period.
- S1171 revises S1166 for FY 2021–22. Use ₹412.9 lakh revenue and ₹29.8 lakh profit.
- S1190 predates S1102. Same lender and amount do not prove a shared loan identity.
- S1239 reports ₹8.91 lakh revenue and ₹0.77 lakh profit. Flag for verification and withhold both adjacent growth comparisons.
- FY 2024–25 reports ₹11.246 crore revenue and ₹1.023 crore profit. Display ₹11.25 Cr, ₹1.02 Cr and 9.10% margin.

## Approved experience

- FileSure header, concise business summary with dated KPIs, aligned revenue and profit charts, interactive timeline, then data quality and sources. Disclose that the company and figures are fictional. Surface important warnings beside affected figures.
- Use explicit labels such as FY 2021–22. On mobile reduce tick density and retain full accessible labels. Break lines at gaps and around suspect points. Show a zero baseline, negative profits, revised figures and a table alternative.
- Give each year a short generated headline of three to seven words that states its most important supported fact. Put figures and caveats in expandable detail. Show capital raised, director changes and revised accounts as secondary milestone labels, ahead of incorporation and loan labels.
- Keep every year's headline visible. Desktop uses a year list beside selected details. Mobile expands details inline. Selecting a chart year opens its timeline entry. Link warnings to explanations and claims to original filings.
- Follow supplied wireframes where available. The FileSure header, full FY labels and KPI period override older mockups. Use DM Sans headings, Inter body, tabular figures, warm white #FAFBF9, navy #142B37, teal #006E61, mint #EFF8F4, amber #965300 and loss red #BD4741.
- Use an 8px spacing scale, 1060px content width, subtle transitions and reduced-motion support. Support keyboard, touch, visible focus, long text and non-color cues. Check 320, 390, 768, 1280 and 1440px widths.

## Phases and review gates

1. Scaffold and verify tooling only. See the phase prompt for acceptance criteria.
2. Define contracts, validation, recovery and normalization.
3. Resolve duplicates and revisions, then detect anomalies.
4. Derive metrics, timeline and narrative.
5. Review the full pipeline against fixture and adversarial tests before UI work.
6. Implement design tokens, FileSure header and overview.
7. Add linked financial charts and accessible table.
8. Build the responsive timeline and synchronization.
9. Add quality explanations and original-source inspection.
10. Verify responsiveness, accessibility, performance and README instructions.

Add focused tests with each phase. Use the local data-audit and review-filesure skills when requested and available. Use Playwright for browser verification once UI exists. The app and automated checks must work without Claude or MCP.

Expected npm scripts are dev, lint, typecheck, format:check, test, build and check. Run tests once without watch mode. The combined check must fail on a failed lint, type check, formatting check, test or build. Exclude raw fixtures and generated output from automatic formatting.
