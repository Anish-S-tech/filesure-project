# FileSure · A company’s story in 60 seconds

[Open the live report](https://filesure-project-eta.vercel.app/) · [View the supplied filings](public/filings.json) · [Explore the tests](tests/)

This interactive report turns 19 filings for Tarangini Packaging Private Limited into a financial timeline. A business owner can see how sales changed, whether the company made a profit and which numbers need checking. Each figure can be traced to its source.

The company and figures are fictional. This is an independent assessment prototype.

## Explore the report

1. **Overview** shows the latest results. In FY 2024–25, the company reported ₹11.25 crore in revenue and ₹1.02 crore in profit. That works out to ₹9.10 of profit for every ₹100 of sales.
2. **Numbers** lets you switch between charts and a table. Select FY 2023–24 to see why the report withholds the following year’s growth comparison.
3. **Year by year** shows the two director changes filed in FY 2020–21, even though no accounts were supplied for that year.
4. **Checks** explains the findings. Open S1239 to compare the reported figures with the original filing.

## Run locally

Use npm with Node.js 22.13 or later in the 22.x series, or Node.js 24 or later.

```sh
git clone https://github.com/Anish-S-tech/filesure-project.git
cd filesure-project
npm ci
npm run dev
```

Open the local URL printed by Vite, normally [http://localhost:3000](http://localhost:3000). The report reads a local JSON file in the browser. It needs no database, API key or AI service.

## How the report works

- [useCompanyReport](src/hooks/useCompanyReport.ts) loads the supplied file and manages loading and failure states.
- [processFilings](src/data/processFilings.ts) validates fields, normalizes dates and amounts, resolves competing records and detects anomalies. It keeps references to the original records.
- [deriveInsights](src/insights/deriveInsights.ts) calculates yearly metrics and builds the summary, timeline and milestones.
- [App](src/App.tsx) coordinates the React views, including the Recharts visualizations and filing inspector. The interface uses TypeScript, Vite and Tailwind CSS. Zod supports input validation.

### How conflicting or incomplete records are handled

The 19 source records yield 18 records after deduplication. Nine accounts filings cover eight of the nine financial years from FY 2016–17 through FY 2024–25.

- **Duplicate S1081.** The ID and normalized content match. Both copies remain available for inspection, but the figures count once.
- **Revision S1171.** The revised FY 2021–22 accounts supersede S1166. The earlier filing remains available for comparison.
- **Missing FY 2020–21 accounts.** A gap remains visible. The report neither fills it with zero nor calculates annual growth across it.
- **Loan chronology.** Repayment S1190 predates registration S1102. Matching lender and amount cannot establish that both filings refer to the same loan.
- **Unusual revenue and profit in S1239.** The report preserves ₹8.91 lakh in revenue and ₹77,000 in profit. Both figures may share a unit error. The margin carries a warning, and growth comparisons involving these figures are withheld.

### Financial rules

Amounts are normalized to integer paise before calculation. Margin uses unrounded profit divided by unrounded revenue, multiplied by 100. The displayed crore amounts are rounded, so dividing the two displayed values can give a slightly different result.

The outlier checks use a 20-fold threshold and look for nearby comparable years within two years. A possible unit mismatch is flagged when a common scale adjustment brings the figure within a factor of three of its comparators. These checks can flag genuine changes and miss smaller errors. They never replace reported amounts with estimates.

## Verify a change

```sh
npm run check
```

This runs ESLint, TypeScript, Prettier, Vitest and the production build in sequence. The local recovery run passed 370 tests across 13 files. The tests cover monetary precision, malformed input, duplicate and revised filings, source references, chart scaling and keyboard focus restoration.

Run `npm run preview` after building to inspect the production output. Check the final year label on a narrow screen, switch between charts and table, then open a filing and press Escape to verify focus returns to the trigger. Automated DOM tests alone cannot establish browser layout accuracy.

The production build reported a 909.73 kB JavaScript chunk (259.45 kB gzip). Vite issued a size warning. Loading chart code on demand is a potential performance improvement.

## AI development records

- [ChatGPT · Project review](ai-chats/chatgpt.md)
- [Claude Code · Data processing and initial implementation](ai-chats/03-claude-code.md)
- [Antigravity · Migration, debugging and visual review](ai-chats/04-antigravity.md)
- [Google AI Studio · Frontend development and refinement](ai-chats/ai-studio.md)

The ChatGPT export contains the six messages visible through the shared link. The individual records describe their scope and any omissions.
