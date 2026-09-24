# Enterprise Multi-Branch Institute ERP System Blueprint

## Executive Summary

This architecture blueprint outlines a 20-year strategic roadmap for a high-performance, multi-branch educational ERP system. The solution is engineered for multi-tenancy, strict data isolation, and operational automation. Key features include automated fee management, a high-conversion lead CRM, and tamper-proof e-certificates verified via cryptographic hashing. By utilizing Coolify for self-hosting, the institute ensures complete data sovereignty, zero platform lock-in, and significant long-term infrastructure cost savings

---

## 1. 20-Year Future-Proof Tech Stack (Coolify Self-Hosted)

The system leverages a modern, modular stack designed for scalability and maintainability.

- **Deployment Platform:** Coolify deployed on Bare-Metal VPS or Dedicated Cloud (Hetzner, AWS, or DigitalOcean). Provides native Docker container orchestration, automated SSL management, and Git-based deployment workflows.
- **Frontend Layer:** Next.js utilizing the App Router, Server Components, and Streaming SSR. Built with Tailwind CSS and shadcn/ui for a responsive, high-performance user experience.
- **Backend Architecture:** NestJS (TypeScript) or Go (Golang) adhering to Clean/Hexagonal Architecture to keep business logic independent of external frameworks.
- **Primary Database:** PostgreSQL 16+ implementing Row-Level Security (RLS) for robust tenant isolation and JSONB for schema flexibility.
- **Caching & Queue Worker:** Redis paired with BullMQ for handling asynchronous tasks like PDF compilation, e-certificate generation, and automated notification triggers.
- **Object Storage:** Self-hosted MinIO o S3 for secure storage of student documentation, receipts, and digital assets.

---

## 2. Multi-Branch Role-Based Access Control (RBAC) Matrix

Data security is enforced through a strict hierarchy, ensuring staff members only access information pertinent to their specific branch and responsibilities.

| Role | Primary Responsibilities | Data Access Scope |
|---|---|---|
| Super Admin | Global analytics, master catalogs, payroll, and branch creation. | Consolidated cross-branch access. |
| Branch Manager | Branch operations, batch allocations, and local approval workflows. | Single branch (inclusive of all local data). |
| Counselor | Lead capture, follow-up scheduling, and inquiry conversions. | Assigned leads and branch inquiries only. |
| Accountant | Fee collection, tax invoicing, and trainer payouts. | Financial records for specific branch. |
| Trainer | Batch scheduling, attendance, and student performance grading. | Assigned batches and student lists. |
| Student | Self-service fee payment, timetable access, and certificate downloads. | Individual personal and academic data. |

---

## 3. Core Functional Modules

### A. Lead CRM & Inbound Pipeline

The CRM acts as the primary growth engine, featuring:

- Webhook integrations with Meta Ads and Google Ads for real-time lead capture.
- Telecaller SLA monitoring with automatic escalation for delayed follow-ups.
- Centralized historical timelines for every inquiry, including call recordings and demo status.

### B. Admissions & Student Lifecycle

- Digital enrollment workflows capturing biometric or government identification data.
- Auto-generation of Unique Student Registration Numbers (e.g., `REG-2026-LDH-0042`).
- Standardized protocols for inter-branch transfers, preserving academic and financial history.

### C. Smart Fee & Receipt Engine

The engine facilitates flexible payment models including upfront, installment, and milestone-based EMIs.

- Native integration with payment gateways like Razorpay, Cashfree, or Stripe.
- Automated generation of tamper-resistant, sequential PDF receipts with verification QR codes.
- Multi-channel notification triggers for upcoming dues and overdue alerts via WhatsApp, SMS, and Email.

### D. Cryptographically Verifiable E-Certificates

A dedicated module for issuing digital credentials that are impossible to forge.

- **Dynamic Builder:** SVG-based template engine for branded certificates.
- **Verification:** Each certificate carries a unique cryptographic hash and a public verification URL.
- **Security Lock:** System-level logic prevents certificate issuance if fees are outstanding or attendance is below the mandatory threshold (e.g., 80%).

---

## 4. Multi-Tenant Database Schema Architecture

The relational design utilizes PostgreSQL to maintain data integrity across multiple physical locations.

| Table Name | Primary Purpose | Key Fields |
|---|---|---|
| `branches` | Defines physical institute locations. | `id, name, gstin, address, is_active` |
| `users` | Staff and administrator profiles. | `id, branch_id, role, password_hash` |
| `courses` | Educational product catalog. | `id, title, base_fee, duration_weeks` |
| `leads` | Sales pipeline entries. | `id, source, assigned_to, status, next_follow_up` |
| `admissions` | Active enrollment records. | `id, student_id, course_id, enrollment_no` |
| `fee_installments` | Scheduled payment tracking. | `id, admission_id, amount, due_date, status` |
| `fee_receipts` | Immutable transaction logs. | `id, receipt_no, transaction_ref, pdf_url` |
| `certificates` | Digital credentials. | `id, verification_hash, issue_date, is_revoked` |
| `audit_logs` | Security and compliance tracking. | `id, user_id, action, metadata, ip_address` |

