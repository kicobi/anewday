import { describe, expect, it } from 'vitest';
import {
  assertLighthouseReport,
  assertLighthouseReports,
} from '../../scripts/lighthouse-assertions.js';

const budgets = [
  {
    path: '/*',
    resourceSizes: [{ resourceType: 'script', budget: 80 }],
    resourceCounts: [{ resourceType: 'script', budget: 10 }],
  },
];
function report(size = 80 * 1024, count = 10) {
  return {
    categories: {
      performance: { score: 0.95 },
      accessibility: { score: 1 },
      'best-practices': { score: 1 },
      seo: { score: 1 },
    },
    audits: {
      'resource-summary': {
        details: { items: [{ resourceType: 'script', transferSize: size, requestCount: count }] },
      },
    },
  };
}
describe('Lighthouse release assertions', () => {
  it('accepts scores and resource usage exactly at their limits', () => {
    expect(() => assertLighthouseReport(report(), budgets)).not.toThrow();
  });
  it('rejects resource size and count overruns independently', () => {
    expect(() => assertLighthouseReport(report(80 * 1024 + 1), budgets)).toThrow('transferSize');
    expect(() => assertLighthouseReport(report(0, 11), budgets)).toThrow('requestCount');
  });
  it('rejects a failed quality category even when resource budgets pass', () => {
    const result = report();
    result.categories.accessibility.score = 0.99;
    expect(() => assertLighthouseReport(result, budgets)).toThrow('accessibility');
  });
  it('fails closed when Lighthouse omits measurements or reports a runtime error', () => {
    expect(() => assertLighthouseReport({ ...report(), audits: {} }, budgets)).toThrow('missing');
    expect(() => assertLighthouseReport({ ...report(), categories: {} }, budgets)).toThrow('score');
    expect(() =>
      assertLighthouseReport(
        { ...report(), runtimeError: { message: 'Navigation failed' } },
        budgets
      )
    ).toThrow('Navigation failed');
  });
});

describe('Lighthouse repeated measurements', () => {
  function reports(scores) {
    return scores.map((score) => {
      const result = report();
      result.categories.performance.score = score;
      return result;
    });
  }
  it('uses the median without changing input order', () => {
    const runs = reports([0.96, 0.8, 1, 0.95, 0.9]);
    expect(assertLighthouseReports(runs, budgets)).toBe(runs[3]);
    expect(runs.map((run) => run.categories.performance.score)).toEqual([0.96, 0.8, 1, 0.95, 0.9]);
  });
  it('does not accept a fast outlier when the median fails', () => {
    expect(() => assertLighthouseReports(reports([1, 0.94, 0.93, 0.92, 0.91]), budgets)).toThrow(
      'performance'
    );
  });
  it('enforces quality and resource gates even on a discarded timing outlier', () => {
    const runs = reports([0.8, 1, 1, 1, 1]);
    runs[0].categories.accessibility.score = 0.99;
    expect(() => assertLighthouseReports(runs, budgets)).toThrow('accessibility');
    runs[0].categories.accessibility.score = 1;
    runs[0].audits['resource-summary'].details.items[0].transferSize++;
    expect(() => assertLighthouseReports(runs, budgets)).toThrow('transferSize');
  });
  it.each([undefined, null, NaN, -1, 1.1])('rejects invalid scores (%s) in any sample', (score) => {
    expect(() => assertLighthouseReports(reports([score, 1, 1, 1, 1]), budgets)).toThrow('score');
  });
  it('requires all five measurements and rejects navigation errors', () => {
    expect(() => assertLighthouseReports(reports([1, 1, 1, 1]), budgets)).toThrow('Expected 5');
    const runs = reports([1, 1, 1, 1, 1]);
    runs[4].runtimeError = { message: 'Navigation failed' };
    expect(() => assertLighthouseReports(runs, budgets)).toThrow('Navigation failed');
  });
});
