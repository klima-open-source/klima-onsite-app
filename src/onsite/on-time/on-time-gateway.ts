/**
 * «Reportes a tiempo» on the wire (`GET /api/reports/on-time/mine`), and the
 * only file that knows its shape: the answer is read as `unknown`, narrowed
 * here and mapped to the app's own `MonthOnTime`. This month's count is asked
 * (the server names the month, in Bogotá), as the person and only as her
 * (`sentAs`). An answer that is not a count — a month that is none, a count
 * that is not whole, more on time than expected — is refused whole: the phone
 * never shows a number the server did not give.
 */
import { z } from 'zod';
import { AppError } from '~/core/errors';
import type { MonthOnTime } from '~/features/ranking/types';
import { ReportsEndpoint } from '~/features/reports/endpoints';
import type { OnsiteApi } from '../net/api';

/** A small GET, as the project's. */
const ON_TIME_TIMEOUT_MS = 15_000;
const MESSAGE_MALFORMED = 'La respuesta del servidor no es válida.';

/** `YYYY-MM`, the shape the server answers with. */
const MonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

/** A count of the month: whole numbers, never more on time than expected. The copy on the phone is read the same way. */
export const MonthOnTimeSchema = z
  .object({
    month: MonthSchema,
    onTime: z.number().int().min(0),
    expected: z.number().int().min(0),
  })
  .refine(count => count.onTime <= count.expected);

/** Her count of this month. Rejects without signal, or when the answer is not a count. */
export async function fetchMyOnTime(
  api: OnsiteApi,
  userId: string,
): Promise<MonthOnTime> {
  const raw = await api.request<unknown>(ReportsEndpoint.MY_ON_TIME, {
    timeoutMs: ON_TIME_TIMEOUT_MS,
    sentAs: userId,
  });
  const parsed = MonthOnTimeSchema.safeParse(raw);
  if (!parsed.success) throw new AppError('SERVER_ERROR', MESSAGE_MALFORMED);
  const { month, onTime, expected } = parsed.data;
  return { month, onTime, expected };
}
