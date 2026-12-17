# Implementation plan: Schedule apply result highlighting

## Feature and spec reference

- **Feature:** Schedule apply result highlighting
- **Specification:** `.github/specs/022-schedule-apply-result-highlighting/spec.md`

## Scope and assumptions

### In scope

- Highlight the SAP timesheet hour-entry field for each date reported as applied or failed by the existing apply result.
- Use green plus a non-color success cue for applied dates, and red plus a non-color warning cue for failed dates.
- Use SAP library stylesheet color variables for legible highlighting in light and dark themes, including live theme changes.
- Replace highlights from the previous apply; clear them on explicit popup refresh, timesheet context changes, leaving My Timesheet, and page reload.
- Prevent an in-flight apply from adding stale highlights after refresh or navigation, including after returning to the original context.
- Leave dates absent from the result unmarked and preserve highlights through rerenders in the same context.
- Preserve the current popup summary and schedule submission behavior.

### Out of scope

- Changing how dates are determined as applied or failed, how SAP submission works, or how the popup summary is worded.
- Persisting highlights across page reloads or storing apply results in extension storage.
- Highlighting fields unrelated to the selected schedule's returned result.

### Assumptions

- The existing `appliedDates` and `failedDates` arrays remain the authoritative result contract; the page renderer must consume these exact date lists.
- The behavior delivered by issue [#21](https://github.com/diongerritzensopra/sub/issues/21) keeps the apply flow on the timesheet page after submission.
- The SAP timesheet page and its active UI5 iframe are accessible to the injected MAIN-world function, as they already are for the existing model-reading and autofill functions.
- A field that cannot be reliably associated with a result date is left unmarked; it must not cause another date's field to be highlighted.
- The concrete SAP theme variables and the events exposing timesheet context changes must be verified against the live SAP page before implementation; do not assume undocumented names or event behavior.
- The agent cannot assume access to the user's authenticated SAP session; obtain missing evidence and live validation from the user as described below.

## Architecture overview

The existing apply flow obtains per-date outcomes for the popup summary and passes them through a MAIN-world scripting bridge to a DOM-only highlighter. Extend that page-side lifecycle to track the active timesheet context and invalidate in-flight highlighting when refresh or navigation occurs. Keep that tracking alive without an open popup. The highlighter uses SAP theme variables and maintains markings only for the current context.

```mermaid
flowchart LR
    User[User applies one schedule] --> Actions[Popup apply action]
    Actions --> Apply[Schedule apply orchestration]
    Apply --> Lifecycle[Page-side context and apply lifecycle]
    Apply --> Autofill[Existing UI5 autofill]
    Autofill --> Outcome[Applied and failed date arrays]
    Outcome --> Summary[Existing popup apply summary]
    Outcome --> Bridge[UI5 scripting bridge with apply token]
    Lifecycle --> Bridge
    Bridge --> Injected[MAIN-world result highlighter]
    Injected --> Resolver[Resolve matching SAP date fields]
    Resolver --> Mark[SAP theme colors + non-color cue]
    Mark --> Page[SAP timesheet page]
    Refresh[Explicit popup refresh] --> Lifecycle
    Navigation[SAP context navigation] --> Lifecycle
    Lifecycle --> Clear[Clear markers and invalidate stale results]
```

## Technical approach

### Design and key decisions

- When authenticated SAP access is unavailable, use `ask_user` to request the missing evidence rather than claiming to inspect the live page. For milestone 3, request relevant SAP stylesheet variables and DevTools output for the hour fields in both themes. For milestone 4, request observed URL changes and relevant UI5 routing or model details for month, project, general-hours, and exit navigation. Ask for any other unknown information needed to implement safely, one focused question at a time.
- Give the user concise instructions for collecting only the relevant evidence, without requesting credentials, tokens, or unrelated SAP data. If essential information is unavailable, stop the affected work and report the blocker instead of guessing. Ask the user to perform the live checks in their browser and report results; leave them outstanding until confirmed.
- Add a self-contained, serializable UI5 main-world function dedicated to displaying apply outcomes. Keep page/DOM access inside this function rather than introducing DOM selectors into popup code or the service worker.
- Add a thin `chrome.scripting.executeScript` wrapper that passes the exact applied and failed date arrays. Use the existing injected-function pattern and return an explicit result so inability to mark the page can be reported without changing the apply outcome.
- Invoke the highlighter as part of the schedule apply orchestration after the final applied/failed lists have been determined, including the existing error-to-failed-date mapping. After validating the apply token, clear old extension-owned markers before applying the new result, including when the new result has no highlightable dates.
- Resolve each date against the rendered SAP month table: read the day number from `td[aria-colindex="1"]` in rows matching `tr[id*="idMonthTable"][data-sap-ui][role="row"]`, combine it with the `projectsmodel` month/year, and confirm the date exists in the current project's `oTimeSheet`. Target the regular-hours input in `td[aria-colindex="4"] .sapMTimePicker input[aria-roledescription="Time Input"]`, as shown by the supplied SAP row example. Avoid matching solely by row order or changing field values; if this markup contract is absent, leave the field unmarked and report it as unmatched.
- Apply extension-owned success/failure classes or attributes and add a visible check/warning marker or equivalent text cue. Include a text/accessible status cue so the distinction does not depend on color. Do not overwrite SAP-owned styles or labels; remove only extension-owned markings when replacing a result.
- Replace every hard-coded highlight and marker color, including marker background and foreground, with suitable semantic SAP library stylesheet variables. Inspect the live iframe stylesheet in both supported themes to select existing success, error, and surface/text variables; do not assume variable names or use fixed-color fallbacks. Verify legibility of the input text, outline, background, and emoji in both themes and after a live switch.
- Keep markings visible if SAP replaces table rows in the same context. Extend the existing observer lifecycle to clear extension-owned input/container attributes and markers and stop reapplying them when the context changes; keep SAP values, styles, and labels intact.
- Observe navigation independently of popup lifetime. Investigate actual outer launchpad and iframe routing, browser back/forward and SAP UI5 routing/model changes in the live application, including transitions between months, project and general-hours targets and leaving My Timesheet. Use verified event sources plus model context checks rather than treating every hash change, busy state, theme change, or DOM mutation as navigation. Define context by month/year and target kind/identifier (`WorkPackage` or `TimeSheetTaskType`), along with whether My Timesheet is active. Account for iframe replacement and full document unload. Do not rely solely on a `MutationObserver` or polling that can miss a navigate-away-and-back transition.
- Register each apply attempt before beginning its asynchronous project navigation, with a unique page/document-scoped token and expected destination. Track refresh and user navigation throughout this interval as well as autofill, even if no marks exist. Permit the extension's own verified intended navigation without treating it as user navigation; invalidate for other transitions, refresh, a newer attempt, or unload. After navigation, validate the original token and establish the target context before autofill. If the document is replaced and the token cannot be verified, fail closed rather than create a new token for the old attempt.
- Before **any** result-driven page mutation, atomically validate the token and current context in the MAIN world. This includes clearing old highlights for an empty result: an older result must neither render nor remove newer highlights. Skip stale results without modifying the popup's authoritative apply summary. Use an unrepeatable token across document reloads so an old result cannot match a new page's state.
- The user approved page-side hash navigation and local extension messages to support popup closure. The service worker starts the apply, and a content-script relay delivers the page-side result so the existing status summary can be persisted even if the worker restarts. Keep lifecycle state in the page and test popup closure during setup and pending autofill.
- Make explicit refresh clear markers and invalidate pending tokens before beginning the scrape, including if reading data later fails. `analyseActiveTab` is also invoked on popup startup and busy-state changes: separate the button action or pass an explicit trigger so automatic analysis does not clear highlights. Do not clear marks in an unrelated tab.
- Keep highlighting failures separate from schedule outcome failures: preserve the popup's authoritative applied/failed summary and surface a distinct warning when the page-marking operation cannot complete.

### Data and interface contracts

- Reuse `appliedDates: string[]` and `failedDates: string[]` from the existing `Ui5AutofillResult` and `ScheduleAutofillSummary`; dates remain ISO `YYYY-MM-DD` strings.
- Extend the typed MAIN-world/bridge contract with lifecycle operations and an opaque apply token/context: begin before target navigation, validate the intended destination, invalidate and clear for explicit refresh, and conditionally clear/render the final arrays. Distinguish an intentionally stale result from a rendering failure so it is not shown as a SAP submission failure or misleading marking error.
- Store tokens, context, observers, and listeners only in per-tab page memory. A popup-local flag or MV3 service-worker map alone is insufficient because the popup can close and the worker can restart. Use typed internal messages for the background apply request and completion relay; no additional permissions are required.
- No change to schedule models, persistent apply results, or the popup's applied/failed summary contract is intended.

### Behavior and error handling

- For every date in `appliedDates`, mark only its corresponding hour-entry field as successful; for every date in `failedDates`, mark only its corresponding field as failed.
- Clear previous extension-owned markings before applying a new result. Dates missing from both lists remain unmarked. If no fields correspond to the result, do not mark unrelated fields and leave the popup summary available.
- A missing UI5 context, unresolved field, or script result must not convert successful SAP submissions into failed dates or discard their popup summary. Surface a separate page-highlighting warning in the popup while retaining the apply result.
- A failed refresh still leaves previous marks cleared; an inability to clear or start lifecycle tracking must be surfaced explicitly without claiming success. Do not allow marking without a valid lifecycle token or when context identity is unavailable.
- If lifecycle tracking cannot be started, block the apply before submission and show why. The user approved this exception to unchanged submission behavior because an unguarded apply could otherwise book hours in the wrong context.
- Navigation and refresh invalidate earlier in-flight results even if the user later returns to an identical context. An ordinary rerender, automatic analysis, or theme change does not invalidate them. Do not recreate marks after a full reload.

## Affected files and responsibilities

| File or area                                                                                     | Responsibility and planned changes                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/popup/ui5/main-world/`                                                                      | Add the self-contained field-resolution and DOM-highlighting operation, with safe clearing/replacement and non-color status cues. Keep it compatible with serialization into the SAP page's MAIN world. |
| `src/popup/ui5/scripting-gateway.ts`                                                             | Add the typed wrapper that injects the highlighter and returns an explicit success/error result.                                                                                                        |
| `src/popup/schedule-apply.ts`                                                                    | Pass the final applied/failed dates to the highlighting bridge after the existing autofill result is normalized; keep result lists used for highlighting identical to those used by the popup summary.  |
| `src/popup/popup-actions.ts`                                                                     | Surface a distinct warning if page highlighting fails without rewriting the applied/failed summary or reporting a false submission failure.                                                             |
| `src/popup/popup.ts` and `src/popup/popup-actions.ts`                                            | Distinguish explicit refresh from automatic analysis and invalidate highlights before scraping.                                                                                                         |
| `src/popup/ui5/main-world/`, `src/popup/ui5/scripting-gateway.ts`, `src/popup/schedule-apply.ts` | Implement theme variables, page-side navigation/context lifecycle, guarded apply tokens, and typed bridge operations.                                                                                   |
| `src/content/content-script.ts` or `src/background/service-worker.ts`, if needed                 | Add only verified routing coordination not available in the MAIN world; avoid relying on worker memory for correctness.                                                                                 |
| `src/popup/ui5/main-world/register-highlight-renderer.test.ts`                                   | Test date-to-field matching, success/failure cues, safe replacement, missing dates, and no unrelated-field marking using a representative SAP/UI5 DOM fixture.                                          |
| `src/popup/ui5/scripting-gateway.test.ts`                                                        | Test request serialization, result propagation, and missing/failed injected results.                                                                                                                    |
| `src/popup/schedule-apply.test.ts`                                                               | Verify final outcome dates, including apply-error mapping and empty results, are passed to the highlighter unchanged.                                                                                   |
| `src/popup/popup-actions.test.ts` and/or `src/popup/popup.integration.test.ts`                   | Verify highlighting errors are surfaced separately while the existing result summary remains intact.                                                                                                    |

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

### Milestone 3: Theme-aware highlight colors

- Request the relevant SAP light/dark stylesheet variables and DevTools output from the user when direct access is unavailable; record verified variables in implementation tests and resolve unsupported integration before assuming it works.
- Replace hard-coded colors with verified SAP theme variables and preserve the existing emoji, accessibility cues, and input values across theme changes.
- Add automated coverage for theme variables and live validation of legibility and theme switching.

#### Progress

- [x] Verify SAP theme variables against the live application: the user supplied `--sapSuccessColor`, `--sapSuccessBackground`, `--sapErrorColor`, and `--sapErrorBackground` and their computed values in both themes.
- [x] Implement theme-aware rendering.
- [x] Add automated coverage for theme-variable usage and existing marker behavior.
- [x] Confirm with the user that highlights remain legible across both themes and theme switches, and that the background-free emoji placement works.

#### Completion criteria

Success and failure highlights use SAP theme colors and remain legible in both themes and after switching themes, without changing input values or non-color cues.

### Milestone 4: Highlight lifecycle

- Request observed URL changes and relevant UI5 routing/model details from the user when direct access is unavailable, including iframe and launchpad navigation. Record verified route events and context identity in implementation tests; resolve any unsupported integration before assuming it works.
- Add popup-independent lifecycle tracking and guarded apply tokens before intended target navigation, allowing only the verified extension-initiated transition. Invalidate and clear on other context navigation, leaving My Timesheet, explicit popup refresh, and reload; retain highlights on same-context rerenders and theme changes.
- Ensure pending autofill completion and guarded rendering do not depend on the popup remaining open, without changing submission or summary semantics.
- Separate the refresh button path from automatic analysis, clearing and invalidating before the scrape even if it fails; report failures separately.
- Add tests for refresh/startup distinction, refresh or user navigation during intended navigation, navigation in both directions, iframe replacement, observer cleanup, popup closure, stale async applies and unchanged apply summaries.

#### Progress

- [x] Verify SAP navigation/model events against the live application.
  - The user observed matching outer-page and iframe hashes for timesheet contexts: `#timesheet-my` followed by an optional app hint and a `&/month/year` route, with `/project/<code>` for both project and general-hours views.
  - In the iframe, `projectsmodel` identifies the month and year with `oMonth` (zero-based) and `oYear`, and identifies the current target using `oCurrentProject.WorkPackage` or `oCurrentProject.TimeSheetTaskType`. The overview has neither target identifier.
  - The user observed outer-page `popstate` and `hashchange` events for month, project, general-hours, Back, Forward, and leaving My Timesheet; leaving removes the iframe. A document-identity check confirmed the iframe document stayed the same across a tested timesheet navigation.
- [x] Implement lifecycle invalidation, guarded page-side apply, explicit refresh cleanup, and background result persistence.
- [x] Add automated coverage for lifecycle transitions, stale results, refresh, popup-independent completion, and summary persistence.
- [x] Confirm with the user that explicit refresh, month/project/general-hours changes, and leaving My Timesheet clear highlights without restoring them on return.
- [x] Confirm with the user that closing the popup during an apply preserves the final highlights and summary, while refresh or navigation during a pending submission prevents stale highlights.
- [x] Confirm with the user that switching themes in the same context preserves highlights.

#### Completion criteria

Explicit refresh and context navigation clear existing marks and prevent older apply results from restoring them. Same-context rerenders, theme changes, and automatic analysis do not clear marks, and SAP submission and popup summaries remain unchanged.

## Testing and validation

### Unit tests

- Exercise deterministic ISO-date-to-SAP-field resolution for dates that succeeded, failed, and were absent from both result arrays.
- Verify green/red treatments are paired with visible, non-color success/warning indicators and do not modify input values.
- Verify replacement removes only extension-owned markers and handles missing/unresolvable fields without marking unrelated rows.
- Verify the scripting bridge passes arrays unchanged and handles a missing result or explicit failure.
- Verify schedule orchestration passes final normalized outcomes to the highlighter, including submission errors and empty result sets.
- Verify style declarations use the verified SAP theme variables for all highlight/marker colors, not fixed colors, and retain non-color cues.
- Exercise lifecycle tokens and cleanup with refresh or user navigation during intended navigation, pending apply results, context changes and return, explicit refresh, new apply, document replacement, and same-context rerenders; ensure stale outcomes cannot render or clear newer markers, even when the stale result is empty.
- Verify explicit refresh invalidates before a successful or failed scrape, whereas startup and busy-state analyses do not clear highlights.

### Integration or UI tests

- If the agent cannot access the authenticated SAP page, ask the user to perform the live checks below and provide results; do not mark them complete without confirmation.
- Exercise a mixed-success schedule through the popup apply flow and assert the same dates/statuses are sent to the page highlighter and shown in the popup summary.
- Verify applying and submitting a schedule leaves the user on the timesheet page, as required by issue #21.
- Exercise a subsequent apply and confirm the old page markers are replaced; verify the popup still shows its result if page highlighting fails.
- Manually validate against SAP My Timesheet that the visible field association remains correct for project and general-hours targets and that marker rendering survives SAP's post-submit refresh.
- Reload the timesheet page and confirm the DOM-only markers are cleared.
- In authenticated SAP, check success/failure legibility and emoji in light and dark themes, switch themes while marked, and inspect computed colors against the SAP library stylesheet.
- Navigate between months, projects, and general-hours views, leave and return via SAP and browser history, and verify old markers do not reappear; repeat with the popup closed and with a pending apply.
- Close the popup during a pending apply and verify the eventual result is rendered only if its token and context are still valid.
- Press refresh with a successful and a failed scrape; check highlights clear immediately and apply summary/submission behavior remains unchanged.

### Other checks

- Run the focused Vitest files for UI5 main-world, UI5 scripting, schedule apply, and popup action/integration behavior.
- Run `npm run build`, `npm exec tsc -- --noEmit`, and `npm run format:check`; report pre-existing unrelated formatting failures separately.

## Security, privacy, and reliability

### Security and privacy

The current feature adds no new permissions, external communication, or persistent data. Pass only the existing date results and minimal lifecycle context across the scripting boundary. Validate context and date-to-field association; use DOM APIs/text nodes rather than interpreting result data as HTML. Review any proposed new permission or message boundary separately.

### Reliability

Keep injected operations self-contained and isolated from popup result computation. Failure to resolve or mark page fields must not change the result of SAP submission; report display failure separately. Clear only extension-owned markers and do not alter user-entered hours or SAP-owned styling/state. Clean up all observers and listeners on invalidation or unload; retain only the minimal lifecycle monitor needed to invalidate an in-flight apply.

## Risks and mitigations

| Risk                                                                                        | Mitigation                                                                                                                                                 |
| ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SAP's hour-entry field DOM or UI5 control IDs differ from assumptions or change over time.  | Confirm the date association against the live app; prefer UI5 binding/control metadata over positional selectors and add representative fixture tests.     |
| SAP refreshes or rerenders its table after submission, removing markers.                    | Reapply the same date/status map when the timesheet DOM changes, using an observer that is disconnected on replacement or page unload.                     |
| An apply or submission error is confused with a highlighting error.                         | Keep the highlight result separate from applied/failed dates and show a distinct warning without overwriting the existing popup summary.                   |
| A non-color marker obscures a field or reduces usability.                                   | Use a compact adjacent marker or equivalent accessible status cue, and verify it does not change the field value or block editing.                         |
| SAP theme variables or navigation events differ from assumptions, or an iframe is replaced. | Verify actual library styles and route/model events in both themes and navigation paths; test iframe/document replacement and report unsupported contexts. |
| A delayed apply or return to an earlier route recreates stale marks.                        | Track a unique apply token in page memory, invalidate on every relevant transition, and atomically guard marking against the live context and token.       |
| Automatic popup analysis accidentally removes valid marks.                                  | Isolate explicit refresh from startup and busy-state analysis and cover each path in integration tests.                                                    |

## Open questions

- The exact SAP theme variables require authenticated live-page verification before milestone 3 implementation; reliable navigation/model event sources require verification before milestone 4 implementation.
