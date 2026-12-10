---
description: Rozpadne fázi z CLAUDE.md na GitHub issues (návrh k refinementu)
argument-hint: "<číslo fáze 1–8>"
---

Naplánuj fázi `$ARGUMENTS` ze sekce 10 v `CLAUDE.md` podle `docs/process.md`.

1. Přečti `CLAUDE.md`, `docs/process.md` a už existující issues (`gh issue list --state all --limit 200`), ať nic nezdvojíš.
2. Navrhni rozpad fáze na issues. Každé issue = jeden PR, cca den práce, podle šablony `.github/ISSUE_TEMPLATE/story.yml`: user story, ověřitelná akceptační kritéria, UI scénáře (u UI), dotčená pravidla ze sekce 4.
3. Nejdřív mi v chatu ukaž seznam: číslo `N.<pořadí>` (pořadí = doporučené pořadí práce, pokračuj od nejvyššího čísla, které ve fázi už existuje), název, oblast (`area:*`), závislosti, co může běžet paralelně. **Počkej na schválení.**
4. Po schválení založ issues: `gh issue create --title "N.<pořadí> Název" --body-file … --label story,area:… --milestone "Fáze N: …"` a přidej je na board `scripts/board-status.sh <n> Backlog`.
5. Label `ready` **nepřidávej**. Ten dává vlastník po refinementu.
6. Na konci vypiš odkazy na založená issues a milestone.
