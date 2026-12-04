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

  it('simulates 100 free + 10 plus users cleanly with healthy margins and R2/KV split', () => {
    const sim = simulateScaleEconomics({
      freeUsers: 100,
      plusUsers: 10,
      proUsers: 0,
      archiveMonths: 12,
    });
    expect(sim.revenue.arrUsd).toBe(480);
    expect(sim.margins.netProfitAnnualUsd).toBeGreaterThan(350);
    expect(sim.margins.grossMarginPct).toBeGreaterThan(75);
    expect(sim.usage.r2ContentEstimatedBytes).toBeGreaterThan(0);
    expect(sim.usage.opsDbEstimatedBytes).toBeGreaterThan(0);
    expect(sim.usage.estKvReads30d).toBeGreaterThan(0);
    expect(sim.lineItems.some((i) => i.id === 'r2_storage')).toBe(true);
    expect(sim.lineItems.some((i) => i.id === 'kv_cache')).toBe(true);
    // Core DB metadata stays far smaller than gzipped R2 bodies
    expect(sim.usage.mainDbEstimatedBytes).toBeLessThan(sim.usage.r2ContentEstimatedBytes ?? 0);
  });

  it('caps simulated raw telemetry_events at the 7-day retention window while retaining rollups', () => {
    const yr1 = simulateScaleEconomics({
      freeUsers: 9_500,
      plusUsers: 400,
      proUsers: 100,
      archiveMonths: 12,
    });
    const yr5 = simulateScaleEconomics({
      freeUsers: 9_500,
      plusUsers: 400,
      proUsers: 100,
      archiveMonths: 60,
    });

    // Raw telemetry_events stay bounded to the 7-day rolling window regardless of archiveMonths
    expect(yr1.usage.telemetryEventsTotal).toBe(yr5.usage.telemetryEventsTotal);
    expect(yr1.usage.telemetryEventsTotal).toBeLessThan(yr1.usage.telemetryEvents30d);
    // Retained anonymous rollups still grow with archiveMonths, but stay far below unpruned raw size
    expect(yr5.usage.analyticsDbEstimatedBytes).toBeGreaterThan(yr1.usage.analyticsDbEstimatedBytes);
    const unprunedRawBytes = yr5.usage.telemetryEvents30d * 60 * 320;
    expect(yr5.usage.analyticsDbEstimatedBytes).toBeLessThan(unprunedRawBytes * 0.5);
  });

  it('computes KV edge cache overages when exceeding free allowances', () => {
    const gb = 1024 * 1024 * 1024;
    const report = buildAdminCostsReport({
      totalUsers: 2_000,
      freeUsers: 1_500,
      plusUsers: 400,
      proUsers: 100,
      activeUsers30d: 1_800,
      totalFeeds: 2_000,
      totalArticles: 500_000,
      articlesLast30d: 50_000,
      mainDbEstimatedBytes: 700 * 1024 * 1024,
      avgArticleDiskBytes: 1_200,
      userArticlesUpdated30d: 400_000,
      telemetryEventsTotal: 1_000_000,
      telemetryEvents30d: 200_000,
      analyticsDbEstimatedBytes: 300 * 1024 * 1024,
      kvEstimatedBytes: 3 * gb, // 2 GB over 1 GB included -> $1.00/mo
      estKvReads30d: 14_000_000, // 4M over 10M included -> $2.00/mo
      estKvWrites30d: 1_500_000, // 0.5M over 1M included -> $2.50/mo
      estWorkerRequests30d: 5_000_000,
      estD1Reads30d: 1_000_000_000,
      estD1Writes30d: 5_000_000,
    });

    const kvLine = report.lineItems.find((i) => i.id === 'kv_cache');
    expect(kvLine).toBeDefined();
    expect(kvLine?.monthlyUsd).toBe(5.5);
    expect(kvLine?.isOverage).toBe(true);
    expect(report.costs.cloudflareOverageMonthlyUsd).toBe(5.5);
  });

  it('factors partial and 100% comped user discounts into revenue, Stripe fees, and margins', () => {
    const base = {
      totalUsers: 5,
      freeUsers: 2,
      plusUsers: 2, // gross $96/yr
      proUsers: 1,  // gross $89/yr -> total gross $185/yr
      activeUsers30d: 5,
      totalFeeds: 80,
      totalArticles: 5_000,
      articlesLast30d: 1_000,
      mainDbEstimatedBytes: 50 * 1024 * 1024,
      avgArticleDiskBytes: 10_500,
      userArticlesUpdated30d: 500,
      telemetryEventsTotal: 1_000,
      telemetryEvents30d: 500,
      analyticsDbEstimatedBytes: 1024 * 1024,
      estWorkerRequests30d: 10_000,
      estD1Reads30d: 5_000_000,
      estD1Writes30d: 10_000,
    };

    // 1 Plus user 50% off (-$24/yr) + 1 Pro user 100% comped (-$89/yr) -> -$113/yr discount
    const discounted = buildAdminCostsReport({
      ...base,
      discountedPaidUsers: 2,
      compedPaidUsers: 1,
      annualDiscountUsd: 24 + 89,
    });

    expect(discounted.revenue.grossArrUsd).toBe(185);
    expect(discounted.revenue.arrUsd).toBe(72); // 1 full Plus ($48) + 1 half Plus ($24) + 1 comp Pro ($0)
    expect(discounted.revenue.mrrUsd).toBe(6);
    expect(discounted.revenue.discountAnnualUsd).toBe(113);
    expect(discounted.revenue.compedPaidUsers).toBe(1);
    // Billed invoices = 2 (the 2 Plus users; comped Pro incurs $0 Stripe fee):
    // (72 * 0.029 + 2 * 0.30) / 12 = (2.088 + 0.60) / 12 = 0.224 -> $0.22/mo
    expect(discounted.revenue.stripeMonthlyUsd).toBe(0.22);

    // All paid users 100% comped -> $0 revenue, $0 Stripe fees, null gross margin
    const allComped = buildAdminCostsReport({
      ...base,
      plusUsers: 1,
      proUsers: 0,
      discountedPaidUsers: 1,
      compedPaidUsers: 1,
      annualDiscountUsd: 48,
    });
    expect(allComped.revenue.arrUsd).toBe(0);
    expect(allComped.revenue.mrrUsd).toBe(0);
    expect(allComped.revenue.stripeMonthlyUsd).toBe(0);
    expect(allComped.margins.grossMarginPct).toBeNull();
  });
});
