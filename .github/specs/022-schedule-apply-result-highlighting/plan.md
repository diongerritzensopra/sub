# Implementation plan: Schedule apply result highlighting

## Feature and spec reference

- **Feature:** Schedule apply result highlighting
- **Specification:** `.github/specs/022-schedule-apply-result-highlighting/spec.md`

## Scope and assumptions

### In scope

- Highlight the SAP timesheet hour-entry field for each date reported as applied or failed by the existing apply result.
- Use green plus a non-color success cue for applied dates, and red plus a non-color warning cue for failed dates.
- Replace highlights from the previous apply, leave dates absent from the result unmarked, and let a page reload clear the DOM-only highlights.
- Preserve the current popup summary and schedule submission behavior.

### Out of scope

- Changing how dates are determined as applied or failed, how SAP submission works, or how the popup summary is worded.
- Persisting highlights across page reloads or adding extension storage or message types for apply results.
- Highlighting fields unrelated to the selected schedule's returned result.

### Assumptions

- The existing `appliedDates` and `failedDates` arrays remain the authoritative result contract; the page renderer must consume these exact date lists.
- The SAP timesheet page and its active UI5 iframe are accessible to the injected MAIN-world function, as they already are for the existing model-reading and autofill functions.
- A field that cannot be reliably associated with a result date is left unmarked; it must not cause another date's field to be highlighted.

## Architecture overview

The popup's existing apply flow already obtains per-date outcomes from the UI5 autofill call and uses them to render the persisted popup summary. Add a second, DOM-only operation through the same MAIN-world scripting boundary, passing those outcome arrays unchanged. The injected function resolves only the SAP hour-entry fields for those dates, clears extension-owned markings from any previous result, and applies a color and a visible status cue. Page reload naturally removes these transient DOM changes.

```mermaid
flowchart LR
    User[User applies one schedule] --> Actions[Popup apply action]
    Actions --> Apply[Schedule apply orchestration]
    Apply --> Autofill[Existing UI5 autofill]
    Autofill --> Outcome[Applied and failed date arrays]
    Outcome --> Summary[Existing popup apply summary]
    Outcome --> Bridge[UI5 scripting bridge]
    Bridge --> Injected[MAIN-world result highlighter]
    Injected --> Resolver[Resolve matching SAP date fields]
    Resolver --> Mark[Green success / red failure + non-color cue]
    Mark --> Page[SAP timesheet page]
```

## Technical approach

### Design and key decisions

- Add a self-contained, serializable UI5 main-world function dedicated to displaying apply outcomes. Keep page/DOM access inside this function rather than introducing DOM selectors into popup code or the service worker.
- Add a thin `chrome.scripting.executeScript` wrapper that passes the exact applied and failed date arrays. Use the existing injected-function pattern and return an explicit result so inability to mark the page can be reported without changing the apply outcome.
- Invoke the highlighter as part of the schedule apply orchestration after the final applied/failed lists have been determined, including the existing error-to-failed-date mapping. Clear old extension-owned markers before applying the new result, including when the new result has no highlightable dates.
- Resolve each date against the rendered SAP month table: read the day number from `td[aria-colindex="1"]` in rows matching `tr[id*="idMonthTable"][data-sap-ui][role="row"]`, combine it with the `projectsmodel` month/year, and confirm the date exists in the current project's `oTimeSheet`. Target the regular-hours input in `td[aria-colindex="4"] .sapMTimePicker input[aria-roledescription="Time Input"]`, as shown by the supplied SAP row example. Avoid matching solely by row order or changing field values; if this markup contract is absent, leave the field unmarked and report it as unmatched.
- Apply extension-owned success/failure classes or attributes and add a visible check/warning marker or equivalent text cue. Include a text/accessible status cue so the distinction does not depend on color. Do not overwrite SAP-owned styles or labels; remove only extension-owned markings when replacing a result.
- Keep markings visible if SAP replaces table rows after submission by observing timesheet DOM mutations and reapplying the same date/status map. Disconnect the observer on the next apply or page unload.
- Keep highlighting failures separate from schedule outcome failures: preserve the popup's authoritative applied/failed summary and surface a distinct warning when the page-marking operation cannot complete.

