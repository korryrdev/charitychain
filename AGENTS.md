# CharityChain Workspace Rules

## Database Seeding & Operational Data Policy

- **Controlled Seeding (Discuss Before Adding New Accounts/Records)**: Seeding is permitted when explicitly requested or agreed with the user, rather than strictly forbidden. Do **not** silently populate `database/prisma/seed.js` or migrations with unsolicited bulk fake operational transactions (such as random fake donations, disbursements, or assistance applications).
- **Always-Permitted Bootstrap & Reference Data**: `database/prisma/seed.js` may provision essential structural and approved reference data:
  - System `Role`, `Permission`, `RolePermission`, and `RecognitionTier` definitions
  - The current active `AcademicSemester` row (only if no active semester exists)
  - The bootstrap `ADMINISTRATOR` account via `database/prisma/seedAdmin.js` (using `ADMIN_EMAIL`, default `admin@charitychain.org`)
  - Approved reference catalog and institutional record seed modules (e.g., `database/seeds/goodsCatalog.seed.js`, `database/seeds/studentRecords.seed.js`)
- **Specific User & Account Seeding**: Seeding specific designated accounts or institutional records (such as approved student registry entries, committee/staff accounts for testing, or specific demo users) is allowed **once confirmed with the user**. Always agree on the exact accounts, roles, and fields to seed before adding them.
- **Idempotency & Data Safety**: Every seed operation must be idempotent (`upsert` or existence check) and must never overwrite or delete real operational data created through application workflows.
- **Automated Test Fixtures**: Ephemeral synthetic fixtures used by Vitest belong inside `backend/tests/` and `frontend/src/**/tests/` and should clean up temporary rows after tests complete.
