// Lighthouse 13 no longer emits the performance-budget audit. Enforce the
// existing budgets against its resource summary instead.
export function assertLighthouseReport(report, budgets) {
  validateReport(report, budgets, 0.95);
}

export const LIGHTHOUSE_RUN_COUNT = 5;

// Every run must satisfy the non-performance gates. Only the timing-sensitive
// performance score uses a median, so one fast outlier cannot mask a regression.
export function assertLighthouseReports(reports, budgets) {
  if (reports.length !== LIGHTHOUSE_RUN_COUNT) {
    throw new Error(`Expected ${LIGHTHOUSE_RUN_COUNT} Lighthouse reports.`);
  }
  for (const report of reports) validateReport(report, budgets, 0);
  const median = [...reports].sort(
    (a, b) => a.categories.performance.score - b.categories.performance.score
  )[Math.floor(LIGHTHOUSE_RUN_COUNT / 2)];
  assertLighthouseReport(median, budgets);
  return median;
}

function validateReport(report, budgets, performanceMinimum) {
  if (report.runtimeError) throw new Error(report.runtimeError.message);
  for (const [category, minimum] of Object.entries({
    performance: performanceMinimum,
    accessibility: 1,
    'best-practices': 1,
    seo: 1,
  })) {
    const score = report.categories?.[category]?.score;
    if (!Number.isFinite(score) || score < minimum || score > 1) {
      throw new Error(`Lighthouse ${category} score ${String(score)} is below ${minimum}.`);
    }
  }
  if (budgets.length !== 1 || budgets[0].path !== '/*') {
    throw new Error('Expected one site-wide Lighthouse resource budget.');
  }
  const resources = report.audits?.['resource-summary']?.details?.items;
  if (!Array.isArray(resources)) throw new Error('Lighthouse resource summary is missing.');
  for (const [kind, field, multiplier] of [
    ['resourceSizes', 'transferSize', 1024],
    ['resourceCounts', 'requestCount', 1],
  ]) {
    for (const { resourceType, budget } of budgets[0][kind] ?? []) {
      const value = resources.find((entry) => entry.resourceType === resourceType)?.[field];
      if (
        !Number.isFinite(budget) ||
        budget < 0 ||
        !Number.isFinite(value) ||
        value < 0 ||
        value > budget * multiplier
      ) {
        throw new Error(
          `Lighthouse ${resourceType} ${field} ${String(value)} exceeds budget ${budget * multiplier} or is missing.`
        );
      }
    }
  }
}