### Data and interface contracts

- Reuse `appliedDates: string[]` and `failedDates: string[]` from the existing `Ui5AutofillResult` and `ScheduleAutofillSummary`; dates remain ISO `YYYY-MM-DD` strings.
- Add a small typed highlight request/result contract local to the UI5 scripting area if needed. The request contains only the two date arrays; the result indicates whether marking completed and may carry an error message.
- No shared runtime message, persistent storage, manifest permission, schedule model, or apply-summary contract change is required.

### Behavior and error handling

- For every date in `appliedDates`, mark only its corresponding hour-entry field as successful; for every date in `failedDates`, mark only its corresponding field as failed.
- Clear previous extension-owned markings before applying a new result. Dates missing from both lists remain unmarked. If no fields correspond to the result, do not mark unrelated fields and leave the popup summary available.
- A missing UI5 context, unresolved field, or script result must not convert successful SAP submissions into failed dates or discard their popup summary. Surface a separate page-highlighting warning in the popup while retaining the apply result.
- Do not keep marks in extension storage or recreate them after a full page reload. The next apply replaces the previous extension-owned marks.

## Affected files and responsibilities

| File or area                                                                   | Responsibility and planned changes                                                                                                                                                                      |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/popup/ui5-main-world.ts`                                                  | Add the self-contained field-resolution and DOM-highlighting operation, with safe clearing/replacement and non-color status cues. Keep it compatible with serialization into the SAP page's MAIN world. |
| `src/popup/ui5-scripting.ts`                                                   | Add the typed wrapper that injects the highlighter and returns an explicit success/error result.                                                                                                        |
| `src/popup/schedule-apply.ts`                                                  | Pass the final applied/failed dates to the highlighting bridge after the existing autofill result is normalized; keep result lists used for highlighting identical to those used by the popup summary.  |
| `src/popup/popup-actions.ts`                                                   | Surface a distinct warning if page highlighting fails without rewriting the applied/failed summary or reporting a false submission failure.                                                             |
| `src/popup/ui5-main-world.test.ts`                                             | Test date-to-field matching, success/failure cues, safe replacement, missing dates, and no unrelated-field marking using a representative SAP/UI5 DOM fixture.                                          |
| `src/popup/ui5-scripting.test.ts`                                              | Test request serialization, result propagation, and missing/failed injected results.                                                                                                                    |
| `src/popup/schedule-apply.test.ts`                                             | Verify final outcome dates, including apply-error mapping and empty results, are passed to the highlighter unchanged.                                                                                   |
| `src/popup/popup-actions.test.ts` and/or `src/popup/popup.integration.test.ts` | Verify highlighting errors are surfaced separately while the existing result summary remains intact.                                                                                                    |

## Implementation milestones

### Milestone 1: Resolve and mark SAP date fields

- Inspect the live SAP timesheet DOM/UI5 controls and identify a stable, date-based association to each hour-entry field; document the selector/control invariant in the implementation tests.
- Implement the self-contained main-world highlighter and its scripting bridge.
- Add focused tests for matching, marking, clearing, non-color cues, missing targets, and injected-result failures.

#### Progress

- [x] Confirmed the SAP month-row/date-cell/regular-hours-field structure from the supplied DOM example and encoded that contract in the selector and test fixture.
- [x] Added the self-contained highlighter and typed MAIN-world scripting bridge.
- [x] Added tests for mixed results, non-color cues, safe replacement, missing fields, empty results, and missing SAP context.

#### Completion criteria

The injected function marks only the date-matched fields with green/success and red/failure states, includes non-color cues, clears its prior markings, and safely leaves unrelated fields untouched. The bridge exposes a typed, explicit result.

### Milestone 2: Wire final outcomes into the page and validate the flow

- Call the highlighter with the same normalized result arrays used to create the popup summary, including failed dates generated by existing error handling.
- Surface highlighter errors independently from SAP submission and apply-result status.
- Clear old markers before project navigation, reapply markers after SAP row rerenders, and disconnect the observer on replacement or page unload.
- Add orchestration/UI tests for mixed outcomes, no highlightable dates, replacement, rerendering, and highlighting failure; run relevant tests, build, and formatting checks.

#### Progress

- [x] Clear prior marks before navigation and pass the final normalized success/failure date lists to the page highlighter.
- [x] Surface page-marking failures as a separate popup warning without altering the apply summary or submission outcome.
- [x] Reapply marks after SAP row replacement and clean up the observer on another apply or page unload.
- [x] Add mixed-result, empty-result, injection-failure, rerender, popup-warning, and integration coverage.

#### Completion criteria

The popup summary and timesheet-page markings use the same date/status lists; new results replace old markers; page reload removes markers; highlighting failure does not alter the actual apply result and is visible to the user.

## Testing and validation

### Unit tests

- Exercise deterministic ISO-date-to-SAP-field resolution for dates that succeeded, failed, and were absent from both result arrays.
- Verify green/red treatments are paired with visible, non-color success/warning indicators and do not modify input values.
- Verify replacement removes only extension-owned markers and handles missing/unresolvable fields without marking unrelated rows.
- Verify the scripting bridge passes arrays unchanged and handles a missing result or explicit failure.
- Verify schedule orchestration passes final normalized outcomes to the highlighter, including submission errors and empty result sets.

### Integration or UI tests

- Exercise a mixed-success schedule through the popup apply flow and assert the same dates/statuses are sent to the page highlighter and shown in the popup summary.
- Exercise a subsequent apply and confirm the old page markers are replaced; verify the popup still shows its result if page highlighting fails.
- Manually validate against SAP My Timesheet that the visible field association remains correct for project and general-hours targets and that marker rendering survives SAP's post-submit refresh.
- Reload the timesheet page and confirm the DOM-only markers are cleared.

### Other checks

- Run the focused Vitest files for UI5 main-world, UI5 scripting, schedule apply, and popup action/integration behavior.
- Run `npm run build` and `npm run format:check`.

## Security, privacy, and reliability

### Security and privacy

The feature adds no new permissions, external communication, or persistent data. It passes only date strings from the existing apply result into a function injected into the already-authorized SAP tab. Validate the date-to-field association and use DOM APIs/text nodes rather than interpreting result data as HTML.

### Reliability

Keep the injected operation self-contained and isolated from popup result computation. Failure to resolve or mark page fields must not change the result of SAP submission; report the display failure separately. Clear only extension-owned markers, and do not alter user-entered hours or SAP-owned styling/state. A document-scoped mutation observer re-applies markers after SAP rerenders the table and is disconnected on the next apply or page unload.

## Risks and mitigations

| Risk                                                                                       | Mitigation                                                                                                                                             |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| SAP's hour-entry field DOM or UI5 control IDs differ from assumptions or change over time. | Confirm the date association against the live app; prefer UI5 binding/control metadata over positional selectors and add representative fixture tests. |
| SAP refreshes or rerenders its table after submission, removing markers.                   | Reapply the same date/status map when the timesheet DOM changes, using an observer that is disconnected on replacement or page unload.                 |
| An apply or submission error is confused with a highlighting error.                        | Keep the highlight result separate from applied/failed dates and show a distinct warning without overwriting the existing popup summary.               |
| A non-color marker obscures a field or reduces usability.                                  | Use a compact adjacent marker or equivalent accessible status cue, and verify it does not change the field value or block editing.                     |

## Open questions

- None. The live SAP field-resolution approach must be confirmed during implementation before relying on any DOM selector or UI5 control ID.
