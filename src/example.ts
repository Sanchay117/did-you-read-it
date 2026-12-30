/**
 * The 38-second example. The document is our sample, and we made up the times.
 * It is part of the page itself, so it opens even when the database is asleep.
 */
export const EXAMPLE_TITLE = 'Q1 customer onboarding plan'

export const EXAMPLE_SECTIONS: { heading: string; seconds: number }[] = [
  { heading: 'Executive summary', seconds: 21 },
  { heading: 'Background and context', seconds: 0 },
  { heading: 'Goals for the quarter', seconds: 0 },
  { heading: 'Where customers get stuck', seconds: 0 },
  { heading: 'The new onboarding steps', seconds: 0 },
  { heading: 'Roles and responsibilities', seconds: 0 },
  { heading: 'Timeline and milestones', seconds: 0 },
  { heading: 'Budget', seconds: 8 },
  { heading: 'Tools and integrations', seconds: 0 },
  { heading: 'Training the support team', seconds: 0 },
  { heading: 'Risks and how we handle them', seconds: 0 },
  { heading: 'How we will measure success', seconds: 0 },
  { heading: 'Communication plan', seconds: 0 },
  { heading: 'Next steps', seconds: 9 },
]

/**
 * Lines in our sample that nobody who read it would have sent. They are all in sections that this
 * sender never opened. Our list finds every second part, and shows it in red before someone sends.
 */
export const MISSED: { section: number; parts: string[] }[] = [
  { section: 1, parts: ['', 'As of my last update, I do not have access to your real customer numbers'] },
  { section: 2, parts: ['from ', '[insert current number]', ' days'] },
  // No list finds this one.
  { section: 6, parts: ['all new customers on 30 February'] },
]

export const EXAMPLE_SLIP = {
  spent: 'They spent 38\u00a0seconds on\u00a0this.',
  takes: 'It will take you about 22\u00a0minutes.',
  small: ['11\u00a0of 14\u00a0sections were never opened.'],
}

/** The example for code is a real change to this app. These times are made up. */
export const CODE_SECONDS: Record<string, number> = {
  'example.html': 6,
  'package.json': 4,
  'src/pages/home.tsx': 17,
  'src/ui/Home.tsx': 11,
}
