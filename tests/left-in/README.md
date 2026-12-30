# Does "Left in by mistake?" find the right things?

We wrote the rules, stopped changing them (at commit `c14e590`), and only then tried them on documents we had never seen. That was on 30 December 2026.

| | Documents | With something found |
|---|---|---|
| Written by an AI, on request | 21 | 21 |
| Written by people, before ChatGPT came out | 225 | 3, and all three were fine as they were |

**The ones by an AI.** We wrote down 24 requests of one line each ([`asks.ts`](asks.ts)), the way a busy person types them. Half of them went to a smaller Claude model and half to a larger one (`haiku` and `sonnet` in Claude Code), each time without any memory or tools. Three times the AI asked for details instead of writing a document. The other 21 all had a line from the chatbot in them, like "Would you like me to expand on any section?", and 18 also had blanks, like "[Insert Date]". We read everything that was found, and none of it was a false alarm. The answers are in [`answers/`](answers), word for word. We only took out what the tool had told the AI about us: the name of a folder on our computer in three of them, and an email address in two.

**The ones by people.** These are 225 papers from GOV.UK, 806,000 words in total, all dated before 30 November 2022 ([`papers.txt`](papers.txt)). The three false alarms are "[region]" and "[organisation]", where a name was left out on purpose, and "[originally in error: ‘Defintions’]".

**What we changed afterwards.** The rules only found 245 of the 371 blanks in those 21 documents. So we added one: when a document has three different blanks, everything else in square brackets counts too. Now it's 359. That number is not a fair test, because we had seen the documents by then. A day later we made "XX" count before more words, as in "XX orders". The numbers in the table stayed the same both times.

## What this doesn't tell you

- How often people really send something like this. These documents came straight from the AI, and nobody had cleaned them up.
- How well it works in other languages than English, or with other AIs.
- Anything about wrong numbers or dates. It doesn't look for those.

## Try it yourself

```bash
npm test                                        # the 24 answers, with everything else
npx vitest run tests/left-in/papers.test.ts     # the 225 papers, read from GOV.UK
```
