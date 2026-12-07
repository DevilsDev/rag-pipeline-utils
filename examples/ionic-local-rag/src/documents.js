/**
 * The documents the app answers from. They ship inside the app, so it works
 * in airplane mode: replace them with your own Markdown, or load files from
 * the device at startup and pass them to createIndex() the same way.
 */
export const documents = [
  {
    id: "leave.md",
    markdown: `# Leave

## Vacation

Full-time employees receive twenty days of paid vacation per year.
Part-time employees receive vacation in proportion to their hours.
Unused days carry over until the end of March, then expire.

## Sick leave

Employees get ten paid sick days per year. A doctor's note is needed for absences longer than three days.
`,
  },
  {
    id: "remote-work.md",
    markdown: `# Remote work

Employees may work remotely up to three days a week with manager approval.
Core hours are 10:00 to 15:00, when everyone must be reachable.

## Working abroad

Working from another country is allowed for up to four weeks a year, only if HR approves the destination in advance.
`,
  },
  {
    id: "expenses.md",
    markdown: `# Expenses

Submit receipts within thirty days of the purchase.
Meals while travelling are reimbursed up to fifty dollars per day.
Alcohol is not reimbursed.

## Equipment

Each employee can claim up to 300 dollars per year for home office equipment, if their manager signs the claim.
`,
  },
];
