export function toDeclaration(declaration) {
  return Object.freeze({
    id: declaration.id,
    referenceCode: declaration.referenceCode,
    donorName: declaration.donorName,
    donorPhone: `*******${declaration.donorPhoneLast4}`,
    kind: declaration.kind,
    status: declaration.status,
    lines: declaration.lines,
    physicalDonationId: declaration.physicalDonationId ?? null,
    rejectionReason: declaration.rejectionReason ?? null,
    rejectedAt: declaration.rejectedAt ?? null,
    rejectedBy: declaration.rejectedBy
      ? {
          id: declaration.rejectedBy.id,
          name: declaration.rejectedBy.name,
          email: declaration.rejectedBy.email
        }
      : null,
    expiresAt: declaration.expiresAt,
    verifiedAt: declaration.verifiedAt,
    createdAt: declaration.createdAt
  });
}
