import { TELEMETRY_RAW_RETENTION_DAYS } from './telemetry';

export const CLOUDFLARE_RATES = {
  workersPaidBaseMonthly: 5.0,
  domainMonthly: 10.5 / 12, // ~$10.50/yr Cloudflare Registrar .com
  includedRequestsPerMonth: 10_000_000,
  overagePerMillionRequests: 0.3,
  includedD1ReadsPerMonth: 25_000_000_000,
  overagePerMillionD1Reads: 0.001,
  includedD1WritesPerMonth: 50_000_000,
  overagePerMillionD1Writes: 1.0,
  includedD1StorageGb: 5.0,
  overagePerGbMonthStorage: 0.75,
  d1PerDatabaseHardCapGb: 10.0,
  includedR2StorageGb: 10.0,
  overagePerGbMonthR2Storage: 0.015,
  includedR2ClassAPerMonth: 1_000_000,
  overagePerMillionR2ClassA: 4.5,
  includedR2ClassBPerMonth: 10_000_000,
  overagePerMillionR2ClassB: 0.36,
  includedKvStorageGb: 1.0,
  overagePerGbMonthKvStorage: 0.5,
  includedKvReadsPerMonth: 10_000_000,
  overagePerMillionKvReads: 0.5,
  includedKvWritesPerMonth: 1_000_000,
  overagePerMillionKvWrites: 5.0,
  plusAnnualPrice: 48.0,
  proAnnualPrice: 89.0,
  stripePercent: 0.029,
  stripeFixedPerInvoice: 0.3,
} as const;

export interface ResourceUsageSnapshot {
  // Users
  totalUsers: number;
  freeUsers: number;
  plusUsers: number;
  proUsers: number;
  activeUsers30d: number;
  // Optional per-user discounts across paid plans (Plus + Pro)
  discountedPaidUsers?: number;
  compedPaidUsers?: number; // 100% off -> $0 charge & $0 Stripe fee
  annualDiscountUsd?: number;
  // Core DB (wellspring-core)
  totalFeeds: number;
  totalArticles: number;
  articlesLast30d: number;
  mainDbEstimatedBytes: number;
  avgArticleDiskBytes: number;
  userArticlesUpdated30d: number;
  // Analytics DB (wellspring-analytics)
  telemetryEventsTotal: number;
  telemetryEvents30d: number;
  analyticsDbEstimatedBytes: number;
  // Ops DB (wellspring-ops), R2 Content Bucket (wellspring-content), & KV Cache (wellspring-cache)
  opsDbEstimatedBytes?: number;
  r2ContentEstimatedBytes?: number;
  avgArticleR2Bytes?: number;
  estR2ClassAOps30d?: number;
  estR2ClassBOps30d?: number;
  kvEstimatedBytes?: number;
  estKvReads30d?: number;
  estKvWrites30d?: number;
  // Estimated monthly traffic / DB ops
  estWorkerRequests30d: number;
  estD1Reads30d: number;
  estD1Writes30d: number;
}

export interface CostLineItem {
  id: string;
  label: string;
  category: 'fixed' | 'cloudflare' | 'payments';
  usageLabel: string;
  allowanceLabel: string;
  monthlyUsd: number;
  annualUsd: number;
  isOverage: boolean;
}

export interface QuotaMeter {
  id: string;
  label: string;
  used: number;
  limit: number;
  unit: string;
  pct: number;
  severity: 'ok' | 'warn' | 'danger';
  note: string;
}

export interface AdminCostsReport {
  generatedAt: number;
  usage: ResourceUsageSnapshot;
  revenue: {
    mrrUsd: number;
    arrUsd: number;
    grossMrrUsd: number;
    grossArrUsd: number;
    discountMonthlyUsd: number;
    discountAnnualUsd: number;
    discountedPaidUsers: number;
    compedPaidUsers: number;
    stripeMonthlyUsd: number;
    netRevenueMonthlyUsd: number;
  };
  costs: {
    fixedMonthlyUsd: number;
    cloudflareOverageMonthlyUsd: number;
    stripeMonthlyUsd: number;
    totalMonthlyUsd: number;
    totalAnnualUsd: number;
    costPerUserMonthlyUsd: number;
    plusUsersToBreakEven: number;
  };
  margins: {
    netProfitMonthlyUsd: number;
    netProfitAnnualUsd: number;
    grossMarginPct: number | null; // null when revenue is $0
  };
  lineItems: CostLineItem[];
  quotas: QuotaMeter[];
}

