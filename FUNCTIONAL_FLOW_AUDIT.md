# EveFind Functional Flow Audit — Final Pass

## Public flow
- Home → Browse Staff
- Home → Join EveFind
- Category cards → filtered marketplace
- Marketplace → profile
- Marketplace map → external Google Maps
- Public browsing does not require login

## Role separation
- Customer → Customer Dashboard only
- Waiter/Staff → Staff Dashboard only
- Agency → Agency Dashboard only
- Customer profiles are not rendered in the public marketplace
- A signed-in account cannot silently switch roles; it must log out and choose another role

## Staff/Agency
- Edit profile
- Profile photo
- Up to four portfolio photos
- Experience, skills, services, availability
- Flexible daily rate
- Service area
- Offline Aadhaar XML/ZIP verification
- Incoming booking requests
- Accept / Decline / View customer

## Customer/Agency booking
- Browse public profiles
- View profile, photos, ratings, verification and service area
- Booking requires account only when the user actually books
- Booking total = staff service amount + 10% EveFind commission
- No fixed minimum daily rate
- No additional EveFind service fee/GST

## UI/button audit
- All static button onclick references resolve to defined functions
- Feature highlights are actionable
- Demo listings have explicit preview actions rather than pretending to be live bookings
- Modal close/back actions are wired
- Menu and footer navigation are wired
- Cache-busting version updated for the final JS/CSS

## Syntax checks
- `node --check server.js`: PASS
- `node --check script.js`: PASS
