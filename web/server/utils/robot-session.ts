/**
 * The reminders robot's session for ONE request: signed in the first time something needs it and
 * signed out when the work ends. What the server derives from a visit (a transcript, a review, where
 * a message was posted) is written with it, once the author was proven with his own token; the
 * database refuses those rows to the technician's token. Shared by the review of a visit and its
 * publication, so that a request signs the robot in once (each sign-in is a call to Supabase Auth).
 */
import type { H3Event } from 'h3'
import { logger } from '~/core/logger'
import { botSession, endBotSession } from '~~/server/utils/reminder-bot'

/** `token` is `null` when the robot cannot sign in: logged here, and the caller derives nothing. */
export interface Robot {
  token: () => Promise<string | null>
}

/** `scope` is the logger scope the caller logs under, so a failed sign-in shows where it was needed. */
export async function withRobot<T>(
  event: H3Event,
  scope: string,
  work: (robot: Robot) => Promise<T>,
): Promise<T> {
  let pending: Promise<string | null> | undefined
  const robot: Robot = {
    token: () =>
      (pending ??= botSession(event).catch((err: unknown) => {
        logger.error(scope, err)
        return null
      })),
  }
  try {
    return await work(robot)
  } finally {
    const token = pending ? await pending : null
    if (token) await endBotSession(event, token)
  }
}
