# Proces vývoje

Jak v projektu pracují lidé a agenti, odkud se bere zadání, jak se změna dostane do `main` a jak ji kontrolujeme.
Platí pro každou fázi ze sekce 10 v [`CLAUDE.md`](../CLAUDE.md).

Celý flow je vidět na GitHubu: **issue → schválení → větev → PR → CI + AI review + UI test → merge → nasazení.**

## Kde žije zadání

| Nástroj | K čemu |
|---|---|
| **Issues** | Jediný zdroj pravdy pro práci. Jedno issue = jedna dodatelná změna (user story, bug, nápad). |
| **Milestones** | Jedna fáze = jeden milestone („Fáze 2: Doména a API“). Ukazuje průběh fáze v %. |
| **Project board** [Pekárna MVP](https://github.com/users/rich-kal/projects/2) | Stav práce: Backlog → Ready → In progress → Review → Done. Přesun: [`scripts/board-status.sh`](../scripts/board-status.sh) `<issue> <stav>`; zavřené issue a mergnutý PR jdou do Done automaticky (workflows boardu). |
| **Labels** | Typ, oblast a stav (viz níže). |
| `CLAUDE.md` | Celkové zadání a pravidla. Issues z něj vznikají, nenahrazují ho. |

### Labels

| Skupina | Labels |
|---|---|
| Typ | `story`, `bug`, `idea`, `chore` |
| Oblast | `area:api`, `area:web`, `area:infra`, `area:docs` |
| Stav | `ready` (schváleno vlastníkem, smí se začít), `blocked` |
| Rozsah | `phase-2` (mimo MVP, backlog dalšího rozvoje) |

## Role

| Role | Kdo | Co dělá | Smí měnit kód |
|---|---|---|---|
| **Vlastník** (Product Owner + tech lead) | Richard | Schvaluje issues labelem `ready`, rozhoduje o nálezech, **merguje PR**, schvaluje změny serveru. | ano |
| **Orchestrátor** | hlavní session Claude Code | `/plan-phase`: rozpadne fázi na issues, rozdělí práci, spouští buildery, reviewera a UI testera. | ne (jen issues a dokumentace) |
| **Builder** | agent [`builder`](../.claude/agents/builder.md) nebo samostatná session ve worktree | Vezme jedno `ready` issue, implementuje ho na vlastní větvi, otevře PR. | ano |
| **Reviewer** | agent [`reviewer`](../.claude/agents/reviewer.md) | Code review proti akceptačním kritériím issue, doménovým pravidlům, bezpečnosti a testům. | **ne** |
| **UI tester** | agent [`ui-tester`](../.claude/agents/ui-tester.md) | Projde UI scénáře z issue a PR v prohlížeči (mobil, tablet). | **ne** |
| **CI** | GitHub Actions ([`ci.yml`](../.github/workflows/ci.yml)) | Lint, build, unit testy, Playwright e2e proti Postgresu. | – |

Reviewer a UI tester jsou jen pro čtení: kdo hodnotí, ten neopravuje.

## Životní cyklus

```
CLAUDE.md (fáze N)
   │  /plan-phase N
   ▼
issues v milestone „Fáze N“  (Backlog, bez labelu ready)
   │  vlastník projde, upraví, přidá label ready        ◄── Definition of Ready
   ▼
builder: přiřadí si issue (In progress), větev feat/<issue>-<co>
   │  commity, lint + test + build lokálně
   ▼
PR „Closes #<issue>“  (Review)
   ├──► CI: lint · build · unit · e2e ──────────┐
   ├──► /review <PR>   → komentář reviewera ────┤
   └──► /ui-test <PR>  → report UI testera ─────┤
                                                ▼
                 BLOCKER nebo červené CI? ── ano ──► builder opraví ──┐
                                                │ ne                   │
                                                ▼                      │
                        vlastník merguje ◄─────────────────────────────┘
                                                │  issue se zavře, board → Done   ◄── Definition of Done
                                                ▼
                                    deploy (od fáze 7)
```

1. **Plán fáze.** Orchestrátor spustí `/plan-phase N`: navrhne issues podle šablony *User story* do milestone fáze, bez labelu `ready`, a v chatu shrne pořadí a co může běžet paralelně.
2. **Refinement.** Vlastník issues projde, upraví a schválí labelem `ready` (orchestrátor je pak přesune na boardu do Ready). Bez `ready` agent na issue nesmí začít.
3. **Implementace.** Jedno issue = jedna větev = jeden PR. Nezávislá issues mohou běžet paralelně, každé ve vlastním worktree; dva buildery nikdy nemění stejné soubory.
4. **PR.** Builder spustí `npm run lint`, `npm test`, `npm run build`, otevře PR s `Closes #<issue>` a vyplní šablonu.
5. **Kontroly.** CI běží automaticky. Orchestrátor spustí `/review <PR>` a u změn UI `/ui-test <PR>`; výsledky jdou jako komentáře do PR.
6. **Opravy.** Každý `[BLOCKER]` se opraví, nebo vlastník výslovně rozhodne, že ne (s důvodem v PR). `[ADVISORY]` je na zvážení.
7. **Merge.** Jen vlastník, squash merge. Issue se zavře samo. Agenti nikdy nemergují, nepushují do `main` a nepoužívají `--force`.
8. **Shrnutí fáze.** Když je milestone uzavřený: co vzniklo, co je mimo rozsah (issues `phase-2`), co zůstává otevřené.

Chyba nalezená mimo PR → issue *Bug*. Nápad mimo rozsah → issue *Nápad* s labelem `phase-2`, neimplementuje se.

## Definition of Ready (issue smí dostat `ready`)

- [ ] Je jasné kdo / co / proč (user story).
- [ ] Akceptační kritéria jsou ověřitelná (dají se odškrtnout testem nebo v prohlížeči).
- [ ] U UI jsou popsané scénáře (URL, viewport, kroky, očekávaný výsledek).
- [ ] Jsou uvedená dotčená doménová pravidla ze sekce 4.
- [ ] Je v milestone fáze a je dost malé na jeden PR (cca den práce).

## Definition of Done (issue se smí zavřít)

- [ ] Všechna akceptační kritéria splněna.
- [ ] CI zelené (lint, build, unit, e2e).
- [ ] Dotčená doménová pravidla mají unit test.
- [ ] `/review`: PASS, nebo vlastník rozhodl o BLOCKERech.
- [ ] `/ui-test`: PASS (u změn UI).
- [ ] Dokumentace aktualizovaná, pokud se mění API, nastavení nebo spuštění.
- [ ] Mergnuto vlastníkem.

## Pojmenování

- **Issues: `<fáze>.<pořadí> Název`** (např. `1.2 API kostra (NestJS + Prisma)`). Pořadí = doporučené pořadí práce v rámci fáze, takže v seznamu issues i na boardu je na první pohled vidět, co jde za čím. Issue přidané do fáze později dostane další volné číslo; bug a nápad bez fáze se nečíslují.
- **Milestone Demo MVP** (zúžený řez pro pohovor) čísluje podle vln: `A.x` backend, `B.x` frontend, `C.x` nasazení, e2e a README. Vlna = doporučené pořadí; uvnitř vlny může většina běžet paralelně.
- Větve: `feat/<issue>-<co>`, `fix/<issue>-<co>`, `chore/<co>`, `docs/<co>` (např. `feat/12-kapacita`).
- Commity: česky, rozkazovací způsob, jedna myšlenka (`Přidej kontrolu kapacity v transakci`).
- PR: název = číslo a název issue (`1.2 API kostra (NestJS + Prisma)`); v popisu `Closes #<issue>`.

## Brány kvality

| Brána | Kdo | Blokuje merge |
|---|---|---|
| Lint, build, unit testy | CI | ano (povinný check `ci`) |
| E2E Playwright | CI | ano (od fáze 7, kdy existuje) |
| Akceptační kritéria issue splněna | reviewer | ano (`[BLOCKER]`) |
| Doménová pravidla ze sekce 4 mají unit test | reviewer | ano (`[BLOCKER]`) |
| Bezpečnost, transakce, časové zóny, haléře | reviewer | ano (`[BLOCKER]`) |
| UI: mobil 375 px, tablet, konzole bez chyb, kontrast | UI tester | ano (`[BLOCKER]`) |
| Časy z definice hotového (objednávka < 1 min, výdej najde objednávku < 5 s, telefonní objednávka < 10 s) | UI tester | ano od fáze 3–4 |
| Styl, pojmenování, drobnosti | reviewer | ne (`[ADVISORY]`) |

`main` je chráněná větev: jen přes PR, s povinným zeleným `ci`, platí i pro admina.

## UI testování

- **Lokálně (agent `ui-tester`)**: pustí stack (`docker compose up -d` pro lokální Postgres + `npm run dev`), projde scénáře z issue a PR v prohlížeči přes Chrome DevTools MCP (headless) nebo vestavěný prohlížeč. Výstup: report jako komentář v PR, screenshoty mimo repozitář.
- **V CI (Playwright)**: deterministický e2e test hlavního toku *zákazník objedná → objeví se ve výrobě → výdej odškrtne*, viewport mobilu i tabletu. Lokálně `npm run e2e` (s `E2E_DATABASE_URL`), podrobně v [`e2e.md`](e2e.md).

Agent zkoumá a hledá, co test nepokryje; Playwright hlídá regresi.

## Nasazení

Od fáze 7, podrobně v `CLAUDE.md` sekce 9. Stejný server a stejný způsob jako beRich Journal a berich-td-server: **bez Dockeru**, API pod pm2 na `127.0.0.1`, web jako statický build za Apache vhostem (`/api` proxy), stávající PostgreSQL 17 s vlastní databází. Vhost a DNS mění admin serveru podle zadání v [`docs/ops/zadani-pro-admina.md`](ops/zadani-pro-admina.md) (DNS, Apache vhost, PostgreSQL, Node/pm2, zálohy, postup při selhání migrace, ověření).

Deploy: po merge do `main` vlastník spustí na serveru `scripts/deploy.sh`. **Před jakoukoli změnou serveru se agent zeptá vlastníka.** Tajemství jen v `.env` na serveru, nikdy v repozitáři.

## Co agenti nedělají

- nezačnou issue bez labelu `ready`;
- nemergují PR, nepushují do `main`, nepřepisují historii;
- nemění konfiguraci serveru ani DNS bez souhlasu;
- necommitují `.env` ani jiná tajemství;
- nerozšiřují rozsah mimo issue: nápady zapíšou jako issue *Nápad* (`phase-2`).
