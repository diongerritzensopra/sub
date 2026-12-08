# Feature specification: Schedule apply result highlighting

**GitHub issue:** [#22: Display schedule apply result in-page](https://github.com/diongerritzensopra/sub/issues/22)

## Problem and context

The popup's textual apply summary does not make it easy to see whether the timesheet month is complete. Although the SAP page shows updated hour fields, those changes are not very noticeable.

## Goals

- Make successful and failed schedule updates easy to identify on the timesheet page.
- Keep the page highlights consistent with the apply result shown in the popup.
- Keep highlights legible in SAP's light and dark themes and remove them when their context is no longer current.

## Non-goals

- Replacing the apply summary in the popup.
- Changing schedule submission behavior or how apply results are determined.

## User stories

- `As an extension user, I want updated timesheet fields highlighted by their apply result, so that I can quickly see which dates succeeded or failed.`
- `As an extension user, I want highlights to follow my SAP theme, so that they remain legible.`
- `As an extension user, I want highlights to clear when I refresh data or leave the timesheet context, so that outdated results are not shown.`

## Functional requirements

- After a schedule apply attempt, the timesheet page must highlight the hour-entry field for each schedule date according to that date's result in the popup summary.
- A field whose date succeeded in the popup summary must be highlighted in green.
- A field whose date failed to update in the popup summary must be highlighted in red.
- Highlight colors must use color variables from the SAP library stylesheet rather than fixed colors, so they adapt to the active SAP light or dark theme and remain legible.
- Switching between SAP light and dark themes while highlights are visible must update their colors to match the active theme.
- The date and success or failure status of each highlighted field must match the corresponding entry in the popup's apply summary.
- A non-color visual cue, such as a success or warning marker, must also distinguish successful and failed fields.
- Highlights must remain visible until another schedule is applied, the user presses the extension refresh button, the user navigates away from the current timesheet context, or the timesheet page is reloaded.
- Pressing the extension's refresh button to refresh scraped data must clear the current timesheet highlights when the refresh starts, even if the refresh fails.
- Navigating away from the current timesheet context must clear its highlights. This includes leaving My Timesheet or changing the displayed month, project, or general-hours view.
- Returning to a previously highlighted timesheet context must not restore its old highlights.
- A schedule apply that was still running when refresh or navigation cleared highlights must not create page highlights when its result arrives, including after returning to the earlier context.
- Fields not included in the apply result must not be highlighted.
- The apply flow must remain on the timesheet page after submitting the schedule so users can see the highlights.

## Expected behavior and flows

1. The user applies a schedule through the extension popup.
2. The popup displays the apply summary for the schedule.
3. The timesheet page highlights the hour-entry field for each schedule date in green if the popup summary reports success or red if it reports failure.
4. The user reviews the page; the highlights follow the active SAP theme.
5. Another schedule application replaces the highlights. Pressing the extension refresh button, navigating away from the current timesheet context, or reloading the page clears them.

## Edge cases

- If an apply has mixed results, each date's hour-entry field must show the status for that date in the popup summary.
- If the apply attempt produces no affected date fields, the page must not highlight unrelated fields; the popup summary remains available.
- When another schedule is applied, its results replace the previous highlights.
- Reloading the timesheet page clears the highlights.
- If a data refresh fails, highlights cleared when the refresh started must not reappear.
- If an earlier apply completes after refresh or navigation clears its highlights, its result must not restore highlights on any timesheet page.
- A theme change or SAP rerender of the same timesheet context must not be treated as navigation or clear the highlights.
- Navigating back to a previously highlighted month, project, or general-hours view must not restore old highlights.

## Acceptance criteria

- `Given an applied schedule with successful dates, when the result is displayed, then the corresponding hour-entry fields are highlighted in green.`
- `Given an applied schedule with failed dates, when the result is displayed, then the corresponding hour-entry fields are highlighted in red.`
- `Given an apply result is shown in both the popup and timesheet page, when their dates and statuses are compared, then they match.`
- `Given a schedule has been applied, when the user reviews the same timesheet context without applying another schedule, pressing the extension refresh button, navigating away, or reloading, then the highlights remain visible.`
- `Given another schedule is applied or the timesheet page is reloaded, when the page is displayed, then the prior highlights are replaced by the new result or cleared, respectively.`
- `Given the page displays success and failure highlights, when a user distinguishes their status, then a non-color visual cue is available alongside the colors.`
- `Given highlights are displayed in either the SAP light or dark theme, when their colors are rendered, then they use SAP library stylesheet color variables and the highlighted fields remain legible.`
- `Given highlights are displayed, when the user switches the SAP theme between light and dark, then the highlights use the new theme's colors and remain legible.`
- `Given highlights are displayed, when the user presses the extension refresh button, then the highlights are cleared when the refresh starts, including if the refresh subsequently fails.`
- `Given highlights are displayed, when the user leaves My Timesheet or changes the displayed month, project, or general-hours view, then the previous highlights are cleared and do not reappear when the user returns.`
- `Given a schedule apply is still running, when refresh or navigation clears highlights before its result arrives, then that earlier result does not create page highlights, even if the user returns to the previous context.`
- `Given highlights are displayed, when SAP rerenders the same timesheet context, then the highlights remain visible.`

## Constraints and dependencies

- This feature depends on issue [#21](https://github.com/diongerritzensopra/sub/issues/21), which prevents the apply flow from navigating away after schedule application.
- The popup's apply summary remains available and must agree with the page highlights.
- SAP's library stylesheet provides the theme-dependent color variables used for highlighting.

## Open questions

None.
