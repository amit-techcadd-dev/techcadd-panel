# Student app API

JSON API for the student mobile app (Flutter). Base URL: `<APP_URL>/api/app`. Students only; staff are refused.

## Calls and answers

- Send JSON bodies with `Content-Type: application/json`. Uploads use `multipart/form-data`.
- After sign-in, send the token on every call: `Authorization: Bearer <token>`. No cookies are used.
- A successful answer looks like `{ "ok": true, "data": ... }`.
- A failed answer looks like `{ "ok": false, "error": "message to show", "code": "..." }`, with a 4xx status. `error` is written for the student, so the app can show it as it is.
- The app reacts to these `code` values:
  - `unauthorized` (401): the token was signed out, the password changed, or the login was deactivated. Delete the stored token and show sign-in.
  - `must_change_password` (403): show the change-password screen. `POST /auth/change-password` is the only call that works until the password is changed.
  - `not_student` (403): a staff login. Staff use the web panel.
  - `rate_limited` (429), `wrong_code`, `challenge_expired`, `bad_request`, `not_found`.
- A token lasts 30 days. Keep it in secure storage (for example `flutter_secure_storage`). When it runs out, sign in again.

## Signing in

| Method | Path | Body | Data |
|---|---|---|---|
| POST | `/auth/login` | `{ email, password }` | `{ token, expiresAt, mustChangePassword, user: { name, email, branch } }`, or `{ twoFactor: true, challenge, sentTo }` when two-step sign-in is on |
| POST | `/auth/verify` | `{ challenge, code }` | same as a sign-in with a token |
| POST | `/auth/resend-code` | `{ challenge }` | `{ challenge, sentTo }` (use the new challenge) |
| POST | `/auth/change-password` | `{ current, next }` | `{ token, expiresAt }` (replace the stored token; other devices are signed out) |
| POST | `/auth/forgot-password` | `{ email }` | `{ sent: true }` (a reset link is e-mailed) |
| POST | `/auth/logout` | none | `null` (this token stops working at once) |

Passwords need at least 10 characters, with a letter and a number.

## The student

| Method | Path | Body | Data |
|---|---|---|---|
| GET | `/me` | none | name, email, phone, branch, `photoId`, `pending` (`photo` / `aadhaarNo` / `aadhaarCard`), `aadhaarLast4`, `birthday` (set on their birthday) |
| PATCH | `/me` | `{ name, phone }` | `{ name }` |
| POST | `/me/aadhaar` | `{ aadhaar }` | `null` (only once; after that the office makes changes) |
| POST | `/me/documents` | multipart `kind` = `photo` or `id_proof`, `file` (5 MB at most) | `{ id }` |

## Portal data

| Method | Path | Data |
|---|---|---|
| GET | `/home` | everything below in one call: `fees`, `courses`, `profile`, `announcements`, `tickets`, `notes`, `help`, `ticketCategories`, `helpKinds` |
| GET | `/courses` | per enrolment: course, branch, batches and trainers, classes and attendance, grades, syllabus (with ticks), tests, internship letters |
| GET | `/fees` | per enrolment: fee (total, paid, balance), receipts, certificate state |
| GET | `/announcements` | notices, pinned first |
| GET | `/notes` | trainers' notes for the student's batches |

| Method | Path | Body | Data |
|---|---|---|---|
| POST | `/courses/{registrationId}/topics` | `{ topicIds: [...], done: true or false }` | `null` |
| POST | `/courses/{registrationId}/project` | `{ title, tools }` | `null` |
| POST | `/courses/{registrationId}/certificate` | none | `{ reasons: [...] }` (what still blocks the certificate; empty when nothing does) |

## Tickets (help desk)

| Method | Path | Body | Data |
|---|---|---|---|
| GET | `/tickets` | none | the student's tickets |
| POST | `/tickets` | `{ category, subject, body, registrationId? }` (category keys come from `ticketCategories`) | `{ id, ticketNo }` |
| GET | `/tickets/{id}/messages` | none | the thread, oldest first |
| POST | `/tickets/{id}/messages` | `{ body }` | `null` |
| POST | `/tickets/{id}/close` | none | `null` |
| POST | `/tickets/{id}/rate` | `{ rating: 1-5, note? }` | `null` |

## Help from trainers

| Method | Path | Body | Data |
|---|---|---|---|
| GET | `/help` | none | requests and the trainers who offered help |
| POST | `/help` | `{ kind, title, details, registrationId? }` (kind keys come from `helpKinds`) | `{ id }` |
| POST | `/help/{id}/choose` | `{ trainerId }` | `null` |
| POST | `/help/{id}/close` | `{ outcome: "done" or "cancelled" }` | `null` |

## Files

`GET /files/{kind}/{id}` returns the file itself, not JSON. Send the same `Authorization` header.

| kind | id comes from |
|---|---|
| `document` | `/me` `photoId`, `/courses` grades `sheetDocId` |
| `note` | `/notes` `id` (when the note has a `fileName`) |
| `test-file` | `/courses` tests, then `files[].id` |
| `syllabus` | `/courses` `courseId` (when `syllabusFile` is true) |
| `receipt` | `/fees` receipts `receiptNo` (URL-encoded): the PDF, or the scanned paper slip |

These are public web pages that need no token, so the app can open them in the browser:

- certificates: `<APP_URL>/verify/{verificationHash}/certificate`
- receipt checks: `<APP_URL>/verify/receipt/{token}`

## Tests

`BASE_URL=http://localhost:3300 pnpm test:app` runs the whole API over HTTP against a running server. It uses the local database only, with the demo seed. Start the server with `MESSAGES=off SCHEDULER=off`.