---

## 5. Phased Implementation Roadmap

1. **Phase 1 (Weeks 1-3):** Core infrastructure deployment via Coolify. Setup of CI/CD pipelines and PostgreSQL schema with Row-Level Security (RLS) policies.
2. **Phase 2 (Weeks 4-7):** Deployment of the Lead CRM and Admission modules. Integration of payment gateways and the automated PDF receipt engine.
3. **Phase 3 (Weeks 8-10):** Rollout of academic modules including trainer dashboards, attendance tracking, and the cryptographic e-certificate system.
4. **Phase 4 (Weeks 11-12):** Executive dashboarding for multi-branch reporting, full system security hardening, and production go-live.

---

## 6. Advanced Operational & Lifecycle Modules

This section details the sophisticated operational layers designed to optimize lead conversion, student engagement, and automated credentialing.

### A. Dynamic Counseling & Walk-in Desk

A streamlined front-office module to manage physical inquiries and counselor productivity:

- Automated token dispensing and intelligent routing to available counseling counters.
- Integrated career counseling questionnaires and diagnostic skill-gap assessments.
- Granular analytics tracking session durations, counselor-to-admission ratios, and individual conversion performance.

### B. Demo Class & Trial Scheduling Engine

- Automated trainer slot matching based on real-time availability and course expertise.
- Automated pre-demo triggers via WhatsApp/SMS containing classroom directions or virtual links.
- Instant post-demo feedback collection via mobile-first interfaces for both students and trainers.
- SLA-driven follow-up tasks auto-assigned to counselors within 2 hours of demo completion.

### C. Intelligent Follow-up & Re-engagement System

- Multi-stage lead pipeline management: Hot, Warm, Cold, Lost, and Dormant.
- Call disposition tagging (e.g., 'Fee Issue', 'Distance Issue', 'Deciding with Parents') to inform marketing strategy.
- Auto-escalation logic: 'Hot' leads uncontacted past the scheduled time are instantly flagged to the Branch Manager.

### D. Student Lifecycle & Automated Anniversary Engine

- Cron-based daily scheduler for staff/student birthdays and course enrollment anniversaries.
- Personalized WhatsApp/SMS wishes with dynamic branded graphics and time-bound perk codes (e.g., 10% discount on next module).

### E. Student Self-Service Certificate Request Pipeline

- Automated 3-tier validation: 1) Zero balance fee status, 2) ≥ 80% attendance, 3) Trainer-approved capstone project.
- Real-time transparency: Students see exactly which blocking reason (e.g., "Attendance: 74%") is preventing issuance.
- Single-click digital signature clearance for Branch Managers leading to instant portal availability and multi-channel delivery.

### F. Enhanced Database Schema Additions

| Table Name | Fields / Attributes |
|---|---|
| `walkin_tokens` | `id, branch_id, visitor_name, phone, course_interest, counselor_id, status, created_at` |
| `demo_classes` | `id, branch_id, course_id, trainer_id, scheduled_at, max_capacity, status` |
| `demo_attendees` | `id, demo_id, lead_id, attended, feedback_rating, notes` |
| `follow_ups` | `id, lead_id, telecaller_id, scheduled_time, call_disposition, remarks, completed_at` |
| `certificate_requests` | `id, student_id, course_id, status (PENDING, APPROVED, REJECTED), rejection_reason, cleared_by, requested_at, approved_at` |
| `automated_wishes_log` | `id, user_id, wish_type, sent_at, channel (WHATSAPP/SMS), status` |

---

## 7. Enterprise Integrations, Campaign Engine & Advanced Intelligence

This section outlines the architectural specifications for the API ecosystem, marketing automation, and intelligence layers required for enterprise-scale operations.

### 1. Third-Party Integrations & API Ecosystem

- **Communication APIs:** Official WhatsApp Cloud API (Meta Business Platform), Twilio / Kaleyra / MSG91 for transactional SMS, and SendGrid / Amazon SES for transactional email delivery.
- **Payment Gateways & Auto-Reconciliation:** Razorpay Route & Sub-merchants for automated branch split payouts; Cashfree auto-collect virtual accounts (dedicated UPI IDs per student) for instant reconciliation; Stripe for international student payments.
- **Biometric Attendance & Hardware APIs:** ZKTeco / Matrix biometric device integration via webhook/listener for real-time punch-in data synchronization to student and trainer logs.
- **Virtual Class & Webinar APIs:** Zoom SDK / Google Meet API for automated meeting creation linked to demo sessions and hybrid/online batches.
- **Accounting & Tax Sync:** Bi-directional sync with Tally ERP or Zoho Books via API for automated daily cashbook updates and GST ledger compliance.

