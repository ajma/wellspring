import { describe, expect, it } from 'vitest';
import {
  buildAdminCostsReport,
  calculateMonthlyStripeFees,
  simulateScaleEconomics,
} from '../src/shared/costs';

describe('Admin resource cost & margin calculator', () => {
  it('calculates fixed Cloudflare + domain cost with zero overage when under free allowances', () => {
    const report = buildAdminCostsReport({
      totalUsers: 10,
      freeUsers: 8,
      plusUsers: 2,
      proUsers: 0,
      activeUsers30d: 8,
      totalFeeds: 120,
      totalArticles: 10_000,
      articlesLast30d: 2_500,
      mainDbEstimatedBytes: 120 * 1024 * 1024, // 120 MB
      avgArticleDiskBytes: 10_500,
      userArticlesUpdated30d: 3_000,
      telemetryEventsTotal: 4_000,
      telemetryEvents30d: 1_500,
      analyticsDbEstimatedBytes: 2 * 1024 * 1024, // 2 MB
      estWorkerRequests30d: 25_000,
      estD1Reads30d: 12_000_000,
      estD1Writes30d: 30_000,
    });

    expect(report.costs.cloudflareOverageMonthlyUsd).toBe(0);
    expect(report.costs.fixedMonthlyUsd).toBe(5.88);
    expect(report.revenue.arrUsd).toBe(96);
    expect(report.revenue.mrrUsd).toBe(8);
    expect(report.margins.netProfitMonthlyUsd).toBeGreaterThan(1.5);
    expect(report.costs.plusUsersToBreakEven).toBe(2);
  });

  it('computes D1 storage, write, read, and request overages accurately', () => {
    const gb = 1024 * 1024 * 1024;
    const report = buildAdminCostsReport({
      totalUsers: 500,
      freeUsers: 450,
      plusUsers: 40,
      proUsers: 10,
      activeUsers30d: 400,
      totalFeeds: 3_000,
      totalArticles: 800_000,
      articlesLast30d: 100_000,
      mainDbEstimatedBytes: 7 * gb, // 7 GB main
      avgArticleDiskBytes: 10_500,
      userArticlesUpdated30d: 200_000,
      telemetryEventsTotal: 1_000_000,
      telemetryEvents30d: 100_000,
      analyticsDbEstimatedBytes: 1 * gb, // 1 GB analytics -> 8 GB total (3 GB over 5 GB included = $2.25/mo)
      estWorkerRequests30d: 12_000_000, // 2M over 10M included = $0.60/mo
      estD1Reads30d: 35_000_000_000, // 10B over 25B included = $10.00/mo
      estD1Writes30d: 55_000_000, // 5M over 50M included = $5.00/mo
    });

    // 2.25 + 0.60 + 10.00 + 5.00 = 17.85
    expect(report.costs.cloudflareOverageMonthlyUsd).toBe(17.85);
    expect(report.lineItems.find((i) => i.id === 'd1_storage')?.monthlyUsd).toBe(2.25);
    expect(report.lineItems.find((i) => i.id === 'd1_writes')?.monthlyUsd).toBe(5);
    expect(report.lineItems.find((i) => i.id === 'd1_reads')?.monthlyUsd).toBe(10);
    expect(report.lineItems.find((i) => i.id === 'worker_requests')?.monthlyUsd).toBe(0.6);
  });

  it('computes annual Stripe fees amortized monthly', () => {
    // 10 Plus: 10 * (48 * 0.029 + 0.30) = $16.92/yr -> $1.41/mo
    expect(Math.round(calculateMonthlyStripeFees(10, 0) * 100) / 100).toBe(1.41);
  });

  it('simulates 100 free + 10 plus users cleanly with healthy margins', () => {
    const sim = simulateScaleEconomics({
      freeUsers: 100,
      plusUsers: 10,
      proUsers: 0,
      archiveMonths: 12,
    });
    expect(sim.revenue.arrUsd).toBe(480);
    expect(sim.margins.netProfitAnnualUsd).toBeGreaterThan(350);
    expect(sim.margins.grossMarginPct).toBeGreaterThan(75);
  });
});
