# Let app pages fill the width next to the sidebar (PR #81)

- Outcome: merged
- Rounds: verifier 1, CI 1
- Went well:
  - Owner's screenshot gave a clear repro: on a window about 2000px wide the dashboard sat in a centred 1152px column
    (`max-w-6xl` on the main and loading wrappers).
  - Fix removed the global cap; prose, forms, checklists and the Spending card cap or reflow locally. DESIGN.md layout
    updated, 1920 and 2560 added to the reference widths.
  - designer, then verifier PASS and ui-critic PASS, then deployer; CI green first time; the moved `staging` (#80)
    merged in cleanly.
  - ui-critic also found an older money-alignment bug (Budget "Assigned" total left-aligned under right-aligned
    amounts) and six wide-screen layout issues, all listed as follow-ups in the PR body.
- Went wrong:
  - The cap shipped and went unnoticed because design and UI reviews had only looked at widths up to 1440.
  - The verifier found 21 older e2e tests and 4 API tests over the time budget from #80 (a third of the timeout);
    nothing yet tracks bringing them under it.
- Lessons:
  - ui-critic (and designer): check every changed page at 1920 and 2560 wide as well as phone and 1440.
  - tester: bring the e2e and API tests already over the time budget (a third of the timeout) under it, slowest first,
    so the suite follows the rule new tests are held to.