export function roundUsd(value: number): number {
  return Math.round(value * 100) / 100;
}

export function calculateMonthlyStripeFees(plusUsers: number, proUsers: number): number {
  const plusAnnualFee =
    plusUsers * (CLOUDFLARE_RATES.plusAnnualPrice * CLOUDFLARE_RATES.stripePercent + CLOUDFLARE_RATES.stripeFixedPerInvoice);
  const proAnnualFee =
    proUsers * (CLOUDFLARE_RATES.proAnnualPrice * CLOUDFLARE_RATES.stripePercent + CLOUDFLARE_RATES.stripeFixedPerInvoice);
  return (plusAnnualFee + proAnnualFee) / 12;
}

function quotaSeverity(pct: number): 'ok' | 'warn' | 'danger' {
  if (pct >= 85) return 'danger';
  if (pct >= 65) return 'warn';
  return 'ok';
}

export function buildAdminCostsReport(
  usage: ResourceUsageSnapshot,
  generatedAt = Date.now()
): AdminCostsReport {
  const bytesPerGb = 1024 * 1024 * 1024;
  const mainDbGb = usage.mainDbEstimatedBytes / bytesPerGb;
  const analyticsDbGb = usage.analyticsDbEstimatedBytes / bytesPerGb;
  const opsDbGb = (usage.opsDbEstimatedBytes ?? 0) / bytesPerGb;
  const totalStorageGb = mainDbGb + analyticsDbGb + opsDbGb;
  const r2StorageGb = (usage.r2ContentEstimatedBytes ?? 0) / bytesPerGb;

  const storageOverageGb = Math.max(0, totalStorageGb - CLOUDFLARE_RATES.includedD1StorageGb);
  const storageOverageMonthly = storageOverageGb * CLOUDFLARE_RATES.overagePerGbMonthStorage;

  const r2StorageOverageGb = Math.max(0, r2StorageGb - CLOUDFLARE_RATES.includedR2StorageGb);
  const r2StorageOverageMonthly = r2StorageOverageGb * CLOUDFLARE_RATES.overagePerGbMonthR2Storage;
  const r2ClassAOps = usage.estR2ClassAOps30d ?? 0;
  const r2ClassBOps = usage.estR2ClassBOps30d ?? 0;
  const r2OpsOverageMonthly =
    Math.max(0, (r2ClassAOps - CLOUDFLARE_RATES.includedR2ClassAPerMonth) / 1_000_000) *
      CLOUDFLARE_RATES.overagePerMillionR2ClassA +
    Math.max(0, (r2ClassBOps - CLOUDFLARE_RATES.includedR2ClassBPerMonth) / 1_000_000) *
      CLOUDFLARE_RATES.overagePerMillionR2ClassB;
  const r2TotalMonthly = r2StorageOverageMonthly + r2OpsOverageMonthly;

  const kvStorageGb = (usage.kvEstimatedBytes ?? 0) / bytesPerGb;
  const kvReads = usage.estKvReads30d ?? 0;
  const kvWrites = usage.estKvWrites30d ?? 0;
  const kvStorageOverageMonthly =
    Math.max(0, kvStorageGb - CLOUDFLARE_RATES.includedKvStorageGb) *
    CLOUDFLARE_RATES.overagePerGbMonthKvStorage;
  const kvOpsOverageMonthly =
    Math.max(0, (kvReads - CLOUDFLARE_RATES.includedKvReadsPerMonth) / 1_000_000) *
      CLOUDFLARE_RATES.overagePerMillionKvReads +
    Math.max(0, (kvWrites - CLOUDFLARE_RATES.includedKvWritesPerMonth) / 1_000_000) *
      CLOUDFLARE_RATES.overagePerMillionKvWrites;
  const kvTotalMonthly = kvStorageOverageMonthly + kvOpsOverageMonthly;

  const writesOverageM = Math.max(
    0,
    (usage.estD1Writes30d - CLOUDFLARE_RATES.includedD1WritesPerMonth) / 1_000_000
  );
  const writesOverageMonthly = writesOverageM * CLOUDFLARE_RATES.overagePerMillionD1Writes;

  const readsOverageM = Math.max(
    0,
    (usage.estD1Reads30d - CLOUDFLARE_RATES.includedD1ReadsPerMonth) / 1_000_000
  );
  const readsOverageMonthly = readsOverageM * CLOUDFLARE_RATES.overagePerMillionD1Reads;

  const reqsOverageM = Math.max(
    0,
    (usage.estWorkerRequests30d - CLOUDFLARE_RATES.includedRequestsPerMonth) / 1_000_000
  );
  const reqsOverageMonthly = reqsOverageM * CLOUDFLARE_RATES.overagePerMillionRequests;

  const grossArrUsd =
    usage.plusUsers * CLOUDFLARE_RATES.plusAnnualPrice +
    usage.proUsers * CLOUDFLARE_RATES.proAnnualPrice;
  const grossMrrUsd = grossArrUsd / 12;
  const discountAnnualUsd = Math.min(grossArrUsd, Math.max(0, usage.annualDiscountUsd ?? 0));
  const discountMonthlyUsd = discountAnnualUsd / 12;
  const discountedPaidUsers = Math.max(0, Math.floor(usage.discountedPaidUsers ?? 0));
  const compedPaidUsers = Math.min(
    usage.plusUsers + usage.proUsers,
    Math.max(0, Math.floor(usage.compedPaidUsers ?? 0))
  );

  const arrUsd = Math.max(0, grossArrUsd - discountAnnualUsd);
  const mrrUsd = arrUsd / 12;

  // Billed annual invoices = paid subscribers minus 100%-comped accounts ($0 invoices incur $0 Stripe fee)
  const billedAnnualInvoices = Math.max(0, usage.plusUsers + usage.proUsers - compedPaidUsers);
  const stripeMonthly =
    arrUsd > 0
      ? (arrUsd * CLOUDFLARE_RATES.stripePercent +
          billedAnnualInvoices * CLOUDFLARE_RATES.stripeFixedPerInvoice) /
        12
      : 0;

  const fixedMonthly = CLOUDFLARE_RATES.workersPaidBaseMonthly + CLOUDFLARE_RATES.domainMonthly;
  const cloudflareOverageMonthly =
    storageOverageMonthly +
    r2TotalMonthly +
    kvTotalMonthly +
    writesOverageMonthly +
    readsOverageMonthly +
    reqsOverageMonthly;
  const totalMonthly = fixedMonthly + cloudflareOverageMonthly + stripeMonthly;
  const totalAnnual = totalMonthly * 12;

  const netProfitMonthly = mrrUsd - totalMonthly;
  const grossMarginPct = mrrUsd > 0 ? Math.round((netProfitMonthly / mrrUsd) * 1000) / 10 : null;
  const costPerUserMonthly = usage.totalUsers > 0 ? totalMonthly / usage.totalUsers : totalMonthly;

  const netPlusAnnual =
    CLOUDFLARE_RATES.plusAnnualPrice -
    (CLOUDFLARE_RATES.plusAnnualPrice * CLOUDFLARE_RATES.stripePercent + CLOUDFLARE_RATES.stripeFixedPerInvoice);
  const nonStripeAnnualCost = (fixedMonthly + cloudflareOverageMonthly) * 12;
  const plusUsersToBreakEven = Math.max(1, Math.ceil(nonStripeAnnualCost / netPlusAnnual));

  const formatGb = (gb: number) =>
    gb < 0.1 ? `${(gb * 1024).toFixed(1)} MB` : `${gb.toFixed(2)} GB`;
  const formatCount = (n: number) => {
    if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
    return `${Math.round(n)}`;
  };

  const lineItems: CostLineItem[] = [
    {
      id: 'workers_paid',
      label: 'Cloudflare Workers Paid',
      category: 'fixed',
      usageLabel: 'Base subscription',
      allowanceLabel: '10M reqs · 5 GB D1 · 10 GB R2 · 1 GB KV',
      monthlyUsd: roundUsd(CLOUDFLARE_RATES.workersPaidBaseMonthly),
      annualUsd: roundUsd(CLOUDFLARE_RATES.workersPaidBaseMonthly * 12),
      isOverage: false,
    },
    {
      id: 'domain',
      label: 'Domain Registration (.com)',
      category: 'fixed',
      usageLabel: '1 domain',
      allowanceLabel: 'Cloudflare Registrar at-cost (~$10.50/yr)',
      monthlyUsd: roundUsd(CLOUDFLARE_RATES.domainMonthly),
      annualUsd: roundUsd(CLOUDFLARE_RATES.domainMonthly * 12),
      isOverage: false,
    },
    {
      id: 'd1_storage',
      label: 'D1 Database Storage (Core + Analytics + Ops)',
      category: 'cloudflare',
      usageLabel: `${formatGb(totalStorageGb)} (${formatGb(mainDbGb)} + ${formatGb(analyticsDbGb)}${opsDbGb > 0 ? ` + ${formatGb(opsDbGb)}` : ''})`,
      allowanceLabel: '5.00 GB included · $0.75/GB-mo overage',
      monthlyUsd: roundUsd(storageOverageMonthly),
      annualUsd: roundUsd(storageOverageMonthly * 12),
      isOverage: storageOverageMonthly > 0,
    },
    ...(usage.r2ContentEstimatedBytes !== undefined
      ? [
          {
            id: 'r2_storage',
            label: 'R2 Article Bodies (wellspring-content)',
            category: 'cloudflare' as const,
            usageLabel: `${formatGb(r2StorageGb)} · ${formatCount(r2ClassAOps)}W / ${formatCount(r2ClassBOps)}R`,
            allowanceLabel: '10 GB · 1M writes · 10M reads free ($0.015/GB-mo)',
            monthlyUsd: roundUsd(r2TotalMonthly),
            annualUsd: roundUsd(r2TotalMonthly * 12),
            isOverage: r2TotalMonthly > 0,
          },
        ]
      : []),
    ...(usage.estKvReads30d !== undefined || usage.kvEstimatedBytes !== undefined
      ? [
          {
            id: 'kv_cache',
            label: 'KV Edge Cache (wellspring-cache)',
            category: 'cloudflare' as const,
            usageLabel: `${formatGb(kvStorageGb)} · ${formatCount(kvReads)}R / ${formatCount(kvWrites)}W`,
            allowanceLabel: '1 GB · 10M reads · 1M writes included',
            monthlyUsd: roundUsd(kvTotalMonthly),
            annualUsd: roundUsd(kvTotalMonthly * 12),
            isOverage: kvTotalMonthly > 0,
          },
        ]
      : []),
    {
      id: 'd1_writes',
      label: 'D1 Rows Written (30d est.)',
      category: 'cloudflare',
      usageLabel: `${formatCount(usage.estD1Writes30d)} rows/mo`,
      allowanceLabel: '50M included · $1.00/M overage',
      monthlyUsd: roundUsd(writesOverageMonthly),
      annualUsd: roundUsd(writesOverageMonthly * 12),
      isOverage: writesOverageMonthly > 0,
    },
    {
      id: 'd1_reads',
      label: 'D1 Rows Read (30d est.)',
      category: 'cloudflare',
      usageLabel: `${formatCount(usage.estD1Reads30d)} rows/mo`,
      allowanceLabel: '25B included · $0.001/M overage',
      monthlyUsd: roundUsd(readsOverageMonthly),
      annualUsd: roundUsd(readsOverageMonthly * 12),
      isOverage: readsOverageMonthly > 0,
    },
    {
      id: 'worker_requests',
      label: 'Workers Requests & Cron (30d est.)',
      category: 'cloudflare',
      usageLabel: `${formatCount(usage.estWorkerRequests30d)} reqs/mo`,
      allowanceLabel: '10M included · $0.30/M overage',
      monthlyUsd: roundUsd(reqsOverageMonthly),
      annualUsd: roundUsd(reqsOverageMonthly * 12),
      isOverage: reqsOverageMonthly > 0,
    },
    {
      id: 'stripe',
      label: 'Payment Processing (Stripe annual)',
      category: 'payments',
      usageLabel:
        compedPaidUsers > 0
          ? `${usage.plusUsers} Plus · ${usage.proUsers} Pro (${compedPaidUsers} comped)`
          : discountedPaidUsers > 0
          ? `${usage.plusUsers} Plus · ${usage.proUsers} Pro (${discountedPaidUsers} discounted)`
          : `${usage.plusUsers} Plus · ${usage.proUsers} Pro`,
      allowanceLabel: '2.9% + $0.30 per billed annual charge',
      monthlyUsd: roundUsd(stripeMonthly),
      annualUsd: roundUsd(stripeMonthly * 12),
      isOverage: false,
    },
  ];

  const storageIncludedPct = Math.min(100, (totalStorageGb / CLOUDFLARE_RATES.includedD1StorageGb) * 100);
  const mainCapPct = Math.min(100, (mainDbGb / CLOUDFLARE_RATES.d1PerDatabaseHardCapGb) * 100);
  const analyticsCapPct = Math.min(100, (analyticsDbGb / CLOUDFLARE_RATES.d1PerDatabaseHardCapGb) * 100);
  const writesPct = Math.min(100, (usage.estD1Writes30d / CLOUDFLARE_RATES.includedD1WritesPerMonth) * 100);
  const readsPct = Math.min(100, (usage.estD1Reads30d / CLOUDFLARE_RATES.includedD1ReadsPerMonth) * 100);
  const reqsPct = Math.min(100, (usage.estWorkerRequests30d / CLOUDFLARE_RATES.includedRequestsPerMonth) * 100);

  const quotas: QuotaMeter[] = [
    {
      id: 'd1_storage_included',
      label: 'Included D1 Storage (5 GB)',
      used: Math.round(totalStorageGb * 1000) / 1000,
      limit: CLOUDFLARE_RATES.includedD1StorageGb,
      unit: 'GB',
      pct: Math.round(storageIncludedPct * 10) / 10,
      severity: quotaSeverity(storageIncludedPct),
      note:
        storageOverageGb > 0
          ? `${storageOverageGb.toFixed(2)} GB over included ($${storageOverageMonthly.toFixed(2)}/mo)`
          : `${(CLOUDFLARE_RATES.includedD1StorageGb - totalStorageGb).toFixed(2)} GB free headroom left`,
    },
    {
      id: 'main_db_cap',
      label: 'Core DB Hard Cap (wellspring-core · 10 GB)',
      used: Math.round(mainDbGb * 1000) / 1000,
      limit: CLOUDFLARE_RATES.d1PerDatabaseHardCapGb,
      unit: 'GB',
      pct: Math.round(mainCapPct * 10) / 10,
      severity: quotaSeverity(mainCapPct),
      note:
        mainCapPct >= 70
          ? 'Consider splitting articles_fts into a dedicated search DB'
          : `${usage.totalArticles.toLocaleString()} articles (~${Math.max(1, Math.round(usage.avgArticleDiskBytes / 1024))} KB/article metadata)`,
    },
    ...(usage.r2ContentEstimatedBytes !== undefined
      ? [
          {
            id: 'r2_storage_free',
            label: 'R2 Free Storage Tier (wellspring-content · 10 GB)',
            used: Math.round(r2StorageGb * 1000) / 1000,
            limit: CLOUDFLARE_RATES.includedR2StorageGb,
            unit: 'GB',
            pct: Math.round(Math.min(100, (r2StorageGb / CLOUDFLARE_RATES.includedR2StorageGb) * 100) * 10) / 10,
            severity: quotaSeverity(Math.min(100, (r2StorageGb / CLOUDFLARE_RATES.includedR2StorageGb) * 100)),
            note:
              r2StorageOverageGb > 0
                ? `${r2StorageOverageGb.toFixed(2)} GB over free tier ($${r2StorageOverageMonthly.toFixed(2)}/mo · no hard cap)`
                : `${(CLOUDFLARE_RATES.includedR2StorageGb - r2StorageGb).toFixed(2)} GB free headroom left (no hard cap)`,
          },
        ]
      : []),
    {
      id: 'analytics_db_cap',
      label: 'Analytics DB Hard Cap (wellspring-analytics · 10 GB)',
      used: Math.round(analyticsDbGb * 1000) / 1000,
      limit: CLOUDFLARE_RATES.d1PerDatabaseHardCapGb,
      unit: 'GB',
      pct: Math.round(analyticsCapPct * 10) / 10,
      severity: quotaSeverity(analyticsCapPct),
      note: `${usage.telemetryEventsTotal.toLocaleString()} raw events (${TELEMETRY_RAW_RETENTION_DAYS}d window) + anonymous rollups`,
    },
    {
      id: 'd1_writes',
      label: 'D1 Rows Written / Month (50M)',
      used: Math.round(usage.estD1Writes30d),
      limit: CLOUDFLARE_RATES.includedD1WritesPerMonth,
      unit: 'rows',
      pct: Math.round(writesPct * 10) / 10,
      severity: quotaSeverity(writesPct),
      note: `${formatCount(usage.estD1Writes30d)} estimated over 30d`,
    },
    {
      id: 'worker_reqs',
      label: 'Worker Requests / Month (10M)',
      used: Math.round(usage.estWorkerRequests30d),
      limit: CLOUDFLARE_RATES.includedRequestsPerMonth,
      unit: 'reqs',
      pct: Math.round(reqsPct * 10) / 10,
      severity: quotaSeverity(reqsPct),
      note: `${formatCount(usage.estWorkerRequests30d)} API + cron requests/mo`,
    },
    {
      id: 'd1_reads',
      label: 'D1 Rows Read / Month (25B)',
      used: Math.round(usage.estD1Reads30d),
      limit: CLOUDFLARE_RATES.includedD1ReadsPerMonth,
      unit: 'rows',
      pct: Math.round(readsPct * 10) / 10,
      severity: quotaSeverity(readsPct),
      note: `${formatCount(usage.estD1Reads30d)} estimated over 30d`,
    },
  ];

  return {
    generatedAt,
    usage,
    revenue: {
      mrrUsd: roundUsd(mrrUsd),
      arrUsd: roundUsd(arrUsd),
      grossMrrUsd: roundUsd(grossMrrUsd),
      grossArrUsd: roundUsd(grossArrUsd),
      discountMonthlyUsd: roundUsd(discountMonthlyUsd),
      discountAnnualUsd: roundUsd(discountAnnualUsd),
      discountedPaidUsers,
      compedPaidUsers,
      stripeMonthlyUsd: roundUsd(stripeMonthly),
      netRevenueMonthlyUsd: roundUsd(mrrUsd - stripeMonthly),
    },
    costs: {
      fixedMonthlyUsd: roundUsd(fixedMonthly),
      cloudflareOverageMonthlyUsd: roundUsd(cloudflareOverageMonthly),
      stripeMonthlyUsd: roundUsd(stripeMonthly),
      totalMonthlyUsd: roundUsd(totalMonthly),
      totalAnnualUsd: roundUsd(totalAnnual),
      costPerUserMonthlyUsd: roundUsd(costPerUserMonthly),
      plusUsersToBreakEven,
    },
    margins: {
      netProfitMonthlyUsd: roundUsd(netProfitMonthly),
      netProfitAnnualUsd: roundUsd(netProfitMonthly * 12),
      grossMarginPct,
    },
    lineItems,
    quotas,
  };
}

