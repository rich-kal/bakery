---
description: UI test PR v prohlížeči agentem ui-tester a zápis reportu do PR
argument-hint: "<číslo PR>"
---

Předej subagentovi `ui-tester` UI test PR `$ARGUMENTS` podle sekce **UI scénáře** v jeho popisu.

Až vrátí výsledek:
1. Ukaž mi report, `[BLOCKER]` první, a pošli mi klíčové screenshoty.
2. Vlož report beze změny jako komentář: `gh pr comment <n> --body-file <soubor>`.
3. Nic neopravuj. Opravy dělá builder až podle mého rozhodnutí.
