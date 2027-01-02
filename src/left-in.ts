/**
 * "Left in by mistake?" Finds two things that nobody means to send: blanks that were never
 * filled in, like [Your Name] or $X, and sentences that a chatbot wrote to the person who asked it.
 *
 * It is a list of patterns, in English. There is no AI in it, and the text stays in the browser.
 * It can't know what was a mistake, so all we ever do is ask.
 */
import { around, beginning, ending } from './shorten.ts'
import type { SplitDocument } from './split.ts'

/** One line with something in it that looks left in. */
export interface LeftIn {
  /** Which section it is in, or null for the title. */
  section: number | null
  /** What to show: the words around it, cut short. Every second part is something we found. */
  parts: string[]
  /** What we found, in full. */
  found: string[]
  /** Where in each of those the words are that gave it away. In a chatbot's sentence they can come late. */
  clues: Span[]
  /** In how many other lines we found the same. A document can say [Name] ten times. */
  more: number
}

// Blanks -----------------------------------------------------------------------------

/** What a blank asks for: [Your Name], [Start date], [Email]. */
const FIELD = [
  'names?', 'dates?', 'day', 'month', 'year', 'time', 'titles?', 'roles?', 'positions?', 'teams?', 'departments?', 'company', 'organi[sz]ation',
  'clients?', 'customers?', 'vendors?', 'managers?', 'owners?', 'authors?', 'recipients?', 'signature', 'locations?', 'city', 'country', 'region', 'address', 'venue',
  'e-?mails?', 'phone', 'number', 'contact(?: details| info(?:rmation)?| person)?', 'website', 'url', 'links?', 'amounts?', 'budget', 'price', 'costs?', 'percent(?:age)?',
  'figures?', 'metrics?', 'values?', 'targets?', 'baseline', 'quantity', 'version', 'industry', 'sector', 'duration', 'deadline', 'platform', 'tool', 'system', 'products?',
  'projects?', 'dd', 'mm', 'yyyy', 'tb[dca]', 'n', 'x+', '#',
].join('|')
const BEFORE_FIELD = [
  'the', 'a', 'your', 'our', 'their', 'full', 'first', 'last', 'start', 'end', 'due', 'effective', 'launch', 'meeting', 'event', 'contact', 'job', 'phone', 'mobile', 'work',
  'street', 'target', 'current', 'previous', 'new', 'old', 'total', 'estimated', 'approved', 'specific', 'relevant', 'exact', 'actual', 'legal', 'company', 'client', 'customer',
  'vendor', 'project', 'product', 'team', 'department', 'manager', 'employee', 'platform', 'tool', 'system', 'city', 'account', 'reference', 'contract', 'hr',
].join('|')
const ONE_FIELD = new RegExp(`^(?:(?:${BEFORE_FIELD})(?:['’]s)?\\s+)*(?:${FIELD})(?:\\s+(?:\\d{1,2}|[a-d]|here))?$`, 'i')

/** What someone still has to do: [Insert chart], [describe the problem], [check with legal]. */
const TO_DO = /^(?:insert|add|enter|fill in|specify|describe|include|attach|provide|list|choose|select|pick|replace|link to|name of|number of|date of|amount of|type of|placeholder|to be|check|confirm|verify|ask|needs?|fix|e\.g\.)\b(?!\s*:)/i
/** [X] weeks, [$X], [X%], [X-Y months] */
const AN_X = /^(?:up to\s+)?[$£€₹]?\s?(?:X{1,4}|N)(?:[,.]X{2,3})*\s?(?:%|k|m|bn)?(?:\s?[-\u2013\u2014]\s?[$£€₹]?(?:X{1,4}|Y{1,4})%?)?(?:\s+(?:of\s+[XYN]|[a-z]+(?:\/[a-z]+)?))?$/
/** What people count: XX orders, XX business days. It is a list, because "Phase XX was" and "XX chromosomes" are fine as they are. */
const COUNTED = `(?:(?:active|additional|business|more|new|open|paying|support|working) )?(?:${[
  'seconds?', 'minutes?', 'hours?', 'days?', 'weeks?', 'months?', 'quarters', 'years?', 'percent', 'points', 'people', 'staff', 'employees', 'hires', 'users', 'customers', 'clients', 'members',
  'subscribers', 'visitors', 'students', 'participants', 'respondents', 'applicants', 'candidates', 'partners', 'suppliers', 'vendors', 'companies', 'teams', 'stores', 'sites', 'offices',
  'locations', 'cities', 'countries', 'orders', 'sales', 'leads', 'deals', 'contracts', 'invoices', 'payments', 'transactions', 'accounts', 'licen[cs]es', 'seats', 'units', 'items', 'products',
  'projects', 'tasks', 'tickets', 'requests', 'issues', 'bugs', 'errors', 'incidents', 'complaints', 'cases', 'calls', 'e-?mails', 'messages', 'meetings', 'visits', 'sessions', 'sign-?ups',
  'downloads', 'reviews', 'responses', 'records', 'files', 'pages',
].join('|')})\\b`
/** What people really put between square brackets. */
const NOT_A_BLANK = /^(?:sic|redacted|signed|end$|end of|image|photo|picture|figure|fig|table|chart|video|audio|footnote|note|source|see|accessed|online|emphasis|translated|updated?|draft|withdrawn|applause|laughter|inaudible|pause|break|page|cc|pdf|html|optional|edit|hidden|closed|new$|crosstalk)\b/i

