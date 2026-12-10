import { prisma } from '@charitychain/database';

export function createAdministrationRepository(database = prisma) {
  return {
    async overview() {
      const [
        users,
        students,
        applications,
        disbursements,
        collections,
        auditEvents,
        anomalies,
        openForensicAlerts,
        inventory,
        money,
        physical,
        malkiaCases,
        donationLots,
        pendingBankDeposits,
      ] = await database.$transaction([
        database.user.count(),
        database.student.count({ where: { academicStatus: 'ACTIVE' } }),
        database.assistanceApplication.count(),
        database.disbursement.count(),
        database.goodsCollection.count(),
        database.auditEvent.count(),
        database.forensicAnomaly.count({ where: { status: { not: 'RESOLVED' } } }),
        database.forensicAlert.count({ where: { status: { in: ['OPEN', 'INVESTIGATING'] } } }),
        database.inventoryBatch.aggregate({ _sum: { availableQuantity: true } }),
        database.moneyDonation.aggregate({
          where: { status: { in: ['CONFIRMED', 'RECONCILED'] } },
          _sum: { amount: true },
          _count: true,
        }),
        database.physicalDonation.count({
          where: { status: { in: ['CONFIRMED', 'ACCEPTED', 'RECONCILED'] } },
        }),
        database.malkiaCase.count(),
        database.donationLot.count(),
        database.bankDeposit.count({ where: { status: 'PENDING_VERIFICATION' } }),
      ]);

      const now = new Date();
      const [activeCriteriaCount, activeCommitteeSeats, recentApplications] = await Promise.all([
        database.eligibilityCriterion.count({ where: { active: true } }),
        database.committeeMembership.findMany({
          where: { status: 'ACTIVE', termStartsAt: { lte: now }, termEndsAt: { gt: now } },
          include: { user: { select: { id: true, name: true, email: true } } },
          orderBy: { appointedAt: 'asc' },
        }),
        database.assistanceApplication.findMany({
          where: { status: { not: 'DRAFT' } },
          orderBy: { updatedAt: 'desc' },
          take: 20,
          include: {
            student: {
              select: {
                id: true,
                fullName: true,
                registrationNumber: true,
                programme: true,
              },
            },
            semester: { select: { code: true, name: true } },
            eligibilityChecks: {
              include: {
                criterion: {
                  select: {
                    id: true,
                    title: true,
                    category: true,
                    threshold: true,
                    displayOrder: true,
                  },
                },
                checkedBy: { select: { id: true, name: true } },
              },
            },
            history: { orderBy: { createdAt: 'desc' }, take: 10 },
            approvalRounds: {
              orderBy: { sequence: 'desc' },
              take: 1,
              include: {
                decisions: {
                  orderBy: { signedAt: 'asc' },
                  include: {
                    membership: {
                      select: {
                        seat: true,
                        user: { select: { id: true, name: true, email: true } },
                      },
                    },
                  },
                },
              },
            },
          },
        }),
      ]);

      const SEAT_ORDER = [
        { seat: 'CHAIRPERSON', label: 'Committee member 1' },
        { seat: 'TREASURER', label: 'Committee member 2' },
        { seat: 'SECRETARY', label: 'Committee member 3' },
      ];
      const activeSeatMap = new Map(activeCommitteeSeats.map((m) => [m.seat, m]));

      const COMMITTEE_STATUSES = new Set([
        'VERIFIED',
        'AWAITING_APPROVALS',
        'APPROVED',
        'DISBURSEMENT_PENDING',
        'FUNDED',
        'REJECTED',
        'DECLINED',
      ]);

      const actorIds = [
        ...new Set(
          recentApplications
            .flatMap((app) => app.history.map((entry) => entry.actorUserId))
            .filter(Boolean)
        ),
      ];
      const actorRows = actorIds.length
        ? await database.user.findMany({
            where: { id: { in: actorIds } },
            select: { id: true, name: true },
          })
        : [];
      const actorMap = new Map(actorRows.map((u) => [u.id, u.name]));

      const committeeDecisions = recentApplications.map((app) => {
        const latestCommitteeEvent =
          app.history.find((entry) => COMMITTEE_STATUSES.has(entry.toStatus)) ?? null;
        const sortedChecks = [...app.eligibilityChecks].sort((a, b) => {
          if (Boolean(b.checked) !== Boolean(a.checked)) return b.checked ? 1 : -1;
          return (a.criterion?.displayOrder ?? 0) - (b.criterion?.displayOrder ?? 0);
        });
        const checkedCount = sortedChecks.filter((c) => c.checked).length;
        const latestRound = app.approvalRounds[0] ?? null;
        const decisionBySeat = new Map(
          (latestRound?.decisions ?? []).map((d) => [d.membership?.seat, d])
        );
        const approvalsCount = latestRound
          ? latestRound.decisions.filter((d) => d.decision === 'APPROVE').length
          : 0;
        const declinesCount = latestRound
          ? latestRound.decisions.filter((d) => d.decision === 'DECLINE').length
          : 0;

        const seats = SEAT_ORDER.map(({ seat, label }) => {
          const activeSeat = activeSeatMap.get(seat) ?? null;
          const decision = decisionBySeat.get(seat) ?? null;
          const memberName = decision?.membership?.user?.name ?? activeSeat?.user?.name ?? null;
          return {
            seat,
            seatLabel: label,
            memberName,
            assigned: Boolean(activeSeat || decision),
            status: decision ? decision.decision : 'PENDING',
            rationale: decision?.rationale ?? null,
            signedAt: decision?.signedAt ? decision.signedAt.toISOString() : null,
            criteriaEvaluated: Array.isArray(decision?.criteriaSnapshot) ? decision.criteriaSnapshot : [],
          };
        });

        return {
          applicationId: app.id,
          reference: app.reference,
          type: app.type,
          requestedAmount: Number(app.requestedAmount),
          requestedItems: Array.isArray(app.requestedItems) ? app.requestedItems : [],
          currency: app.currency,
          status: app.status,
          semesterCode: app.semester.code,
          student: {
            id: app.student.id,
            fullName: app.student.fullName,
            registrationNumber: app.student.registrationNumber,
            programme: app.student.programme,
          },
          decidedAction: latestCommitteeEvent?.toStatus ?? app.status,
          decisionNote: latestCommitteeEvent?.reason ?? null,
          decidedBy: latestCommitteeEvent?.actorUserId
            ? (actorMap.get(latestCommitteeEvent.actorUserId) ?? null)
            : null,
          decidedAt: (latestCommitteeEvent?.createdAt ?? app.updatedAt).toISOString(),
          checkedCount,
          totalCriteria: Math.max(activeCriteriaCount, sortedChecks.length),
          criteriaEvaluated: sortedChecks.map((check) => ({
            criterionId: check.criterionId,
            title: check.criterion?.title ?? 'Criterion',
            category: check.criterion?.category ?? 'GENERAL',
            checked: Boolean(check.checked),
            notes: check.notes ?? null,
            checkedByName: check.checkedBy?.name ?? null,
            checkedAt: check.checkedAt ? check.checkedAt.toISOString() : null,
          })),
          quorum: {
            threshold: latestRound?.threshold ?? 2,
            totalSeats: 3,
            approvals: approvalsCount,
            declines: declinesCount,
            outcome:
              latestRound?.status === 'APPROVED' || ['APPROVED', 'DISBURSEMENT_PENDING', 'FUNDED'].includes(app.status)
                ? 'APPROVED'
                : latestRound?.status === 'DECLINED' || ['DECLINED', 'REJECTED'].includes(app.status)
                  ? 'DECLINED'
                  : 'OPEN',
          },
          seats,
          approvalRound: latestRound
            ? {
                status: latestRound.status,
                threshold: latestRound.threshold,
                approvals: approvalsCount,
                declines: declinesCount,
                decisions: latestRound.decisions.map((d) => ({
                  id: d.id,
                  seat: d.membership?.seat ?? 'MEMBER',
                  signerName: d.membership?.user?.name ?? null,
                  decision: d.decision,
                  rationale: d.rationale,
                  criteriaEvaluated: Array.isArray(d.criteriaSnapshot) ? d.criteriaSnapshot : [],
                  signedAt: d.signedAt.toISOString(),
                })),
              }
            : null,
        };
      });

      const [rejectedDeclarationsCount, rejectedDeclarationsRows] = await Promise.all([
        typeof database?.physicalDonationDeclaration?.count === 'function'
          ? database.physicalDonationDeclaration.count({ where: { status: 'REJECTED' } })
          : Promise.resolve(0),
        typeof database?.physicalDonationDeclaration?.findMany === 'function'
          ? database.physicalDonationDeclaration.findMany({
              where: { status: 'REJECTED' },
              orderBy: [{ rejectedAt: 'desc' }, { updatedAt: 'desc' }],
              take: 25,
              include: {
                rejectedBy: { select: { id: true, name: true, email: true } },
                donor: { select: { id: true, name: true, email: true } },
              },
            })
          : Promise.resolve([]),
      ]);

      const rejectedDeclarations = rejectedDeclarationsRows.map((row) => ({
        id: row.id,
        referenceCode: row.referenceCode,
        donorName: row.donorName,
        donorEmail: row.donor?.email ?? null,
        donorPhone: `*******${row.donorPhoneLast4}`,
        kind: row.kind,
        lines: Array.isArray(row.lines) ? row.lines : [],
        rejectionReason: row.rejectionReason ?? 'No reason provided',
        rejectedAt: (row.rejectedAt ?? row.updatedAt).toISOString(),
        rejectedBy: row.rejectedBy
          ? { id: row.rejectedBy.id, name: row.rejectedBy.name, email: row.rejectedBy.email }
          : null,
        createdAt: row.createdAt.toISOString(),
      }));

      return {
        users,
        activeStudents: students,
        applications,
        disbursements,
        goodsCollections: collections,
        auditEvents,
        openAnomalies: anomalies + openForensicAlerts,
        availableInventoryUnits: inventory._sum.availableQuantity ?? 0,
        confirmedMoneyDonations: money._count,
        confirmedMoneyValue: money._sum.amount?.toString() ?? '0',
        verifiedPhysicalDonations: physical,
        malkiaCases,
        donationLots,
        pendingBankDeposits,
        committeeDecisions,
        rejectedDeclarationsCount,
        rejectedDeclarations,
      };
    },
    async donationsReportData() {
      const [moneyDonations, physicalDonations] = await Promise.all([
        database.moneyDonation.findMany({
          where: { status: { in: ['CONFIRMED', 'RECONCILED'] } },
          orderBy: { createdAt: 'desc' },
          take: 500,
          select: {
            id: true,
            amount: true,
            currency: true,
            channel: true,
            status: true,
            confirmedAt: true,
            createdAt: true,
            donorProfile: {
              select: {
                publicAlias: true,
                displayNameMode: true,
                publicListed: true,
                user: { select: { name: true } },
              },
            },
          },
        }),
        database.physicalDonation.findMany({
          where: {
            status: {
              in: ['CONFIRMED', 'ACCEPTED', 'DEPOSIT_PENDING', 'DEPOSIT_MATCHED', 'RECONCILED'],
            },
          },
          orderBy: { createdAt: 'desc' },
          take: 500,
          select: {
            id: true,
            kind: true,
            status: true,
            confirmedAt: true,
            createdAt: true,
            lines: {
              select: {
                lineType: true,
                itemName: true,
                quantity: true,
                unit: true,
                declaredValue: true,
              },
            },
            donorProfile: {
              select: {
                publicAlias: true,
                displayNameMode: true,
                publicListed: true,
                user: { select: { name: true } },
              },
            },
          },
        }),
      ]);
      return { moneyDonations, physicalDonations };
    },
    async applicationsReportData() {
      const applications = await database.assistanceApplication.findMany({
        orderBy: { createdAt: 'desc' },
        take: 500,
        include: {
          student: { select: { fullName: true, registrationNumber: true } },
          semester: { select: { code: true } },
          disbursement: { select: { status: true, amount: true } },
        },
      });
      return { applications };
    },
    async inventoryReportData() {
      const inventoryBatches = await database.inventoryBatch.findMany({
        orderBy: [{ receivedAt: 'desc' }],
        take: 500,
        include: {
          item: { include: { category: { select: { name: true } } } },
          location: { select: { name: true } },
        },
      });
      return { inventoryBatches };
    },
    async activityLedgerData() {
      const [
        moneyDonations,
        physicalDonations,
        disbursements,
        applications,
        inventoryBatches,
        goodsCollections,
        stockMovements,
      ] = await Promise.all([
        database.moneyDonation.findMany({
          orderBy: { createdAt: 'desc' },
          take: 300,
          select: {
            id: true,
            donorProfileId: true,
            amount: true,
            currency: true,
            channel: true,
            purpose: true,
            status: true,
            trackingId: true,
            providerReceipt: true,
            failureReason: true,
            confirmedAt: true,
            reconciledAt: true,
            createdAt: true,
            donorProfile: {
              select: {
                publicAlias: true,
                displayNameMode: true,
                user: { select: { name: true, email: true } },
              },
            },
          },
        }),
        database.physicalDonation.findMany({
          orderBy: { createdAt: 'desc' },
          take: 300,
          select: {
            id: true,
            donorProfileId: true,
            donorName: true,
            kind: true,
            status: true,
            confirmedAt: true,
            inspectedAt: true,
            createdAt: true,
            clerk: { select: { name: true } },
            donorProfile: {
              select: {
                publicAlias: true,
                displayNameMode: true,
                user: { select: { name: true, email: true } },
              },
            },
            lines: {
              select: {
                id: true,
                lineType: true,
                itemName: true,
                quantity: true,
                acceptedQuantity: true,
                unit: true,
                declaredValue: true,
                inspectionStatus: true,
              },
            },
          },
        }),
        database.disbursement.findMany({
          orderBy: { createdAt: 'desc' },
          take: 300,
          select: {
            id: true,
            type: true,
            status: true,
            amount: true,
            currency: true,
            destination: true,
            destinationReference: true,
            provider: true,
            providerTransactionId: true,
            failureMessage: true,
            initiatedAt: true,
            completedAt: true,
            createdAt: true,
            application: {
              select: {
                id: true,
                reference: true,
                type: true,
                studentId: true,
                student: { select: { fullName: true, registrationNumber: true, programme: true } },
                semester: { select: { code: true, name: true } },
              },
            },
          },
        }),
        database.assistanceApplication.findMany({
          orderBy: { createdAt: 'desc' },
          take: 300,
          select: {
            id: true,
            reference: true,
            studentId: true,
            type: true,
            requestedAmount: true,
            requestedItems: true,
            currency: true,
            reason: true,
            status: true,
            submittedAt: true,
            createdAt: true,
            student: { select: { fullName: true, registrationNumber: true, programme: true } },
            semester: { select: { code: true, name: true } },
            disbursement: { select: { id: true, status: true, amount: true, completedAt: true } },
          },
        }),
        database.inventoryBatch.findMany({
          orderBy: { receivedAt: 'desc' },
          take: 300,
          include: {
            item: {
              select: {
                id: true,
                sku: true,
                name: true,
                unit: true,
                category: { select: { code: true, name: true } },
              },
            },
            location: { select: { code: true, name: true } },
            sourcePhysicalDonationLine: {
              select: {
                donation: {
                  select: { id: true, donorName: true },
                },
              },
            },
          },
        }),
        database.goodsCollection.findMany({
          orderBy: { createdAt: 'desc' },
          take: 300,
          select: {
            id: true,
            reference: true,
            studentId: true,
            status: true,
            reservedAt: true,
            confirmedAt: true,
            releasedAt: true,
            createdAt: true,
            student: { select: { fullName: true, registrationNumber: true, programme: true } },
            semester: { select: { code: true, name: true } },
            clerk: { select: { name: true } },
            releasedBy: { select: { name: true } },
            lines: {
              select: {
                id: true,
                categoryCode: true,
                itemName: true,
                unit: true,
                quantity: true,
                batch: { select: { batchNumber: true } },
              },
            },
          },
        }),
        database.stockMovement.findMany({
          orderBy: { createdAt: 'desc' },
          take: 150,
          select: {
            id: true,
            type: true,
            quantity: true,
            availableAfter: true,
            reservedAfter: true,
            referenceType: true,
            referenceId: true,
            reason: true,
            createdAt: true,
            batch: {
              select: {
                batchNumber: true,
                item: { select: { name: true, unit: true } },
                location: { select: { name: true } },
              },
            },
          },
        }),
      ]);

      return {
        moneyDonations,
        physicalDonations,
        disbursements,
        applications,
        inventoryBatches,
        goodsCollections,
        stockMovements,
      };
    },
  };
}

export const administrationRepository = createAdministrationRepository();
