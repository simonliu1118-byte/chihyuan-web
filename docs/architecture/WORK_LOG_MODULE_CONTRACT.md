# CY Web WorkLog Module Contract

> V0.34.13 • protected WorkLog API and shared employee sheets.
>
> Public source implements the generic configurable WorkLog capability. Chihyuan production category/platform/scoring values are runtime D1 configuration and are not source-code defaults.

## 1. Core lifecycle

The canonical WorkLog lifecycle remains:

```text
created
  -> submit review
pending_review
  -> review
reviewed
```

Owner-controlled reversal:

```text
pending_review
  -> withdraw review
created
```

Reviewer-controlled reversal:

```text
reviewed
  -> cancel review
pending_review
```

Reviewer-controlled return (V0.34.11):

```text
pending_review
  -> return with a required reason
created
```

Workflow states are fixed application semantics; configurable WorkLog labels/categories/platforms are not workflow-state definitions.

## 2. Ownership and access

A newly created WorkLog belongs to the authenticated employee creating it. The browser does not choose an arbitrary technical employee identity for ordinary creation.

Initial ordinary permissions:

- owner may create and edit while `created`;
- owner may submit `created -> pending_review`;
- owner may withdraw `pending_review -> created`;
- authorized reviewer may review `pending_review -> reviewed`;
- authorized reviewer (never the owner) may return `pending_review -> created` with a reason;
- authorized reviewer may cancel `reviewed -> pending_review`;
- owner or explicitly authorized administrator may hard-delete while still `created`;
- ordinary users see their own WorkLogs; cross-employee search/read requires a separate authorized capability.

Server authorization remains authoritative regardless of menu/button visibility.

## 3. Work days

`work_days` is required and must be greater than zero. It is stored as canonical scaled4 and is independent from `date_from/date_to`.

CY Web never derives or silently overwrites Work Days from the calendar-day count.

During review, the reviewer may correct Work Days. The review Audit event preserves the old/new Work Days when a correction occurs, and the corrected value is used for the finalized average-daily-score calculation.

## 4. Entries and configurable categories/platforms

WorkLog content is normalized into `work_log_entries` and `work_log_entry_categories`; the Legacy JSON content blob is not reproduced.

Each entry has:

- stable entry type code;
- optional content;
- zero or more configured platforms (at most 10);
- zero or more configured categories;
- category quantities where applicable;
- review remark / review score only after review activity.

A generic category has an Admin-configured `input_mode`:

- `boolean` — stored entry quantity is exactly 1;
- `quantity` — a positive scaled4 quantity is supplied.

Business logic does not infer behavior from Chihyuan-specific display names.

The UI calls a category 「工作類型」: each entry picks the type first and then fills 「工作內容」.

### Platforms (V0.34.13)

`work_log_entry_platforms` holds the platforms of an entry in selection order; `work_log_entries.platform_id` keeps the first one for compatibility and is read only when an entry has no link row. New selections must be active; a platform since deactivated may stay on a WorkLog that already has it. A platform has an optional display colour (`work_log_platforms.color`) used for its pill; the source only offers a generic palette and seeds no platform or colour assignment.

### Log type (V0.34.11)

`work_log_types` (code, name, sort order, active) is the Admin-configured 「日誌類型」 list; `work_logs.type_code` stores the code. While at least one type is active, a new or changed `type_code` must be an active code; an edit may keep the stored value (legacy value or a type since deactivated). With no active type the log uses the fixed 「日誌」. Values that are not in the list are displayed as stored.

## 5. Public-source configuration boundary

Public source may contain generic configuration schemas, validation and UI mechanics. It must not seed Chihyuan's real production:

- log type and category names;
- platform names;
- score values;
- target/minimum averages;
- descriptions/notes.

Those values are entered/maintained in the deployment environment by authorized administration.

The WorkLog service exposes configuration reads for entry/review UI. Final Admin mutation UI/service is completed with the Settings/Admin module rather than hard-coded into the WorkLog page.

## 6. Draft editing

