# STE Technical Prose

Engineering adaptation of **ASD-STE100 Simplified Technical English** for written technical prose. It applies **strict mode** to in-code and operational text and **flavored mode** to end-user documentation and UI copy.

## When to Use

- **In-code and operational prose (`strict`)**: Write or rewrite TSDoc, code comments, error messages, invariant warnings, commit messages, and runbooks.
- **End-user documentation (`flavored`)**: Write or rewrite READMEs, reference docs, guides, release notes, PR descriptions, and UI copy.
- **Prose review**: Audit existing technical text for STE violations and return a `Rule | Original | Simplified` table without editing the source.

> Chat replies stay out of scope.

## Core Principles

1. **Two Modes by Audience** — Apply **strict mode** (`<= 20` words, expanded contractions, strict modals, `WARNING`/`CAUTION`/`NOTE` callouts) to in-code prose. Apply **flavored mode** (`<= 20` words for instructions, `<= 25` for descriptions, natural connectors) to end-user prose.
2. **Plain, Consistent Vocabulary** — Use one term for one concept across a file or module. Pick short, plain words and replace vague or promotional adjectives with concrete facts.
3. **Active Voice & Simple Tenses** — Use active voice and simple tenses (infinitive, imperative, simple present, simple past, simple future). Replace stacked modals, nominalizations, and phrasal verbs.
4. **Tight Sentences & Structure** — Put one instruction in each sentence and place conditions before commands. Limit noun clusters to three words and paragraphs to six sentences.
5. **Preservation Guards & Review Mode** — Keep every fact, number, qualifier, and exact token intact. Change only non-compliant spans when rewriting, or output a violation table when reviewing.

## Structure

- `SKILL.md` — Skill entry point, mode definitions, writing rules, guards, and review format
- `metadata.json` — Skill metadata, standard reference, and inspiration attribution
- `README.md` — Human-readable overview, usage guide, and attribution

## Installation

```bash
npx skills add Pkcarreno/skills --skill ste-technical-prose
```

## Attribution & Origin

This skill builds on two sources:

- **Standard**: Adapted from [**ASD-STE100 Simplified Technical English**](https://asd-ste100.org) (Issue 9, January 2025), published by the **Aerospace, Security and Defence Industries Association of Europe (ASD)**.
- **Inspiration**: Inspired by [**`asd-ste100`**](https://github.com/woosal1337/blog/tree/main/videos/ep01-the-cure-for-ai-slop/asd-ste100) by **Vusal Ismayilov (`woosal1337`)**, from *"The cure for AI slop is a 1986 aircraft manual"*. This original adaptation targets written technical prose in `strict` and `flavored` modes, and skips chat replies.

> **Trademark & License Notice**: `ASD-STE100` is a registered EU trademark (No. 017966390) of ASD. This skill is unofficial and not affiliated with ASD. The repository's MIT license covers only these skill files. The ASD-STE100 standard is available from [asd-ste100.org](https://asd-ste100.org) under ASD's own terms.
