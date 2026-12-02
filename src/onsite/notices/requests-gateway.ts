/**
 * «Lo que pediste» on the wire (`GET /api/blockers/mine`), and the only file
 * that knows its shape: the answer is read as `unknown`, narrowed here and
 * mapped to the app's own `MyBlocker`. The first page is asked, as the person
 * and only as her (`sentAs`): her newest requests.
 *
 * An item that cannot be read is left out, never the others; an unknown
 * reason reads as «Otro». The server's instants (with microseconds) are
 * written as the phone can read them on any engine.
 */
import { z } from 'zod';
import { AppError } from '~/core/errors';
import { ReportsEndpoint } from '~/features/reports/endpoints';
import {
  BlockerStatus,
  VarianceReason,
} from '~/features/reports/types';
import type { MyBlocker } from '~/features/reports/types';
import type { OnsiteApi } from '../net/api';

const FIRST_PAGE = 1;
/** A small GET, as the project's. */
const REQUESTS_TIMEOUT_MS = 15_000;
const MESSAGE_MALFORMED = 'La respuesta del servidor no es válida.';
/** `.123456` → `.123`: JavaScript reads milliseconds, not every engine more. */
const FRACTION_BEYOND_MS = /(\.\d{3})\d+/;

const PageSchema = z.object({
  items: z.array(z.unknown()),
  hasMore: z.boolean(),
});

const ItemSchema = z.object({
  id: z.string().min(1),
  description: z.string(),
  category: z.enum(VarianceReason).catch(VarianceReason.OTHER),
  status: z.enum(BlockerStatus),
  openedAt: z.string(),
  closedAt: z.string().nullable(),
  closedByName: z.string().nullable(),
});

function instantOf(text: string): string | null {
  const time = Date.parse(text.replace(FRACTION_BEYOND_MS, '$1'));
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

function itemOf(raw: unknown): MyBlocker | null {
  const parsed = ItemSchema.safeParse(raw);
  if (!parsed.success) return null;
  const item = parsed.data;
  const openedAt = instantOf(item.openedAt);
  if (openedAt === null) return null;
  return {
    id: item.id,
    description: item.description,
    category: item.category,
    status: item.status,
    openedAt,
    closedAt: item.closedAt === null ? null : instantOf(item.closedAt),
    closedByName: item.closedByName,
  };
}

/** Her newest requests and what became of them. Rejects without signal, or when the answer is not a page. */
export async function fetchMyRequests(
  api: OnsiteApi,
  userId: string,
): Promise<MyBlocker[]> {
  const raw = await api.request<unknown>(ReportsEndpoint.MY_BLOCKERS, {
    query: { page: FIRST_PAGE },
    timeoutMs: REQUESTS_TIMEOUT_MS,
    sentAs: userId,
  });
  const page = PageSchema.safeParse(raw);
  if (!page.success) throw new AppError('SERVER_ERROR', MESSAGE_MALFORMED);
  return page.data.items.flatMap(item => {
    const read = itemOf(item);
    return read ? [read] : [];
  });
}
