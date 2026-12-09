[//]: # (# CharityChain Workspace Rules)

[//]: # ()
[//]: # (## Database Seeding & Operational Data Policy)

[//]: # ()
[//]: # (- **No Mock or Demo Database Seeding**: Never seed the database &#40;`database/prisma/seed.js`, migrations, or bootstrap scripts&#41; with mock, demo, or simulated operational data. Do not add fake students, donors, donations, financial records, assistance applications, goods inventory, or demo staff accounts to any live/development seed. All operational records must enter the system through real application workflows or real institutional integrations.)

[//]: # (- **Permitted Bootstrap Seed Data Only**: `database/prisma/seed.js` may only provision essential structural/reference data required to boot the application:)

[//]: # (  - System `Role`, `Permission`, `RolePermission`, and `RecognitionTier` definitions)

[//]: # (  - The current active `AcademicSemester` row &#40;only if no active semester exists&#41;)

[//]: # (  - The single real bootstrap `ADMINISTRATOR` account via `database/prisma/seedAdmin.js`)

[//]: # (- **Test Fixtures**: Synthetic data and test helpers belong strictly inside automated test suites &#40;`backend/tests/`, `frontend/src/**/tests/`&#41;, never in live/development seed scripts.)

[//]: # (- **Bootstrap Administrator Email**: Use `ADMIN_EMAIL` &#40;default `admin@charitychain.org`&#41; for the seeded Super Administrator account so verification, password-reset, and MFA/security emails reach an active inbox.)
