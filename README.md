# Did you read it?

Send a document with the time you spent reading it.

![The example: a plan with a yellow note on it. They spent 38 seconds on this. It will take you about 22 minutes. 11 of 14 sections were never opened.](docs/example.png)

It is for the team lead who gets long plans, reports and tickets from coworkers all week, and can't tell which ones the sender has read. In a [survey of 1,150 US desk workers](https://www.betterup.com/workslop) (BetterUp and Stanford, September 2025), 40% had been sent AI-made work with little in it during the last month. Sorting out each one took them about two hours.

## For the judges

**The app:** https://did-you-read-it.amplify.app (no account needed)<br>
**The video:** https://youtu.be/C60wOjeTTxc (2 min 26 s)

**See it in two minutes**

1. **Be the reader.** Open [the example](https://did-you-read-it.amplify.app/example) and press "Read only what they read". 22 minutes become 2.
2. **Be the sender.** Press "Try sending one", then "Start reading". Skim it for a few seconds, like on a busy day, and press "See my result". So far, only you can see it.
3. **Send it.** Press "Tell them what I didn't open", then "Get the link". Open that link in a private window, which counts as a second person. This is what your reader gets.
4. **Check one that you got.** Open [this page](https://did-you-read-it.amplify.app/#check) and paste something long that a chatbot wrote for you, or press "Use our sample". You get a polite reply to send back.
5. **Try it with code.** Open [the same example for a pull request](https://did-you-read-it.amplify.app/example-code). Or paste the link of any public pull request on [the first page](https://did-you-read-it.amplify.app) and press "Open it".

**What to check, and where**

| Question | Where to look |
|---|---|
| Has anyone done this before? | Plenty of tools tell a sender what the reader did. On 28 December 2026 we looked for one that tells the reader how much the sender has read, and found none. It builds on an idea from 1992: see [Thanks](#thanks). |
| Why does it need Amplify? | The sender can change any code that runs in their browser, so [the database has to be the one that says no](#why-it-needs-amplifys-database). Its rules are in [`migrations/`](migrations). One command puts them online together with the site. |
| Can the time be faked? | Try it on the live database. In a copy of this repo, run `npm ci`, then `npm run test:rules:live https://did-you-read-it.amplify.app`. It takes about 20 seconds and needs no AWS account. It tries the [24 ways to cheat](tests/cheat.test.ts) from the video, with the key that every visitor has. What we can't stop is under [What it can't do](#what-it-cant-do). |
| Was it built with the Amplify skill? | Yes. Here it is [being installed](docs/skill-installed.png), and [being used for the first deploy](docs/skill-used.png). |
| Can you read my document? | No. Open your browser's network panel and press "Get the link". The request is called `send_document`, and the text in it is locked. [`src/seal.ts`](src/seal.ts) locks it, before anything is sent. |
| What if nobody around me uses it? | You can still check what you got (step 4). Nobody else has to join, and nothing leaves your browser. Or [ask the sender to read it here first](https://did-you-read-it.amplify.app/#ask). |
| Does "Left in by mistake?" find the right things? | [The test and its results](tests/left-in): it found something in all 21 documents that an AI wrote, and gave 3 false alarms in 225 papers that people wrote. |
| Is it new for this contest? | Yes. The first commit is from 28 December 2026, three weeks after the contest opened. |

## How it works

**If you get the documents,** press "Check a document you got" and paste one. You see how long it will take you, and what looks left in by mistake, like "[Your Name]" or "As of my last update". Then you get a polite reply to send back. If the document is still on its way, press "Ask them to read it first". Whoever opens your link sees "Priya asked you to read your document here first."

**If you send one,** there are four steps:

1. **Paste your document, or choose a PDF.** It is split into sections, and you see what looks left in by mistake. No account needed.
2. **Read.** The page notes which section is open and for how long. The clock stops when you switch tabs, or when nothing moves for a while.
3. **See your own result first.** Nobody else can. If you skipped some of it, you can go back and read it, or press "Tell them what I didn't open". That puts a note at the top of their page: "I never opened 11 of these 14 sections. Please check them for me."
4. **Send.** You get a link. Your reader sees the time, the faded sections and the document. With "Read only what they read", our example takes them 2 minutes instead of 22.

There is no AI in it. "Left in by mistake?" is a list of patterns, and it runs in your browser. [We tried it](tests/left-in) on documents it had never seen: it found something in all 21 that came straight from an AI, and gave three false alarms in 225 papers that people wrote before ChatGPT. In a text that someone has already cleaned up, there may be nothing left to find.

It works for [code changes](#code-changes-too) too.

## Why it needs Amplify's database

**Nobody can open a document before it is sent, and nobody can change the result after, not even the sender, because the database itself refuses.**

A visitor's browser talks straight to the database, so our own code can't be the thing that keeps people honest. The rules are in [`migrations/`](migrations):

| Someone tries to | What stops them |
|---|---|
| Claim 20 minutes after 1 | The database notes when reading started and when it was sent. The time claimed must fit in between, plus 10 seconds for a slow connection. |
| Change the time later | A sent document can't be updated by anyone. |
| Delete it, read again and reuse the link | The database picks the link's id, so a deleted link stays dead. |
| Swap the text after reading an easy one | Fingerprints of every section are stored at the start. If the text doesn't match, the reader is told, and no time is shown. |
| Move a file of code to the ones that don't count | That list is part of every fingerprint, so the same thing happens. |
| Open or list someone's draft | Unsent documents are invisible to everyone. |

[`tests/rules.test.ts`](tests/rules.test.ts) tries all of that through the web, the way a cheater would. The 24 tries from the [video](https://youtu.be/C60wOjeTTxc) are in [`tests/cheat.test.ts`](tests/cheat.test.ts), under the same names.

## Fair to the sender

- We say "38 seconds spent here" and "never opened". We never say "didn't read" or "didn't understand", because we don't know that.
- A section counts as open long enough at anything slower than 650 words a minute. Normal reading is 175 to 300. The study is [Brysbaert, 2019](https://doi.org/10.1016/j.jml.2019.104047) ([free copy](https://osf.io/preprints/psyarxiv/xynwg)).
- The sender can add one line, like "I wrote this by hand". It is shown as their words, not as something we measured.
- The sender can leave the time out. The reader then sees "No time is shown here", and no number.
- Only the sender sees what looks left in by mistake, while they can still fix it. Their reader's page never shows it.

## Code changes too

For anyone who has to review AI-written code that the sender never looked at. You paste the link of a pull request into the same box, or the change itself, and go through it file by file.

![The code example: a change with a yellow note on it. They spent 38 seconds on this. 1,707 lines changed in 17 files. 13 of 17 files were never opened.](docs/example-code.png)

The example is a real change to this app. Only the time is made up.

There are three ways to get a change in:

- **Paste the link of a pull request** on GitHub or GitLab. Your browser gets the change straight from there. This works for public ones.
- **For a private one, or a GitLab or GitHub inside a company,** only you can open the link, so we don't try. We show you the same link with `.diff` at the end. You open it, copy the whole page and paste it.
- **Run `git diff main`** and copy all of it. On a Mac, `git diff main | pbcopy` copies it for you.

What is different for code:

- **The note fits into the pull request.** "Tell them what I didn't open" names the files, and one button copies that sentence together with the link. On the reviewer's page, each name jumps to its file.
- **Lines, not minutes.** Reading speeds come from studies of ordinary text. So we say "2 seconds for 402 lines", and what that means is up to you.
- **Time to stare.** The clock stops after 5 minutes without movement, or up to 10 for a long file. That is our own choice: we found no study on sitting still over code. A laptop shows about 35 lines here, and [reviewers find fewer problems above 500 lines an hour](https://smartbear.com/learn/code-review/best-practices-for-peer-code-review/), so one careful screen takes about 4 minutes.
- **Files nobody reads don't count.** Lock files, built files, images, and files that were only renamed or deleted are in a list of their own.
- **No "Left in by mistake?".** Square brackets and a TODO are normal in code.
- **The code stays exactly what you pasted.** If it has hidden characters, we show their numbers, like U+202E.

## What we store

The text is locked in the sender's browser, and so are the names of files. The key is the last part of the link, after the `#`, which browsers never send to a server. So we store text we can't read, plus the seconds per section, the fingerprints and two times: reading started, and sent. There are no names, no emails and no accounts. If someone asked you to read it here, their name is after the `#` too, so we never see it. The sender can delete it all from the browser they sent it from.

A PDF is read in the sender's browser too. The file never leaves it, only the locked text does. A pull request goes straight from GitHub or GitLab to that browser, so it never passes through us. They can see that someone asked for it.

If you start reading and never send, the text never leaves your browser. We keep only the fingerprints and the time you started. If you only check a document you got, nothing leaves your browser at all.

## What it can't do

- Time on a page doesn't prove that anyone understood it.
- You can fake it by opening each section and waiting. But nobody can hurry it: a note that says 20 minutes means that 20 minutes went by.
- Someone who edits the page's code can move time between sections. They still can't claim more in total than really passed since they started, plus those 10 seconds. The reader is told that too. If they leave a section out, the reader sees how many are missing.
- Someone can start over and send a better read. Each link shows one read, and we can't tell if there was another one before it.
- If you read it on paper or in another app, we don't know. Say so in your one line, or leave the time out.
- A document can have up to 100,000 characters. From a PDF it takes the words, the headings, the lists and the tables, but no pictures or charts. The sender and the reader are both told.
- It can't read a scan, or a PDF with a password. In a PDF that doesn't say what its headings are, we go by how they look, and that can be wrong. The sender sees the text first and can fix it.
- It can't open other links, like one to a Google Doc. Browsers don't let one site read another. It says so, and asks for the text instead.
- GitHub lets one network ask 60 times an hour without signing in, and each pull request takes two. After that you copy the plain page.
- The reader's minutes are an estimate, at 238 words a minute. People reading in a second language are often slower.
- Anyone who has the link can open the document.
- Asking is only asking. We can't tell you if someone opened your link, or make them use it, and anyone can type any name into one.
- "Left in by mistake?" knows blanks and what chatbots say, in English. It can't find a wrong number or date. Our sample goes live on "30 February", and only a reader notices that.
- If you clear your browser, you can't delete what you sent.

And for code changes:

- **Most people read code in their own editor, and we can't see that.** We only know which files were open here.
- If someone opens a file and walks away, those 5 to 10 minutes still count.
- We only know the files that were pasted. The page shows how many there are, to compare with the pull request.
- The name decides whether a file counts, for example `package-lock.json`. The reviewer sees the names and sizes of the ones that don't, not what is in them.
- It takes up to 80 files and 500 KB, about 14,000 lines. It never joins or shortens files to make a change fit.
- It doesn't look for bugs or passwords.

## Run it yourself

You need Node 22.12 or newer, Docker, and an AWS CLI that has `aws amplifygen3`.

```bash
npm ci
npm run local          # the database and the site, at http://localhost:5173
```

Tests:

```bash
npm test               # splitting, PDFs, what was left in, code changes, links, the clock, the lock, every sentence we show
npm run test:rules     # tries to break the database rules
npm run test:browser   # the whole thing in Chrome: laptop, phone, keyboard, accessibility
```

`npm run test:rules:live https://did-you-read-it.amplify.app` tries to break the rules of the live database instead. For that one you need no Docker and no AWS account.

Lines and files are counted the way git counts them. On 28 December 2026 we compared the two on 1,694 real commits from 49 projects on our own computer. In 1,631 of them every number was the same as git's. The other 63 were turned down with a reason: nothing in them to read, too big, or too many files.

Put it on your own AWS account:

```bash
aws amplifygen3 deploy
```

On Amplify's free plan it costs nothing to run. A database that nobody uses for 7 days gets paused there, so [one small visit a day](scripts/daily-visit.mjs) keeps it going.

## Where things are

| | |
|---|---|
| `src/split.ts` | Turns pasted text into sections |
| `src/file.ts` | Takes a file, and says what is missing or wrong |
| `src/pdf.ts`, `src/pages.ts`, `src/tables.ts` | Turn a PDF back into text with headings, lists and tables |
| `src/left-in.ts` | Finds blanks nobody filled in, and what a chatbot said |
| `src/change.ts` | Reads a code change, one section per file |
| `src/hidden.ts` | Finds the characters in code that you can't see |
| `src/link.ts` | Opens a pull request by its link |
| `src/clock.ts` | Counts reading time |
| `src/seal.ts` | Locks the text, makes the fingerprints and the link |
| `src/message.ts` | Every sentence on the yellow note |
| `src/ask.ts` | The link that asks someone to read it first |
| `src/api.ts` | The four things we ever ask the database |
| `src/ui/`, `src/pages/` | The screens |
| `migrations/` | The table and its rules |

## Thanks

- Built with the [AWS Amplify skill](https://github.com/aws/agent-toolkit-for-aws) for coding agents.
- "Edit Wear and Read Wear" (Hill, Hollan, Wroblewski and McCandless, 1992) showed where people had spent time in a document, 34 years ago. We turned it round, so the sender's own reading goes to the reader.
- PDFs are opened by [pdf.js](https://github.com/mozilla/pdf.js), Mozilla's PDF reader, under the [Apache License 2.0](public/pdf-reader-licence.txt).
- The font is [Schibsted Grotesk](https://github.com/schibsted/schibsted-grotesk), under the [Open Font License](public/font-licence.txt).

MIT licence.
