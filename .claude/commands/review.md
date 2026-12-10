---
description: Code review PR agentem reviewer a zápis výsledku do PR
argument-hint: "<číslo PR> (prázdné = aktuální větev proti origin/main)"
---

Předej subagentovi `reviewer` review pro: `$ARGUMENTS`
(prázdné znamená aktuální větev proti `origin/main` plus necommitované změny).

Až vrátí výsledek:
1. Ukaž mi nálezy, `[BLOCKER]` první.
2. Pokud jde o PR, vlož jeho výstup beze změny jako komentář: `gh pr comment <n> --body-file <soubor>`.
3. Nic neopravuj. Opravy dělá builder až podle mého rozhodnutí, které nálezy řešit.