Only `created` WorkLogs allow ordinary content editing.

Updating a created WorkLog replaces its current normalized entry/category projection transactionally and increments `revision`. Ordinary draft edits retain latest-modifier/time metadata and do not create field-by-field Audit history.

## 7. Submit / withdraw

`created -> pending_review` and `pending_review -> created` are explicit workflow actions and create Shared Audit events.

Submitting locks ordinary owner content editing until the owner explicitly withdraws the review request or a reviewer returns it.

Return (V0.34.11): a reviewer under the same rule as confirmation (WorkLog access, administrator, not the owner) returns a `pending_review` record to `created` with a required reason (at most 1000 characters) and optimistic revision. `returned_by`, `returned_at` and `return_reason` are shown on the draft as 「主管退回：理由（退回人，時間）」. Submitting again clears all three; the history stays in the `work_log.review.returned` Audit event. The database allows a return reason only on a `created` record.

## 8. Review

Review is an explicit authorized action over a `pending_review` WorkLog.

Reviewer input includes:

- optionally corrected Work Days;
- optional per-entry review remark;
- optional per-entry score;
- optional overall review remark.

Blank entry score is treated as no entered score and contributes zero to the total, matching the proven Legacy review behavior without inventing automatic score assignment.

Final score is the sum of entered per-entry scores. `average_daily_score` is:

```text
final_score / work_days
```

Both are stored at scaled4 precision. Average division uses deterministic nearest-scaled4 rounding (half away from zero) because an arbitrary ratio may not be exactly representable at four decimals. This is a score representation rule, not a SMART ERP monetary rounding rule.

The review transition stores:

- reviewer;
- review timestamp;
- overall remark;
- finalized final score;
- finalized average daily score;
- per-entry review remarks/scores;
- structured review Audit.

Per BD-012, later scoring-configuration changes do not recalculate the active finalized result.

## 9. Cancel review

Per BD-051, cancel review is a controlled action:

```text
reviewed -> pending_review
```

It clears the currently effective:

- reviewer/timestamp;
- overall review remark;
- finalized score/average;
- per-entry review remarks/scores.

The cancellation itself creates structured Shared Audit with the status transition. The cancelled score payload does not require a second review-version history table or full score snapshot.

A later re-review creates the new current finalized result.

## 10. Statistics

Historical statistics read the stored finalized WorkLog results only. They do not recalculate old reviewed WorkLogs from current scoring configuration.

The initial statistics contract returns:

- reviewed WorkLog count;
- total Work Days;
- total finalized score;
- weighted average daily score (`sum(final score) / sum(work days)`);
- bounded per-WorkLog time-series points.

Ordinary users are limited to their own statistics unless cross-employee reporting permission is granted.

## 11. Internal identity

0112 rebuilds work_logs and its two child tables without work_log_ref. All row IDs and associations remain intact. Earlier backups discard only the retired reference on import. The log-level note is independent of entry notes and the optional supervisor comment.

## Optional scoring and mandatory review

Migration 0112 snapshots app_members.worklog_scoring (off by default) into work_logs.scoring_enabled on insert. Existing records keep scoring. Unscored reviews store zero only for compatibility with the original review constraint. Public results return null scores and statistics exclude these logs. A single list shows the owner’s logs or, for administrators, all employees with a filter. Only another administrator with WorkLog access may confirm an employee’s pending record. Confirmation accepts an optional supervisor comment and locks edits. The owner can read the confirmation name, time and comment. Only the owner can withdraw a pending record. The reviewer may instead return a pending record for editing (section 7). Cancelling a confirmation requires a reason and cannot be done by the owner. Work item notes are separate from reviewer remarks.

Legacy readable-ID formatting is not a relational identity contract.

## 12. Runtime gate

Protected WorkLog HTTP routes remain blocked on the existing gates:

- Shared Identity browser-session provider;
- app/module permission mapping;
- local/dev D1 migration acceptance;
- Worker typecheck/build/smoke acceptance.

No production D1/Worker/DNS/backup resource is changed by this foundation.
