import type { ApplicationSummary, Interview } from '@job-tracker/contracts/models'

export interface UpcomingRound {
  applicationId: string
  company: string
  interview: Pick<Interview, 'id' | 'round' | 'kind' | 'scheduledAt'> & { scheduledAt: Date }
}

/** Scheduled rounds that haven't started yet, soonest first. */
export function upcomingRounds(apps: ReadonlyArray<ApplicationSummary>, now: Date): Array<UpcomingRound> {
  return apps
    .filter((a) => a.status === 'interviewing' || a.status === 'applied' || a.status === 'offer')
    .flatMap((a) =>
      a.interviews.flatMap((i) =>
        i.outcome === 'scheduled' && i.scheduledAt && new Date(i.scheduledAt) >= now
          ? [{ applicationId: a.id, company: a.company, interview: { ...i, scheduledAt: new Date(i.scheduledAt) } }]
          : [],
      ),
    )
    .sort((x, y) => x.interview.scheduledAt.getTime() - y.interview.scheduledAt.getTime())
}
