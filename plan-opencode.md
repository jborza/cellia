# English adaptation plan for `scripts/fetch.js`

Keep "Korben" persona name but adapt to English-speaking tech blogger style. Translate JSON/label keys to English. Full adaptation: prompts, logs, comments, MONTHS, stop words.

---

## 1. Prompt translations (6 blocks)

| Prompt | Line | Key changes |
|--------|------|-------------|
| `SYSTEM_PROMPT` | 405–426 | Keep Korben name, English style, remove `TUTOIEMENT INTERDIT`, replace French colloquialisms with English |
| `buildFreePrompt` | 429–449 | Remove "Traduis…en français", `TITRE_FR:` → `TITLE:`, `ACCROCHE:` → `HOOK:`, translate instructions |
| `buildPaidPrompt` | 452–473 | Remove "Traduis…en français", `"titre_fr"` → `"title"`, `"accroche"` → `"hook"`, translate |
| `scorerMeilleurArticle` | 203–213 | Translate to English (tech editor persona) |
| `rewriteFond` | 235–258 | Korben → English style, translate sections/format, remove "Langue français" |
| `rewriteEphemerisEvent` | 767–790 | Translate, remove "Traduis…en français", `"En ${event.year},"` → `"In ${event.year},"` |

## 2. Parsing key changes

| Location | Current | New |
|----------|---------|-----|
| `extractBodyFromRawJSON` L542 | `"titre_fr"` | `"title"` |
| `extractBodyFromRawJSON` L543 | `"accroche"` | `"hook"` |
| `parsePaidResponse` L588 | `json.titre_fr` | `json.title` |
| `parsePaidResponse` L589 | `json.accroche` | `json.hook` |
| `parseTextResponse` L646 | `TITRE_FR:` | `TITLE:` |
| `parseTextResponse` L650 | `TITRE_FR:` regex | `TITLE:` |
| `parseTextResponse` L656 | `ACCROCHE:` marker | `HOOK:` |
| `parseTextResponse` L666,677,683 | `ACCROCHE:` | `HOOK:` |

## 3. Variable renames

| Current | New | Used at |
|---------|-----|---------|
| `MONTHS_FR` (L79) | `MONTHS_EN` | L794 |
| `FR_STOP` (L946) | `EN_STOP` | L952 |
| `scorerMeilleurArticle` (L195) | `scoreBestArticle` | L1081 |
| `rewriteFond` (L232) | `rewriteFeatureArticle` | L1094 |

## 4. `MONTHS_FR` array (L79–82)
Replace with `['January','February','March','April','May','June','July','August','September','October','November','December']`

## 5. `FR_STOP` set (L946)
Replace French stop words with English equivalents (`the, a, an, of, in, to, is, are, it, this, that, and, or, for, with, on, at, by, from, as, be, was, were, been, have, has, had, do, does, did, but, not, what, all, can, will, would, etc.`)

## 6. Log messages & comments (~50+ locations)
All French log strings (`log()`, `ok()`, `warn()`, `err()`, `info()`) and code comments translated to English.
