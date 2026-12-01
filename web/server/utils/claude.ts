/**
 * How the server reaches Claude, and the only file that knows.
 *
 * Two ways in, the first one configured wins:
 * - an Anthropic API key, straight to Anthropic;
 * - Vercel's AI Gateway, which on Vercel authenticates with the project's OIDC
 *   token (no key to keep), once the team has AI Gateway enabled.
 *
 * Neither way is required: with nothing configured there is no access, and
 * each caller carries on without Claude.
 */
import type { ClientOptions } from '@anthropic-ai/sdk'
import type { H3Event } from 'h3'
import Anthropic from '@anthropic-ai/sdk'
import { getVercelOidcToken } from '@vercel/oidc'
import { logger } from '~/core/logger'

/** How long each call may take, and how many times it is tried again: each caller's own budget. */
type CallLimits = Required<Pick<ClientOptions, 'timeout' | 'maxRetries'>>

/** One model, named the way each way in names it. */
export interface ModelChoice {
  /** As Anthropic's own API names it, e.g. `claude-opus-5-5`. */
  anthropic: string
  /** As the AI Gateway names it, e.g. `anthropic/claude-opus-5.5`. */
  gateway: string
}

export interface ModelAccess {
  client: Anthropic
  model: string
}

/** Built per request: the OIDC token rotates, and nothing may outlive the request. */
export async function modelAccess(
  event: H3Event,
  choice: ModelChoice,
  limits: CallLimits,
): Promise<ModelAccess | null> {
  const config = useRuntimeConfig(event)

  if (config.anthropicApiKey) {
    return {
      client: new Anthropic({ ...limits, apiKey: config.anthropicApiKey }),
      model: choice.anthropic,
    }
  }

  let token = config.aiGatewayApiKey
  if (!token) {
    try {
      // On Vercel: the current request's token. Locally: VERCEL_OIDC_TOKEN from `vercel env pull`.
      token = await getVercelOidcToken()
    } catch {
      return null
    }
  }
  return {
    client: new Anthropic({ ...limits, apiKey: token, baseURL: config.aiGatewayUrl }),
    model: choice.gateway,
  }
}

/** The text of Claude's answer, or null when it refused to give one. */
export function replyText(message: Anthropic.Message): string | null {
  if (message.stop_reason === 'refusal') {
    logger.error(
      'claude',
      new Error(`Refused: ${message.stop_details?.category ?? 'sin categoría'}`),
    )
    return null
  }
  return message.content.map((block) => (block.type === 'text' ? block.text : '')).join('')
}
