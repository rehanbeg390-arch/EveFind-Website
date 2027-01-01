# EveFind Age Verification Recheck

- Waiter/Staff registration now requires age 18–100 and an explicit 18+ confirmation before OTP is sent.
- Server revalidates the age and confirmation after OTP verification.
- Staff profile editing requires the same 18+ age confirmation.
- Customer and Agency profile forms do not receive the Staff age field.
- Public staff profiles expose age, not date of birth.
- Existing Staff accounts without an age must complete the age confirmation when editing/saving their profile.
- JavaScript syntax: PASS (`node --check script.js`)
- Server syntax: PASS (`node --check server.js`)