/** [Name, Title, Email, Phone] */
const inParts = (words: string) => words.split(/\s*(?:[/,&|]|\bor\b|\band\b)\s*/i).filter(Boolean)

/** With this many different ones, the document is a form that nobody filled in. Then the rest of what is in brackets is a blank too. */
const A_FORM = 3
/** A footnote, or how far something is. People put those in brackets in any document. */
const NEVER_A_BLANK = /^(?:[\d\s,;–-]+|done|in progress|not started|on hold|to do|high|medium|low|yes|no|x)$/i

/** Is this a blank? `alone` is true when it is all there is on its line, in its cell or behind a colon. */
function isBlank(inside: string, alone: boolean, inForm: boolean): boolean {
  const words = inside.replace(/[*_`"“”]/g, '').trim()
  if (!words || /\d{3}/.test(words) || NOT_A_BLANK.test(words)) return false
  if (inForm && !NEVER_A_BLANK.test(words)) return true
  if (AN_X.test(words) || TO_DO.test(words) || /\byour\s+\p{L}{2}/iu.test(words) || /\bTB[DC]\b/.test(words)) return true
  const parts = inParts(words)
  if (parts.length && parts.every((part) => ONE_FIELD.test(part))) return true
  // "Reason: [lost orders or revenue]" is a blank. "Status: [Done]" and "Status: [In progress]" are not.
  return alone && /\p{L}{3}.*[\s/]/u.test(words) && !/\d|^(?:in progress|not|no|on hold|to do)\b/i.test(words)
}

const BRACKETS = /\[([^[\]\n]{1,160})\](?![([])/g
const OTHER_BLANKS = [
  /\{\{\s*[\p{L}][^{}\n]{0,60}\}\}|<<[^<>\n]{1,60}>>|\*\|[A-Z][^|\n]{0,40}\|\*/gu, // {{first_name}}, <<Name>>, *|FNAME|*
  /<(?:insert|your|add|enter|company|client|customer)\b[^<>\n]{0,60}>/gi, // <insert name>
  /\((?:[^()\n]{0,30}:\s*)?(?:add|insert|put|paste|include|enter|attach)\b[^()\n]{0,80}\bhere\b\.?\s*\)/gi, // (Source: add the survey here.)
  /^(?:add|insert|paste)\b[^.\n]{0,60}\bhere$/gi, // Insert chart here
  /(?<![\p{L}\d$£€₹])[$£€₹]\s?X+(?:[,.]X+)*(?:\s?(?:k|m|bn|million))?(?![\p{L}\d$])/gu, // $X, $XX,XXX
  /(?<![\p{L}\d.])X{1,3}(?:[.,]X{1,2})?\s?%/gu, // XX%
  new RegExp(`(?<![\\p{L}\\d])(?:20XX|202X|XX+(?= ${COUNTED})|XX+(?:[/.-]XX+)+)(?![\\p{L}\\d])`, 'gu'), // 20XX, XX days, XX/XX/XXXX
  /(?<![\p{L}\d-])(?:TBD|TBC|TODO|FIXME)(?![\p{L}\d-])/gu,
  /\blorem ipsum\b|\bcitation needed\b/gi,
  // What Word and Excel leave behind.
  /\bError! (?:Reference source|Bookmark) not (?:found|defined)\b|\bClick (?:or tap )?(?:here )?to enter (?:text|a date)\b|^Choose an item\.?$|\bComment(?:ed)? \[[A-Z]{1,4}\d+\]/gi,
  /#(?:REF!|DIV\/0!|VALUE!|NAME\?)/g,
  /\b(?:Section|Figure|Table|Chapter|Equation|Appendix) \?\?/g,
]

// Chatbots ---------------------------------------------------------------------------

/** Nobody writes these in their own words. */
const CHATBOT = [
  /\bas an? (?:AI|artificial intelligence)(?: language)? (?:model|assistant)\b/gi,
  /\b(?:as of|since) my (?:last|latest|most recent) (?:knowledge |training )?(?:update|cut-?off)\b/gi,
  /\bmy (?:knowledge|training)(?: data)? cut-?off\b/gi,
  /\bI (?:do not|don['’]t|cannot|can['’]t) (?:have (?:direct |real-time |live )?access to|access|browse) (?:the internet|the web|real-time|live data|your (?:actual|real|specific|internal|current))\b/gi,
  /\b(?:ChatGPT|Claude|Gemini|Copilot) can make mistakes\b/g,
  /^(?:ChatGPT said:?|Regenerate response|Copy code)$/gim,
  /oaicite|contentReference\[|citeturn\d|\bturn\d+(?:search|view|news)\d+|【\d+†|utm_source=(?:chatgpt|openai|copilot|perplexity)/gi,
]

/** What it offers to do with the text it just wrote. People offer things too, but not to reformat a plan at the end of that same plan. */
const REWORK = '(?:expand|tailor|turn|convert|reformat|format|shorten|condense|rewrite|revise|refine|adapt|adjust|customi[sz]e|flesh out|elaborate|simplify|go deeper|break down|save)'
const A_TEXT = '(?:versions?|templates?|tables?|slides?|deck|presentation|one-pager|summary|overview|outline|checklist|sections?|draft|report|spreadsheet|document|doc|pdf|charts?|memo|plan|proposal|policy|strategy|guide|analysis|comparison|update|clauses?)'
const OFFER = `(?:also )?(?:${REWORK}\\b|(?:add|create|draft|write|generate|develop|produce|prepare|make|include|provide|update|put together|fill in)\\b[^.\\n]{0,80}?\\b${A_TEXT}\\b)`

/** Some of these are fine in an email. So they only count in a document with headings. */
const TO_WHO_ASKED = [
  `\\b(?:would you like|do you want|want) me to(?:\\s*:|\\s+${OFFER})`,
  `\\blet me know (?:if you(?:['’]d| would) like me to|how you(?:['’]d| would) like to (?:customi[sz]e|tailor|adjust|adapt|change))\\b`,
  `\\bif you(?:['’]d like| would like| want| share| tell me| give me| provide)\\b[^.\\n]{0,160}?\\bI(?:['’]ll| can| could) ${OFFER}`,
  `\\bI can (?:also )?${REWORK} (?:this|these|it|any)\\b`,
  `\\bI['’]ll (?:create|draft|write|prepare|generate|put together)\\b[^.\\n]{0,100}?\\b${A_TEXT}\\b[^.\\n]{0,40}?\\bfor you\\b`,
  `\\bhappy to (?:help you (?:write|create|draft)|${REWORK}|(?:create|draft|write) (?:this|it|an?|the))\\b`,
  `\\byou didn['’]t (?:give|tell|specify|mention|provide|share|say)\\b[^.\\n]{0,120}?\\b(?:assumed|assumptions|placeholders?)\\b`,
  `\\bI don['’]t (?:have (?:any )?(?:details|information|specifics) (?:about|on)|know) your (?:actual |specific )?(?:company|organi[sz]ation|business|team|industry|launch|setup)\\b`,
  `\\bfeel free to (?:customi[sz]e|tailor|adjust|modify|adapt|replace|swap)\\b`,
  `\\b(?:replace|fill in|update|adjust|adapt|customi[sz]e|swap (?:in|out)) (?:the |all |these |any )*(?:bracketed|placeholders?)\\b`,
  `\\bswap(?:ping)? in your\\b|\\byour (?:actual|real) (?:\\w+ )?(?:data|numbers|figures|details|information|costs|budget|results)\\b`,
  `\\bplaceholder (?:details|numbers|figures|data|names|amounts|dates)\\b`,
  `\\btemplate (?:[^.\\n]{0,30} )?you can (?:fill in|adapt|customi[sz]e|edit|adjust|tailor)\\b`,
  `\\bI hope this (?:helps|draft|document|template|plan)\\b`,
  `^(?:certainly|sure|of course|absolutely)! (?:here|below|I|let)\\b[^.!?:\\n]*[.!?:]?`,
  `^here(?:['’]s| is) (?:an?|the|your) (?:\\w+[ -]){0,5}(?:version|draft|rewrite)\\b[^.!?:\\n]{0,60}:`,
  // What they said to it.
  `(?<=^|[.!?:] )(?:rewrite|rephrase|reword|shorten|polish|expand on) this\\b[^.\\n]{0,30}?\\b(?:so|to|in|for|if)\\b`,
].map((words) => new RegExp(words, 'gi'))

// Looking ----------------------------------------------------------------------------

/** Every piece of text that can hold a blank by itself: a line, or a cell of a table behind the name of its row. */
function linesOf(text: string): string[] {
  const CODE = /^\s*(?:```|~~~)/
  const lines = text.split('\n')
  // An odd one means that a long block was cut in two. Then we can't tell what is code, so we look at all of it.
  const closed = lines.filter((line) => CODE.test(line)).length % 2 === 0
  let inCode = false
  return lines.flatMap((raw) => {
    if (closed && CODE.test(raw)) inCode = !inCode
    if (inCode) return []
    const line = raw
      .replace(/!?\[([^\]\n]{0,300})\]\(((?:[^()\s]|\([^()]{0,200}\)){0,500})(?:\s+"[^"\n]{0,200}")?\)/g, '$1 ($2)')
      .replace(/^\s*(?:(?:[-*+•·▪◦‣]|\d{1,3}[.)]|>|#{1,6})\s+)+/, '')
      .replace(/^\[[ xX]\]\s+/, '')
      .replace(/\*\*|__|`/g, '')
      .replace(/(^|[\s("“])([*_])(\S(?:[^*_\n]{0,300}\S)?)\2(?![\p{L}\d])/gu, '$1$3')
      .trim()
    if (!/^\|.*\|$/.test(line)) return line ? [line] : []
    const [first = '', ...rest] = line.slice(1, -1).split('|').map((cell) => cell.trim())
    return [first, ...rest.map((cell) => (first && cell ? `${first}: ${cell}` : cell))].filter((cell) => /[^\s:|-]/.test(cell))
  })
}

type Span = [from: number, to: number]

const all = (line: string, rules: RegExp[]): Span[] =>
  rules.flatMap((rule) => [...line.matchAll(rule)].map((found): Span => [found.index, found.index + found[0].length]))

function bracketsIn(line: string, inForm: boolean): Span[] {
  return [...line.matchAll(BRACKETS)].flatMap((found): Span[] => {
    const [before, after] = [line.slice(0, found.index), line.slice(found.index + found[0].length)]
    if (/^:\s*(?:https?:|\/|<)/.test(after)) return [] // [1]: https://...
    const alone = /(?:^|:\s*)$/.test(before) && /^[\s.*]*$/.test(after)
    if (!isBlank(found[1]!, alone, inForm)) return []
    // $[amount] and [X]% are one thing.
    return [[found.index - (/[$£€₹]$/.test(before) ? 1 : 0), line.length - after.length + (after.startsWith('%') ? 1 : 0)]]
  })
}

/** The whole sentence, because all of it was meant for someone else. */
function chatbotIn(line: string, rules: RegExp[]): Span[] {
  return all(line, rules).map(([from, to]) => {
    const start = [...line.slice(0, from).matchAll(/[.!?:]["'”’)]*\s+/g)].at(-1)
    const end = /[.!?:](?=["'”’)]*(?:\s|$))/.exec(line.slice(to))
    return [start ? start.index + start[0].length : 0, /[.!?:]$/.test(line.slice(from, to).trim()) ? to : end ? to + end.index + 1 : line.length]
  })
}

/** In order, and the ones that touch become one. */
function joined(spans: Span[]): Span[] {
  const out: Span[] = []
  for (const [from, to] of spans.sort((a, b) => a[0] - b[0] || b[1] - a[1])) {
    const last = out.at(-1)
    if (last && from <= last[1]) last[1] = Math.max(last[1], to)
    else out.push([from, to])
  }
  return out
}

/** How many characters we show: of what we found, and of the words around it. */
const LONGEST = 100
const AROUND = 44

/** What we found with the words around it, from the start of the sentence to the end of it. */
function partsOf(line: string, spans: Span[], clues: Span[]): string[] {
  const parts: string[] = []
  let at = 0
  for (const [i, [from, to]] of spans.entries()) {
    const between = line.slice(at, from)
    const shown = around(line.slice(from, to), clues[i]!, LONGEST)
    // When it starts in the middle of a long sentence, the sentence before that one is no help.
    if (!i) parts.push(shown.startsWith('…') ? '' : ending(between.replace(/^.*[.!?]\s+(?=\S)/s, ''), AROUND))
    else parts.push(between.length <= AROUND ? between : `${beginning(between, AROUND / 2)} ${ending(between, AROUND / 2).slice(1)}`)
    parts.push(shown)
    at = to
  }
  return [...parts, beginning(line.slice(at).replace(/(?<=[.!?])\s.*$/s, ''), AROUND)]
}

/** In a text without headings, like an email, every section is named after its own first words. */
const hasHeadings = ({ sections }: SplitDocument) =>
  sections.filter(({ heading, text }) => !text.replace(/[*_#]/g, '').startsWith(heading.replace(/…$/, '').slice(0, 20))).length >= 2

/** Each different thing once, in the order of the document. */
export function findLeftIn(document: SplitDocument): LeftIn[] {
  const chatbot = hasHeadings(document) ? [...CHATBOT, ...TO_WHO_ASKED] : CHATBOT
  const texts = [document.title, ...document.sections.map(({ heading, text }) => `${heading}\n${text}`)].map(linesOf)
  const sure = texts.flat().flatMap((line) => bracketsIn(line, false).map(([from, to]) => line.slice(from, to).toLowerCase()))
  const inForm = new Set(sure).size >= A_FORM
  const first = new Map<string, LeftIn>()
  const lines: LeftIn[] = []
  texts.forEach((text, i) => {
    const section = i ? i - 1 : null
    for (const line of text) {
      const spans = joined([...bracketsIn(line, inForm), ...all(line, OTHER_BLANKS), ...chatbotIn(line, chatbot)])
      if (!spans.length) continue
      const found = spans.map(([from, to]) => line.slice(from, to))
      const before = found.map((words) => first.get(words.toLowerCase()))
      if (before.every(Boolean)) {
        before[0]!.more++
        continue
      }
      const hits = [...bracketsIn(line, inForm), ...all(line, OTHER_BLANKS), ...all(line, chatbot)].sort((a, b) => a[0] - b[0])
      const clues = spans.map(([from, to]): Span => {
        const [start, end] = hits.find((hit) => hit[0] >= from && hit[1] <= to)!
        return [start - from, end - from]
      })
      const here: LeftIn = { section, parts: partsOf(line, spans, clues), found, clues, more: 0 }
      found.forEach((words, i) => before[i] ?? first.set(words.toLowerCase(), here))
      lines.push(here)
    }
  })
  return lines
}

// Showing it in the text -------------------------------------------------------------

const exactly = (text: string) => text.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&')

/** Cuts a text at everything we found. Every second part is something we found. */
export const cutAt = (lines: LeftIn[]): RegExp | null =>
  lines.length ? new RegExp(`(${[...new Set(lines.flatMap(({ found }) => found))].sort((a, b) => b.length - a.length).map(exactly).join('|')})`, 'i') : null

/** Signs that we leave out or add when we show a line: ** and _, and the | of a table. */
const SIGNS = '[\\s*_`|:]'
const loosely = (text: string) => [...text.replace(new RegExp(SIGNS, 'g'), '')].map(exactly).join(`${SIGNS}*`)

/** Where it is in the text as it was pasted, from and to. */
export function placeIn(pasted: string, { parts, found }: LeftIn): Span | null {
  const what = loosely(found[0]!)
  for (const before of [loosely(parts[0]!.replace(/^…/, '')), '']) {
    const there = new RegExp(`(${before}${SIGNS}*?)(${what})`, 'i').exec(pasted)
    if (there) return [there.index + there[1]!.length, there.index + there[0].length]
  }
  return null
}
