'use strict';

const number = (value) => Number(value ?? 0);

function resolveDonorIdentity(profile) {
  if (!profile || !profile.publicListed || profile.displayNameMode === 'ANONYMOUS') {
    return { donorDisplay: 'Anonymous donor', displayMode: 'ANONYMOUS', tier: null };
  }
  const showRealName = ['REAL', 'REAL_NAME'].includes(profile.displayNameMode);
  const donorDisplay = showRealName
    ? (profile.user?.name || profile.publicAlias || 'Anonymous donor')
    : (profile.publicAlias || 'Anonymous donor');
  const displayMode = donorDisplay === 'Anonymous donor' ? 'ANONYMOUS' : showRealName ? 'REAL_NAME' : 'ALIAS';
  return {
    donorDisplay,
    displayMode,
    tier: profile.showRecognitionTier !== false ? (profile.recognitionTier ?? null) : null
  };
}

function buildPublicDonations(moneyDonations = [], physicalDonations = []) {
  const moneyEntries = moneyDonations.map((entry) => {
    const identity = resolveDonorIdentity(entry.donorProfile);
    const amount = number(entry.amount);
    return {
      reference: `MNY-${String(entry.id ?? '').slice(0, 8).toUpperCase()}`,
      category: 'MONEY',
      channel: entry.channel ?? 'MPESA',
      amount,
      currency: entry.currency ?? 'KES',
      summary: `${entry.currency ?? 'KES'} ${amount.toLocaleString('en-KE')}`,
      status: entry.status,
      donatedAt: entry.confirmedAt ?? entry.createdAt ?? null,
      ...identity
    };
  });

  const physicalEntries = physicalDonations.map((entry) => {
    const identity = resolveDonorIdentity(entry.donorProfile);
    const lines = entry.lines ?? [];
    const summary = lines
      .map((line) =>
        line.lineType === 'CASH' && line.declaredValue
          ? `KES ${number(line.declaredValue).toLocaleString('en-KE')} cash`
          : `${line.quantity} ${line.unit} ${line.itemName}`
      )
      .join(', ');
    const cashTotal = lines
      .filter((line) => line.lineType === 'CASH' && line.declaredValue)
      .reduce((sum, line) => sum + number(line.declaredValue), 0);
    return {
      reference: `PHY-${String(entry.id ?? '').slice(0, 8).toUpperCase()}`,
      category: entry.kind ?? 'GOODS',
      channel: 'PHYSICAL_DESK',
      amount: cashTotal > 0 ? cashTotal : null,
      currency: 'KES',
      summary: summary || `${entry.kind ?? 'GOODS'} donation`,
      status: entry.status,
      donatedAt: entry.confirmedAt ?? entry.createdAt ?? null,
      ...identity
    };
  });

  return [...moneyEntries, ...physicalEntries].sort((a, b) => {
    const timeA = a.donatedAt ? new Date(a.donatedAt).getTime() : 0;
    const timeB = b.donatedAt ? new Date(b.donatedAt).getTime() : 0;
    return timeB - timeA;
  });
}

export const transparencyAggregationService = Object.freeze({
  dashboard(data) {
    const donations = data.donations._sum.amount ?? 0;
    const disbursements = data.disbursements._sum.amount ?? 0;
    const inventory = new Map();
    for (const batch of data.inventory) {
      const category = batch.item.category.name;
      inventory.set(category, (inventory.get(category) ?? 0) + batch.availableQuantity);
    }
    const publicDonations = buildPublicDonations(
      data.recentMoneyDonations ?? [],
      data.recentPhysicalDonations ?? []
    );
    return {
      generatedAt: new Date(),
      currency: 'KES',
      donations: { total: number(donations), count: data.donations._count.id },
      disbursements: { total: number(disbursements), count: data.disbursements._count.id },
      centralPoolBalance: number(donations) - number(disbursements),
      fundFlow: [
        { from: 'Public donations', to: 'CharityChain central pool', amount: number(donations) },
        {
          from: 'CharityChain central pool',
          to: 'Verified student support',
          amount: number(disbursements),
        },
      ],
      inventory: [...inventory.entries()].map(([category, availableQuantity]) => ({
        category,
        availableQuantity,
      })),
      // FR-DON-12: Never publish contribution amounts on public recognition boards.
      recognition: data.recognition.map((profile) => ({
        name: ['REAL', 'REAL_NAME'].includes(profile.displayNameMode)
          ? profile.user.name
          : profile.publicAlias,
        ...(profile.showRecognitionTier !== false ? { tier: profile.recognitionTier } : {}),
      })),
      recentDonations: publicDonations,
      audit: data.audit.map((item) => ({
        action: item.action,
        outcome: item.outcome,
        count: item._count.id,
      })),
    };
  },
});
