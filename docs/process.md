# Proces vývoje

Jak v projektu pracují lidé a agenti, jak se změna dostane do `main` a jak ji kontrolujeme.
Platí pro každou fázi ze sekce 10 v [`CLAUDE.md`](../CLAUDE.md).

## Role

| Role | Kdo | Co dělá | Smí měnit kód |
|---|---|---|---|
| **Vlastník** | Richard | Schvaluje plán fáze, rozhoduje o nálezech, **merguje PR**, schvaluje změny serveru. | ano |
| **Orchestrátor** | hlavní session Claude Code | Napíše plán fáze, rozdělí práci na úkoly, spouští buildery, reviewera a UI testera, hlídá `CLAUDE.md`. | ne (jen plán a dokumentace) |
| **Builder** | agent [`builder`](../.claude/agents/builder.md) nebo samostatná session ve worktree | Implementuje jeden úkol na vlastní větvi, malé commity, otevře PR. | ano |
| **Reviewer** | agent [`reviewer`](../.claude/agents/reviewer.md) | Code review diffu proti doménovým pravidlům, bezpečnosti a testům. Nálezy `[BLOCKER]` / `[ADVISORY]`. | **ne** |
| **UI tester** | agent [`ui-tester`](../.claude/agents/ui-tester.md) | Projde změnu v prohlížeči (mobil, tablet), screenshoty, konzole, přístupnost, časy. | **ne** |
| **CI** | GitHub Actions ([`ci.yml`](../.github/workflows/ci.yml)) | Lint, unit testy, build, Playwright e2e proti Postgresu. | – |

Reviewer a UI tester jsou jen pro čtení: kdo hodnotí, ten neopravuje.

## Životní cyklus změny

```
plán fáze ──► schválení vlastníkem
   │
   ▼
builder: větev feat/<fáze>-<co>, commity, lint+test+build lokálně
   │
   ▼
PR (šablona: co, proč, jak testovat, UI scénáře)
   │
   ├──► CI: lint · unit · build · e2e ─────────┐
   ├──► /review <PR>   → komentář reviewera ───┤
   └──► /ui-test <PR>  → report UI testera ────┤
                                               ▼
                         BLOCKER nebo červené CI? ── ano ──► builder opraví (nový commit) ──┐
                                               │ ne                                          │
                                               ▼                                             │
                                    vlastník merguje do main ◄───────────────────────────────┘
                                               │
                                               ▼
                                   deploy (od fáze 7, ručně)
```

1. **Plán.** Na začátku fáze orchestrátor napíše krátký plán: úkoly, jejich pořadí, co poběží paralelně. Čeká na schválení.
2. **Implementace.** Jeden úkol = jedna větev = jeden PR. Nezávislé úkoly (např. API a web) mohou běžet paralelně, každý ve vlastním worktree; dva buildery nikdy nemění stejné soubory.
3. **PR.** Builder před otevřením spustí `npm run lint`, `npm test`, `npm run build`. Vyplní šablonu PR včetně UI scénářů.
4. **Kontroly.** CI běží automaticky. Orchestrátor spustí `/review <číslo PR>` a u změn UI `/ui-test <číslo PR>`; výsledky jdou jako komentáře do PR.
5. **Opravy.** Každý `[BLOCKER]` se opraví nebo vlastník výslovně rozhodne, že ne (s důvodem v PR). `[ADVISORY]` je na zvážení.
6. **Merge.** Jen vlastník, squash merge. Agenti nikdy nemergují, nepushují do `main` a nepoužívají `--force`.
7. **Shrnutí fáze.** Co vzniklo, co je mimo rozsah, co zůstává otevřené.

## Pojmenování

- Větve: `feat/<fáze>-<co>`, `fix/<co>`, `chore/<co>`, `docs/<co>` (např. `feat/2-kapacita`).
- Commity: česky, rozkazovací způsob, jedna myšlenka (`Přidej kontrolu kapacity v transakci`).
- PR: název = co se mění; v popisu odkaz na fázi.

## Brány kvality

| Brána | Kdo | Blokuje merge |
|---|---|---|
| Lint, unit testy, build | CI | ano (povinný check `ci`) |
| E2E Playwright | CI | ano (od fáze 7, kdy existuje) |
| Doménová pravidla ze sekce 4 mají unit test | reviewer | ano (`[BLOCKER]`) |
| Bezpečnost, transakce, časové zóny, haléře | reviewer | ano (`[BLOCKER]`) |
| UI: mobil 375 px, tablet, konzole bez chyb, kontrast | UI tester | ano (`[BLOCKER]`) |
| Časy z definice hotového (objednávka < 1 min, výdej najde objednávku < 5 s, telefonní objednávka < 10 s) | UI tester | ano od fáze 3–4 |
| Styl, pojmenování, drobnosti | reviewer | ne (`[ADVISORY]`) |

`main` je chráněná větev: jen přes PR, s povinným zeleným `ci`.

## UI testování

- **Lokálně (agent `ui-tester`)**: pustí stack (`docker compose up -d` + `npm run dev`), projde scénáře z PR v prohlížeči přes Chrome DevTools MCP (headless) nebo vestavěný prohlížeč. Výstup: report v PR se screenshoty (`docs/ui-reports/` se necommituje, screenshoty se nahrají do komentáře nebo artefaktu).
- **V CI (Playwright)**: deterministický e2e test hlavního toku *zákazník objedná → objeví se ve výrobě → výdej odškrtne*, viewport mobilu i tabletu.

Agent zkoumá a hledá, co test nepokryje; Playwright hlídá regresi.

## Nasazení

Od fáze 7. Docker Compose (`postgres`, `api`, `web`) na stejném serveru jako beRich Journal, TLS přes stávající reverzní proxy. **Před jakoukoli změnou konfigurace serveru se agent zeptá vlastníka.** Tajemství jen v `.env` na serveru, nikdy v repozitáři.

## Co agenti nedělají

- nemergují PR, nepushují do `main`, nepřepisují historii;
- nemění konfiguraci serveru ani DNS bez souhlasu;
- necommitují `.env` ani jiná tajemství;
- nerozšiřují rozsah mimo `CLAUDE.md` bez schválení (nápady jdou do README „Další rozvoj“).
