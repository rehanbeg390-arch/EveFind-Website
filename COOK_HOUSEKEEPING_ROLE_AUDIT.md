# EveFind Cook + Housekeeping Role Audit

## Scope
Added Cook and Housekeeping as first-class professional staff roles without merging them with Customer, Agency, or other staff types.

## Registration/Login
- Roles: Customer, Waiter, Captain, Butler, Manager, Cook, Housekeeping, Agency.
- New Cook/Housekeeping accounts are created through the same OTP verification flow.
- Staff age rule: 18+ with explicit confirmation.
- Existing account role remains unchanged; a new mobile/account is required for a different role.

## Profiles
- Cook profile type: `cook`.
- Housekeeping profile type: `housekeeping`.
- Separate role labels and EveFind IDs.
- Staff-only fields: age, daily rate, skills, services, experience, availability, portfolio and verification.
- Customer profile remains separate and does not receive staff fields.

## Marketplace
- Public profile query includes waiter, captain, butler, manager, cook, housekeeping and agency.
- Filters include Cooks and Housekeeping.
- Customer profiles remain excluded.

## Booking
- Customers and agencies can book Cook and Housekeeping profiles.
- Agency team counts/rates support both categories.
- Booking category labels include Cook and Housekeeping.
- Existing 10% EveFind booking commission logic is preserved.

## Verification
- Aadhaar verification remains staff/agency functionality.
- Cook/Housekeeping profiles follow the same staff verification path.

## Checks
- `node --check script.js`: PASS
- `node --check server.js`: PASS
- Required role references verified in index/script/server.
- Separate UI assets for Cook and Housekeeping remain separate (`assets/ui/cooks.jpg`, `assets/ui/housekeeping.jpg`).
- No source merge of Cook/Housekeeping into Customer profile logic.