export interface ScaleSimulationInput {
  freeUsers: number;
  plusUsers: number;
  proUsers: number;
  archiveMonths: number;
  avgArticleDiskBytes?: number;
  avgArticleR2Bytes?: number;
}

/**
 * Projects monthly & annual Cloudflare + Stripe costs and margins for any
 * hypothetical user count across the 5-binding architecture (wellspring-core,
 * wellspring-analytics, wellspring-ops, R2 wellspring-content, KV wellspring-cache),
 * accounting for cross-user feed deduplication.
 */
export function simulateScaleEconomics(input: ScaleSimulationInput): AdminCostsReport {
  const freeUsers = Math.max(0, Math.round(input.freeUsers));
  const plusUsers = Math.max(0, Math.round(input.plusUsers));
  const proUsers = Math.max(0, Math.round(input.proUsers));
  const totalUsers = freeUsers + plusUsers + proUsers;
  const archiveMonths = Math.max(1, Math.min(60, Math.round(input.archiveMonths)));
  // Post-R2 split: ~1.2 KB D1 metadata + FTS5 per article, ~2.0 KB gzipped HTML body in R2
  const avgArticleDiskBytes = Math.max(400, input.avgArticleDiskBytes ?? 1_200);
  const avgArticleR2Bytes = Math.max(500, input.avgArticleR2Bytes ?? 2_000);

  // Deduplicated unique feeds grow sub-linearly because popular feeds overlap across users
  const rawFeedSubscriptions = freeUsers * 35 + plusUsers * 150 + proUsers * 450;
  const uniqueFeeds =
    totalUsers === 0
      ? 0
      : Math.round(Math.min(rawFeedSubscriptions, 60 + Math.pow(rawFeedSubscriptions, 0.72) * 1.4));

  // ~0.9 new articles/feed/day on average across blogs + news
  const articlesLast30d = Math.round(uniqueFeeds * 0.9 * 30);
  const totalArticles = articlesLast30d * archiveMonths;
  const mainDbEstimatedBytes = totalArticles * avgArticleDiskBytes + totalUsers * 150_000;
  const r2ContentEstimatedBytes = totalArticles * avgArticleR2Bytes;
  const opsDbEstimatedBytes = Math.max(128 * 1024, Math.round(archiveMonths * 60 * 1024));

  // Telemetry: ~180 events/user/month (opens, dwell flushes, clicks, stars).
  // Raw telemetry_events are pruned after TELEMETRY_RAW_RETENTION_DAYS (7d), while
  // anonymous rollup tables (article_engagement_daily, article_reader_engagement,
  // feed_engagement_daily) are retained across archiveMonths.
  const telemetryEvents30d = totalUsers * 180;
  const telemetryEventsTotal = Math.round(
    telemetryEvents30d * (TELEMETRY_RAW_RETENTION_DAYS / 30)
  );
  const estArticleDailyRows = Math.min(articlesLast30d, totalUsers * 35) * archiveMonths;
  const estReaderEngagementRows = totalUsers * 55 * archiveMonths;
  const estFeedDailyRows = Math.min(uniqueFeeds * 15, totalUsers * 18) * archiveMonths;
  const analyticsDbEstimatedBytes = Math.round(
    telemetryEventsTotal * 260 +
      estArticleDailyRows * 180 +
      estReaderEngagementRows * 180 +
      estFeedDailyRows * 160
  );

  // R2 ops: 1 Class A write per new article + occasional full-text extraction; Class B reads on edge cache misses
  const estR2ClassAOps30d = articlesLast30d + Math.round(totalUsers * 8);
  const estR2ClassBOps30d = Math.round(totalUsers * 120);

  // KV cache: favicons + app_config + popular articles + public profiles
  const kvEstimatedBytes = uniqueFeeds * 4_500 + totalUsers * 512;
  const estKvReads30d = totalUsers * 250 + 3_000;
  const estKvWrites30d = Math.round(uniqueFeeds * 1.2 + 4_500 + totalUsers * 2);

  const userArticlesUpdated30d = totalUsers * 450;
  const estD1Writes30d =
    articlesLast30d * 6 + userArticlesUpdated30d + telemetryEvents30d * 4 + uniqueFeeds * 60;
  const estWorkerRequests30d = 2_880 + totalUsers * 2_000 + uniqueFeeds * 96;
  const estD1Reads30d = estWorkerRequests30d * 600;

  return buildAdminCostsReport({
    totalUsers,
    freeUsers,
    plusUsers,
    proUsers,
    activeUsers30d: Math.round(totalUsers * 0.75),
    totalFeeds: uniqueFeeds,
    totalArticles,
    articlesLast30d,
    mainDbEstimatedBytes,
    avgArticleDiskBytes,
    avgArticleR2Bytes,
    userArticlesUpdated30d,
    telemetryEventsTotal,
    telemetryEvents30d,
    analyticsDbEstimatedBytes,
    opsDbEstimatedBytes,
    r2ContentEstimatedBytes,
    estR2ClassAOps30d,
    estR2ClassBOps30d,
    kvEstimatedBytes,
    estKvReads30d,
    estKvWrites30d,
    estWorkerRequests30d,
    estD1Reads30d,
    estD1Writes30d,
  });
}
