---
name: ste-technical-prose
description: ASD-STE100 Simplified Technical English for written technical prose. Load when writing, rewriting, or reviewing TSDoc, code comments, error messages, commit messages, READMEs, docs, release notes, PR descriptions, or UI copy. Skip for chat replies.
license: MIT
metadata:
  author: Pedro Carreño
  spec: ASD-STE100 Issue 9 (January 2025)
  source: https://asd-ste100.org
  inspiredBy: https://github.com/woosal1337/blog/tree/main/videos/ep01-the-cure-for-ai-slop/asd-ste100
  inspiredByAuthor: Vusal Ismayilov (woosal1337)
  version: '1.0.0'
---

# STE Technical Prose

Engineering adaptation of ASD-STE100 for written English technical prose.

## Scope and Modes

| Mode | Applies to |
| --- | --- |
| **strict** | Code-embedded and operational prose: TSDoc, code comments, error messages, invariant warnings, commit messages, runbooks |
| **flavored** | End-user prose: READMEs, reference docs, guides, release notes, PR descriptions, UI copy |

## Core Rules (Both Modes)

Apply every rule below across both modes.

- **Vocabulary:** Use one term for one concept across a file or module. Pick short, plain words (`start`, `use`, `help`, `make sure`, `do`, `give`, `show`, `before`, `after`, `about`, `get`, `also`). Replace vague or promotional adjectives with concrete technical facts.
- **Voice:** Write in active voice (`"The parser reads the file."`). Use passive voice in descriptive text only when the actor is unknown or irrelevant. Stative participles describe state and stay valid (`"The field is required."`).
- **Verbs and tenses:** Use simple tenses only: infinitive, imperative, simple present, simple past, and simple future. Prefer simple past over present perfect (`"The check failed."`) and direct verbs over stacked modals (`"This improves X."`), nominalizations (`"Analyze the log."`), or phrasal verbs (`"start"`, `"remove"`).
- **Sentences:** Put one instruction in each sentence unless two actions happen at the same time. Place a condition before its command with a comma (`"If the check fails, read the log."`). Write two sentences instead of using a semicolon. Connect related sentences with plain connectors (`then`, `but`, `thus`, `as a result`).
- **Articles and labels:** Keep articles (`a`, `an`, `the`) and demonstratives (`this`, `these`) in full sentences. Omit them in general statements (`"Workers isolate execution."`) and concise list labels (`"Frontend receives session JWT"`).
- **Noun clusters:** Limit multi-word nouns to three words. Unpack or hyphenate longer clusters (`"the handler that sets task-queue priority"`).
- **Structure:** Cover one topic per paragraph, up to six sentences. Format multi-step procedures as a numbered vertical list with one imperative action per item.

## Mode Rules

### Strict Mode (In-Code Prose)

- **Length:** Keep every sentence to 20 words or fewer.
- **Form:** Expand all contractions (`"do not"`, `"cannot"`). Use commas, colons, or periods instead of em dashes.
- **Precision vocabulary:** Use `must` for obligation (not `should` or `shall`), `can` for capability or permission (not `may`), `because` for cause (not `since`), `but` for contrast (not `however`), `make sure` (not `ensure`), and `use` or `with` instead of a dangling `using` clause. Keep standard software verbs (`check`, `test`, `parse`, `validate`).
- **Safety and invariant callouts:** Use `WARNING` for security, data-loss, or irreversible risks. Use `CAUTION` for degradation or unintended side effects. Use `NOTE` for non-actionable context only. State the command or condition first, then the risk, directly before the code or step it protects.

### Flavored Mode (End-User Prose)

- **Length:** Keep instructions to 20 words or fewer, and descriptive sentences to 25 words or fewer.
- **Vocabulary:** Allow natural technical connectors and modals (`however`, `should`, `using`) when they improve flow.
- **Contractions:** Expand contractions in documentation and PR descriptions. Allow contractions only in conversational UI microcopy.

## Guards

- **Preserve every fact:** Keep every number, condition, and scope qualifier (`"on macOS only"`, `"n=6"`). Split a long sentence instead of dropping qualifiers.
- **Preserve exact tokens:** Leave identifiers, paths, CLI flags, units, and verbatim error constants unchanged.
- **Minimal edit:** When rewriting existing prose, change only spans that break a rule and leave compliant text untouched.

## Review Mode

When asked to review prose without rewriting it, leave the original text untouched. Output a Markdown table (`Rule | Original | Simplified`) with one row per violation, plus one closing line for any intentional exceptions kept.
