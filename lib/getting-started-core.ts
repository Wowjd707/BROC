/**
 * The first-run checklist on the dashboard.
 *
 * Every step is worked out from what the organization actually has, never
 * ticked by hand: a checklist that can be marked done without doing the thing
 * teaches people to ignore it. Once every step is done the card goes away by
 * itself; it can also be hidden sooner.
 */

export interface GettingStartedFacts {
  sites: number;
  /** Entries of any kind, any year: emissions, water/waste/social, Scope 3. */
  entries: number;
  scope3Factors: number;
  /** People in the organization, including the one looking. */
  members: number;
  goals: number;
}

export interface GettingStartedStep {
  key: 'sites' | 'history' | 'factors' | 'team' | 'goal';
  title: string;
  detail: string;
  href: string;
  done: boolean;
}

export function gettingStartedSteps(f: GettingStartedFacts): GettingStartedStep[] {
  return [
    {
      key: 'sites', title: 'Add your sites', href: '/settings?tab=sites', done: f.sites > 0,
      detail: 'Every figure belongs to a site. Add them one by one, or import a list.',
    },
    {
      key: 'history', title: 'Bring in your history', href: '/data', done: f.entries > 0,
      detail: 'Enter figures, or import the export from the tool you are leaving, as it is.',
    },
    {
      key: 'factors', title: 'Load Scope 3 factors', href: '/scope3', done: f.scope3Factors > 0,
      detail: 'Import a ready-made factor file from factor-packs/ (US spend-based, UK travel and waste), or your own.',
    },
    {
      key: 'team', title: 'Invite a colleague', href: '/settings?tab=team', done: f.members > 1,
      detail: 'Editors enter data; viewers and auditors can only read.',
    },
    {
      key: 'goal', title: 'Set a target', href: '/goals', done: f.goals > 0,
      detail: 'Emissions, water or waste, including an SBTi 1.5 °C pathway.',
    },
  ];
}

/** The card shows to people who can act on it, until every step is done. */
export function showGettingStarted(steps: GettingStartedStep[], role: string | null | undefined): boolean {
  return (role === 'admin' || role === 'editor') && steps.some((s) => !s.done);
}
