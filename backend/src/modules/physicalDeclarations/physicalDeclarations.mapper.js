export function toDeclaration(declaration) {
  return Object.freeze({
    id: declaration.id,
    referenceCode: declaration.referenceCode,
    donorName: declaration.donorName,
    donorPhone: `*******${declaration.donorPhoneLast4}`,
    kind: declaration.kind,
    status: declaration.status,
    lines: declaration.lines,
    expiresAt: declaration.expiresAt,
    verifiedAt: declaration.verifiedAt,
    createdAt: declaration.createdAt
  });
}
