/**
 * Idempotently seeds institutional student records that can be claimed during
 * student registration (matching by registrationNumber or institutionalEmail).
 */
export async function seedStudentRecords(prisma) {
  const semesters = [
    {
      code: '2026-2027-S1',
      name: 'Semester 1',
      academicYear: '2026/2027',
      startsAt: new Date('2026-09-01T00:00:00.000Z'),
      endsAt: new Date('2026-12-18T23:59:59.000Z'),
      feeDueAt: new Date('2026-09-18T23:59:59.000Z'),
      active: true
    },
    {
      code: '2025-2026-S2',
      name: 'Semester 2',
      academicYear: '2025/2026',
      startsAt: new Date('2026-01-12T09:00:00.000Z'),
      endsAt: new Date('2026-05-01T09:00:00.000Z'),
      feeDueAt: new Date('2026-01-26T09:00:00.000Z'),
      active: false
    },
    {
      code: '2025-2026-S1',
      name: 'Semester 1',
      academicYear: '2025/2026',
      startsAt: new Date('2025-09-01T09:00:00.000Z'),
      endsAt: new Date('2025-12-19T09:00:00.000Z'),
      feeDueAt: new Date('2025-09-15T09:00:00.000Z'),
      active: false
    }
  ];

  const semesterByCode = new Map();
  for (const sem of semesters) {
    const row = await prisma.academicSemester.upsert({
      where: { code: sem.code },
      update: sem.code === '2026-2027-S1' ? { active: true } : {},
      create: sem
    });
    semesterByCode.set(sem.code, row);
  }

  const regNo = 'CT206/119962/24';
  const institutionalEmail = 'adero119962@students.must.ac.ke';

  const existing = await prisma.student.findUnique({ where: { registrationNumber: regNo } });
  const student = await prisma.student.upsert({
    where: { registrationNumber: regNo },
    update: {
      institutionalEmail,
      programme: 'BSc. in Computer Security and Forensics (BCSF)',
      school: 'School of Computing and Informatics',
      yearOfStudy: 3,
      academicStatus: 'ACTIVE',
      simulationProfile: 'EXAM_PERIOD_DISTRESS',
      feePayerType: 'GUARDIAN',
      guardianName: 'Beatrice Adero',
      guardianRelationship: 'Guardian (Aunt)',
      guardianSupportStatus:
        'Unable to cover full semester fee balance; irregular partial contributions only',
      welfareNotes:
        'Supported by guardian following loss of primary household income. Relies on partial HELB disbursement and requires tuition/upkeep assistance to avoid exam clearance hold.',
      ...(existing?.userId ? {} : { fullName: 'Adero Student' })
    },
    create: {
      registrationNumber: regNo,
      institutionalEmail,
      fullName: 'Adero Student',
      programme: 'BSc. in Computer Security and Forensics (BCSF)',
      school: 'School of Computing and Informatics',
      yearOfStudy: 3,
      academicStatus: 'ACTIVE',
      simulationProfile: 'EXAM_PERIOD_DISTRESS',
      admittedAt: new Date('2024-09-01T00:00:00.000Z'),
      expectedGraduation: new Date('2028-06-30T00:00:00.000Z'),
      feePayerType: 'GUARDIAN',
      guardianName: 'Beatrice Adero',
      guardianRelationship: 'Guardian (Aunt)',
      guardianSupportStatus:
        'Unable to cover full semester fee balance; irregular partial contributions only',
      welfareNotes:
        'Supported by guardian following loss of primary household income. Relies on partial HELB disbursement and requires tuition/upkeep assistance to avoid exam clearance hold.'
    }
  });

  const financialSnapshots = [
    {
      semesterCode: '2026-2027-S1',
      invoicedAmount: '36000.00',
      paidAmount: '9500.00',
      aidAmount: '8000.00',
      outstandingBalance: '18500.00',
      currency: 'KES',
      status: 'BLOCKED'
    },
    {
      semesterCode: '2025-2026-S2',
      invoicedAmount: '36000.00',
      paidAmount: '14000.00',
      aidAmount: '12000.00',
      outstandingBalance: '10000.00',
      currency: 'KES',
      status: 'OVERDUE'
    },
    {
      semesterCode: '2025-2026-S1',
      invoicedAmount: '35000.00',
      paidAmount: '23000.00',
      aidAmount: '12000.00',
      outstandingBalance: '0.00',
      currency: 'KES',
      status: 'CLEARED'
    }
  ];

  for (const snap of financialSnapshots) {
    const semester = semesterByCode.get(snap.semesterCode);
    await prisma.studentFinancialRecord.upsert({
      where: { studentId_semesterId: { studentId: student.id, semesterId: semester.id } },
      update: {
        invoicedAmount: snap.invoicedAmount,
        paidAmount: snap.paidAmount,
        aidAmount: snap.aidAmount,
        outstandingBalance: snap.outstandingBalance,
        currency: snap.currency,
        status: snap.status
      },
      create: {
        studentId: student.id,
        semesterId: semester.id,
        invoicedAmount: snap.invoicedAmount,
        paidAmount: snap.paidAmount,
        aidAmount: snap.aidAmount,
        outstandingBalance: snap.outstandingBalance,
        currency: snap.currency,
        status: snap.status
      }
    });
  }

  const payments = [
    {
      semesterCode: '2026-2027-S1',
      reference: 'SEED-PAY-119962-26S1-1',
      amount: '4500.00',
      source: 'FAMILY',
      paidAt: new Date('2026-09-12T09:00:00.000Z'),
      description: 'Partial guardian instalment'
    },
    {
      semesterCode: '2026-2027-S1',
      reference: 'SEED-PAY-119962-26S1-2',
      amount: '5000.00',
      source: 'SELF',
      paidAt: new Date('2026-10-03T11:30:00.000Z'),
      description: 'Student part-time contribution'
    },
    {
      semesterCode: '2025-2026-S2',
      reference: 'SEED-PAY-119962-25S2-1',
      amount: '6000.00',
      source: 'FAMILY',
      paidAt: new Date('2026-01-20T09:00:00.000Z'),
      description: 'Guardian fee instalment'
    },
    {
      semesterCode: '2025-2026-S2',
      reference: 'SEED-PAY-119962-25S2-2',
      amount: '8000.00',
      source: 'HELB',
      paidAt: new Date('2026-02-14T14:00:00.000Z'),
      description: 'HELB tuition allocation'
    },
    {
      semesterCode: '2025-2026-S1',
      reference: 'SEED-PAY-119962-25S1-1',
      amount: '11000.00',
      source: 'FAMILY',
      paidAt: new Date('2025-09-18T10:00:00.000Z'),
      description: 'Guardian semester deposit'
    },
    {
      semesterCode: '2025-2026-S1',
      reference: 'SEED-PAY-119962-25S1-2',
      amount: '12000.00',
      source: 'HELB',
      paidAt: new Date('2025-10-10T10:00:00.000Z'),
      description: 'HELB loan disbursement'
    }
  ];

  for (const payment of payments) {
    const semester = semesterByCode.get(payment.semesterCode);
    await prisma.studentPayment.upsert({
      where: { reference: payment.reference },
      update: {
        amount: payment.amount,
        source: payment.source,
        paidAt: payment.paidAt,
        description: payment.description
      },
      create: {
        studentId: student.id,
        semesterId: semester.id,
        reference: payment.reference,
        amount: payment.amount,
        source: payment.source,
        paidAt: payment.paidAt,
        description: payment.description
      }
    });
  }

  const aidRecords = [
    {
      semesterCode: '2026-2027-S1',
      reference: 'SEED-AID-119962-26S1-HELB',
      aidType: 'HELB',
      providerName: 'Higher Education Loans Board (HELB)',
      awardedAmount: '16000.00',
      disbursedAmount: '8000.00',
      status: 'PARTIALLY_DISBURSED',
      disbursedAt: new Date('2026-09-28T09:00:00.000Z')
    },
    {
      semesterCode: '2025-2026-S2',
      reference: 'SEED-AID-119962-25S2-HELB',
      aidType: 'HELB',
      providerName: 'Higher Education Loans Board (HELB)',
      awardedAmount: '12000.00',
      disbursedAmount: '12000.00',
      status: 'DISBURSED',
      disbursedAt: new Date('2026-02-14T14:00:00.000Z')
    }
  ];

  for (const aid of aidRecords) {
    const semester = semesterByCode.get(aid.semesterCode);
    await prisma.studentAidRecord.upsert({
      where: { reference: aid.reference },
      update: {
        aidType: aid.aidType,
        providerName: aid.providerName,
        awardedAmount: aid.awardedAmount,
        disbursedAmount: aid.disbursedAmount,
        status: aid.status,
        disbursedAt: aid.disbursedAt
      },
      create: {
        studentId: student.id,
        semesterId: semester.id,
        reference: aid.reference,
        aidType: aid.aidType,
        providerName: aid.providerName,
        awardedAmount: aid.awardedAmount,
        disbursedAmount: aid.disbursedAmount,
        status: aid.status,
        disbursedAt: aid.disbursedAt
      }
    });
  }

  const blocks = [
    {
      semesterCode: '2026-2027-S1',
      blockType: 'EXAM_CLEARANCE',
      reason: 'Pending semester tuition balance of KES 18,500 exceeding clearance threshold.',
      blockedAt: new Date('2026-10-15T09:00:00.000Z'),
      resolvedAt: null
    },
    {
      semesterCode: '2025-2026-S2',
      blockType: 'EXAM_CLEARANCE',
      reason: 'Temporary exam clearance hold pending instalment receipt.',
      blockedAt: new Date('2026-04-06T09:00:00.000Z'),
      resolvedAt: new Date('2026-04-15T10:00:00.000Z')
    }
  ];

  for (const block of blocks) {
    const semester = semesterByCode.get(block.semesterCode);
    const found = await prisma.studentFinanceBlock.findFirst({
      where: { studentId: student.id, semesterId: semester.id, blockType: block.blockType }
    });
    if (!found) {
      await prisma.studentFinanceBlock.create({
        data: {
          studentId: student.id,
          semesterId: semester.id,
          blockType: block.blockType,
          reason: block.reason,
          blockedAt: block.blockedAt,
          resolvedAt: block.resolvedAt
        }
      });
    }
  }

  const s2 = semesterByCode.get('2025-2026-S2');
  await prisma.studentAssistanceHistory.upsert({
    where: { reference: 'SEED-HIST-119962-25S2-CDF' },
    update: {
      assistanceType: 'TUITION',
      providerName: 'NG-CDF Constituency Bursary',
      amount: '6000.00',
      providedAt: new Date('2026-03-04T09:00:00.000Z')
    },
    create: {
      studentId: student.id,
      semesterId: s2.id,
      reference: 'SEED-HIST-119962-25S2-CDF',
      assistanceType: 'TUITION',
      providerName: 'NG-CDF Constituency Bursary',
      amount: '6000.00',
      providedAt: new Date('2026-03-04T09:00:00.000Z')
    }
  });

  return student;
}