### 2. Dynamic Discount & Marketing Campaign Engine

- **Campaign Builder:** UI for creating festive, seasonal, or referral campaigns (e.g., Diwali 30% Off, Early Bird Registration, 40% Off New Batch).
- **Coupon & Voucher Rule Engine:** Supports course-specific discounts (e.g., Flat Rs 5,000 off on Full-Stack Web Dev only), time-bound/branch-specific vouchers (e.g., valid only at Ludhiana branch for 7 days), usage limits, minimum cart values, and mandatory manager approval for discounts exceeding 25%.
- **Campaign Attribution & ROI Tracking:** Unique UTM and QR-code tracking for every flyer, hoarding, or digital ad to measure revenue generated per marketing dollar spent.

### 3. Event & Workshop Management Hub

- Dedicated engine for offline/online workshops, masterclasses, and hackathons.
- Public landing pages with self-registration and instant entry pass generation with attendee QR tickets.
- Real-time check-in scanner app for venue staff.
- Post-event automated participation e-certificate issuance and hot lead pipeline conversion.

### 4. Advanced Issue Ticketing & Resolution Helpdesk

- **Internal Ticketing:** Multi-category tracking for academic doubts, fee discrepancies, hardware/lab issues, and branch transfer requests.
- **SLA & Escalation:** Automated timers following a 3-tier matrix: Level 1 (Staff/Trainer) → Level 2 (Branch Manager) → Level 3 (MD/Super Admin).
- **Feedback:** Post-resolution satisfaction scoring and rating analysis.

### 5. Gamification, Leaderboards & Multi-Dimensional Filters

- **Telecaller & Counselor Leaderboards:** Performance metrics including conversion percentages, call volumes, and target achievements.
- **Trainer Excellence Index:** Monitoring batch completion rates, feedback ratings, and dropout trends.
- **Student Academic Leaderboards:** Rankings based on assignment scores, mock test results, and attendance badges.
- **Multi-Dimensional Filter Engine:** Deep-dive analytics filtered by course category, branch, batch timing, lead source, and fee dues aging buckets (0-15, 16-30, 30+ days).

### 6. Additional Database Schema Extensions

| Table Name | Fields / Attributes |
|---|---|
| `campaigns` | `id, branch_id, name, code, discount_type, discount_value, max_discount, min_amount, valid_from, valid_to, applicable_courses, is_active` |
| `events` | `id, branch_id, title, event_type, start_time, end_time, venue, banner_url, ticket_fee, max_seats` |
| `event_registrations` | `id, event_id, name, phone, email, ticket_qr, checked_in, checked_in_at` |
| `tickets` | `id, branch_id, student_id, category, priority, subject, description, status, assigned_to, resolved_at, resolution_rating` |
| `biometric_punches` | `id, branch_id, user_id, device_id, punch_time, verification_mode` |
| `integration_configs` | `id, branch_id, service_name, credentials_encrypted, webhook_secret, is_active` |

---

## 8. 15-Day Execution Plan (MVP Build-Out)

**Goal:** Take the repo from its current state (bare Next.js 16 + Tailwind + shadcn/ui scaffold, no backend/database yet) to a working, deployable **core ERP system** — Sections 1–5 of this blueprint — in 15 working days. Sections 6 & 7 (walk-in desk, gamification, events, ticketing, biometric, Tally sync, etc.) are **Phase 2, post-Day-15** — layered on once the core is live and stable.

### Sprint tech decisions (to move fast inside the existing scaffold)

| Area | Decision | Why |
|---|---|---|
| Backend | Next.js Route Handlers + Server Actions (no separate NestJS/Go service yet) | Repo is already Next.js-only; a second service adds deploy/ops overhead the 15-day window can't absorb. Revisit as a dedicated NestJS/Go service post-MVP if load demands it. |
| ORM / DB | Drizzle ORM + PostgreSQL 16 (Docker locally, same Postgres image on Coolify for prod) | Type-safe, migration-friendly, works well with RLS policies written as raw SQL. |
| Auth | Auth.js (NextAuth) credentials provider, JWT session carrying `user_id, role, branch_id` | Fastest path to role+branch-aware sessions without building auth from scratch. |
| Queue/Cache | Deferred to Day 9+ (BullMQ + Redis) only for receipt PDFs & notifications | Avoid provisioning Redis before there's a job to run. |
| File storage | Local `/public/uploads` for MVP, swap to MinIO/S3 client at Day 14 hardening pass | Unblocks UI work without waiting on object storage setup. |

