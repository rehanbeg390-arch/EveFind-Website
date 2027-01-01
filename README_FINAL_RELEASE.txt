# EveFind — Clean Role-Separated Release

This release is a clean reconstruction of the EveFind website frontend while preserving the existing Node/Express backend, Firebase session model, MSG91 OTP flow, Razorpay routes, booking APIs and Aadhaar Offline e-KYC route.

## Product flow

Public browsing is open. Login is required only for account-specific actions:
- Customer: private account, bookings and booking requests
- Staff: own professional profile, photos, experience, rate, Aadhaar verification and incoming Customer/Agency requests
- Agency: own agency profile, team, rates and incoming Customer requests

Customer profiles are never listed in the public marketplace.

## Marketplace presentation

The public marketplace contains professional staff and agencies only. Profiles show:
- profile photo
- experience
- skills/services
- ratings
- verification status
- flexible daily rate
- service area
- portfolio/event photos
- map link

The release includes clearly labelled sample listings so a new deployment does not look empty before real professionals publish profiles. Sample listings are not presented as real users.

## Commercial model

- Customer access: FREE
- Agency access: FREE
- Staff Pro: ₹199 / 3 months (optional) for Waiter, Captain, Butler, Manager, Cook and Housekeeping
- No fixed minimum staff daily rate
- Staff/agency professionals set their own rates
- EveFind booking commission: 10% of the staff service amount
- No additional EveFind service fee or GST is added by the platform

## Verification

Offline UIDAI e-KYC XML/ZIP upload remains available for Staff and Agency profiles. Verification is independent of Staff Pro membership.

## Theme

The existing EveFind green, gold and premium hospitality visual language is retained throughout the site.


FINAL FLOW/UI PASS: Hero presentation uses a separate premium caption card instead of text floating over the image. Feature pills are now real buttons with explicit destinations. Demo booking actions are explicit and non-deceptive. Role dashboards remain separated.