If you'd rather start with the NestJS/Go split from Section 1 immediately, say so and this plan gets re-sequenced — that adds roughly 2–3 days for service scaffolding and inter-service auth before module work can start.

### Day-by-day plan

| Day | Focus | Deliverables |
|---|---|---|
| **1** | Foundations | Docker Compose for Postgres+Redis; Drizzle setup + config; env vars (`.env`, `.env.example`); base folder architecture (`app/(auth)`, `app/(dashboard)/[role]`, `lib/db`, `lib/auth`); app shell with shadcn sidebar/topbar per role; ESLint/Prettier. |
| **2** | Core schema & multi-tenancy | Migrations for `branches`, `users`, `courses`, `audit_logs`; PostgreSQL RLS policies scoped by `branch_id`; seed script (1 Super Admin, 2 demo branches, sample courses). |
| **3** | Auth & RBAC | Auth.js credentials login, password hashing (bcrypt/argon2), session with `role`+`branch_id`; middleware route guards per the RBAC matrix (Section 2); protected layouts for each role; audit log write on login/logout. |
| **4** | Branch & user management | Super Admin CRUD UI for branches; user management (create/edit staff, assign role + branch); own-profile settings page; audit_log entries on all writes. |
| **5** | Course catalog & batches | Course CRUD (title, base_fee, duration_weeks); batch entity (course_id, trainer_id, schedule, capacity); branch-scoped catalog views. |
| **6** | Lead CRM | `leads` table + pipeline UI (Hot/Warm/Cold/Lost/Dormant); manual lead entry + assignment to counselor; follow-up scheduling; one real webhook endpoint (Meta or Google Ads, whichever the institute actually runs) with signature verification. |
| **7** | Admissions | Admission workflow UI; `admissions` table; auto-generated registration number (`REG-{year}-{branchCode}-{seq}`); lead → admission conversion action; inter-branch transfer stub (data copy, not full workflow yet). |
| **8** | Fee engine — plans | `fee_installments` schema + installment/EMI plan generator off a course's `base_fee`; accountant-facing fee dashboard (upcoming/overdue by branch); due-date computation logic. |
| **9** | Fee engine — payments & receipts | Razorpay (or Cashfree) sandbox integration for one payment flow; `fee_receipts` table; PDF receipt generation with sequential receipt numbers + verification QR (BullMQ+Redis job introduced here). |
| **10** | Notifications | Adapter layer for WhatsApp Cloud API / SMS (Twilio or MSG91) / Email (SendGrid or SES) behind one interface; overdue-fee reminder job; templated messages; notification log table. |
| **11** | E-certificates | SVG certificate template + branded render pipeline; `certificates` table with `verification_hash`; public `/verify/[hash]` page; issuance gate enforcing zero-balance + ≥80% attendance before generation. |
| **12** | Attendance & trainer dashboard | Attendance marking UI per batch/session; basic performance/grading entry; trainer dashboard (today's batches, pending grading, attendance %). |
| **13** | Executive dashboard & analytics | Super Admin cross-branch dashboard (leads, admissions, revenue, dues-aging buckets); Branch Manager single-branch dashboard; Section 5's Phase-4 reporting scope, MVP-sized. |
| **14** | Security hardening | RLS policy audit against the full RBAC matrix; input validation (zod) on every mutation; rate limiting on auth + webhook endpoints; move file storage to MinIO/S3 client; secrets review; staging deploy to Coolify. |
| **15** | UAT & go-live | End-to-end walkthrough of: lead → demo/admission → fee payment → receipt → certificate, for every role; bug triage and fixes; deployment runbook; production go-live checklist and cutover. |

### Explicitly out of scope for Day 1–15 (Phase 2 backlog)

- Walk-in desk & token dispensing, career counseling questionnaires (Section 6A)
- Demo/trial scheduling automation, biometric attendance hardware integration (Section 6B, 7)
- Birthday/anniversary automation engine (Section 6D)
- Campaign & discount engine, event/workshop hub, ticketing helpdesk, gamification/leaderboards (Section 7.2–7.5)
- Tally/Zoho Books accounting sync, Zoom/Meet webinar API (Section 7.1)

### Definition of done for Day 15

- Every role in the RBAC matrix can log in and see only their scoped data.
- A lead can be walked end-to-end to a paid, receipted admission and an issued, publicly verifiable certificate.
- RLS policies are enforced at the database level, not just in application code.
- The app runs on a Coolify-deployed staging environment from a Git push.
