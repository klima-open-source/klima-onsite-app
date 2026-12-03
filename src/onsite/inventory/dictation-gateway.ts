/**
 * How «Inventario hablado» reaches Klima from the phone, and the only file that knows the shape of its answers: read
 * as `unknown`, narrowed here, mapped to the app's own types. Two doors:
 *
 * - `createDictationGateway`: the call that sends one recording, for the outbox's run (`runner.ts`). It rides that run's
 *   signal and its person (`sentAs`): the client reads the token's own `sub` before each send, so a recording never goes
 *   out under someone else's session (a phone is shared). The audio goes as a file on disk, read by React Native's
 *   networking at send time. A file the phone cannot read is «retry later» (`UNKNOWN`), never a refusal. The server
 *   transcribes and reads it before it answers, so the phone waits for that too.
 * - `createInventoryApi`: what the screens ask: the proposals, saving, today's movements and the balance.
 */
import { z } from 'zod';
import { AppError, normalizeError } from '~/core/errors';
import { DictationField, InventoryEndpoint, INVENTORY_PAGE_SIZE } from '~/features/inventory/rules';
import type { Confirmation } from '~/features/inventory/schemas';
import {
  AdjustDirection,
  InventoryUnit,
  MovementKind,
  MovementStatus,
} from '~/features/inventory/types';
import type { InventoryMovement, ItemBalance, Proposals } from '~/features/inventory/types';
import type { Page } from '~/features/assignments/types';
import { uploadTimeoutMs } from '~/features/reports/outbox-timeouts';
import { HttpMethod } from '../net/api';
import type { OnsiteApi } from '../net/api';
import type { NativeFile } from '../outbox/sqlite-store';
import type { QueuedDictation } from './dictation-queue';

const SMALL_REQUEST_TIMEOUT_MS = 15_000;
/** Transcribing and reading a dictation (the server's own budget is about 90 s) comes after the upload. */
const READING_BUDGET_MS = 120_000;
const MESSAGE_FILE_UNREADABLE =
  'El teléfono no pudo leer la grabación. Se intenta de nuevo.';
const MESSAGE_MALFORMED = 'La respuesta del servidor no es válida.';

/** The recording's file as the sender hands it. */
export type DictationFile = Pick<NativeFile, 'uri' | 'mime' | 'size'>;

export interface DictationGateway {
  uploadDictation(dictation: QueuedDictation, file: DictationFile): Promise<void>;
}

export function createDictationGateway(deps: {
  api: OnsiteApi;
  sizeOfUri: (uri: string) => Promise<number | null>;
  signal: AbortSignal;
  sentAs: string;
}): DictationGateway {
  const { api } = deps;
  const run = { signal: deps.signal, sentAs: deps.sentAs };

  async function isWhole(file: DictationFile): Promise<boolean> {
    try {
      return (await deps.sizeOfUri(file.uri)) === file.size;
    } catch {
      return false;
    }
  }

  return {
    async uploadDictation(dictation, file) {
      // Checked here: a file that vanished would otherwise go as an empty part and be refused for good.
      if (!(await isWhole(file))) {
        throw new AppError('UNKNOWN', MESSAGE_FILE_UNREADABLE);
      }
      const form = new FormData();
      form.append(DictationField.ID, dictation.id);
      form.append(DictationField.SPOKEN_AT, dictation.spokenAt);
      // What time the phone thinks it is as it sends: the server corrects a time written by a wrong clock.
      form.append(DictationField.CLIENT_NOW, new Date().toISOString());
      form.append(DictationField.FILE, {
        uri: file.uri,
        type: file.mime,
        name: `${dictation.id}.m4a`,
      });
      try {
        await api.request(InventoryEndpoint.DICTATIONS, {
          method: HttpMethod.POST,
          body: form,
          timeoutMs: uploadTimeoutMs(file.size) + READING_BUDGET_MS,
          ...run,
        });
      } catch (err) {
        const error = normalizeError(err);
        // A refusal of a file the phone could not read is about the phone, not the recording.
        if (error.code === 'BAD_REQUEST' && !(await isWhole(file))) {
          throw new AppError('UNKNOWN', MESSAGE_FILE_UNREADABLE);
        }
        throw error;
      }
    },
  };
}

const MovementSchema = z.object({
  id: z.string(),
  kind: z.enum(MovementKind),
  adjustDirection: z.enum(AdjustDirection).nullable(),
  itemName: z.string(),
  itemKey: z.string(),
  quantity: z.number().nullable(),
  unit: z.enum(InventoryUnit),
  unitOther: z.string().nullable(),
  place: z.string().nullable(),
  note: z.string().nullable(),
  status: z.enum(MovementStatus),
  spokenAt: z.string(),
  confirmedAt: z.string().nullable(),
});

const ProposalsSchema = z.object({
  proposals: z.array(MovementSchema),
  unreadDictations: z.number(),
  unreadableDictations: z.number(),
});

const MovementsPageSchema = z.object({
  items: z.array(MovementSchema),
  hasMore: z.boolean(),
});

const BalancesPageSchema = z.object({
  items: z.array(
    z.object({
      itemKey: z.string(),
      itemName: z.string(),
      unit: z.enum(InventoryUnit),
      unitOther: z.string().nullable(),
      balance: z.number(),
      movedAt: z.string(),
    }),
  ),
  hasMore: z.boolean(),
});

function parsed<S extends z.ZodType>(schema: S, raw: unknown): z.output<S> {
  const result = schema.safeParse(raw);
  if (!result.success) throw new AppError('SERVER_ERROR', MESSAGE_MALFORMED);
  return result.data;
}

export interface InventoryApi {
  /** What the person's dictations proposed and she has not decided. Rejects without signal. */
  fetchProposals(userId: string): Promise<Proposals>;
  /** «Guardar»: her edits and discards, all or nothing. Needs signal. */
  confirm(userId: string, confirmation: Confirmation): Promise<void>;
  /** The movements confirmed today in her obra, a page at a time. */
  fetchToday(userId: string, offset: number): Promise<Page<InventoryMovement>>;
  /** The stock of each item of her obra, a page at a time. */
  fetchBalances(userId: string, offset: number): Promise<Page<ItemBalance>>;
}

export function createInventoryApi(api: OnsiteApi): InventoryApi {
  const page = (offset: number) => ({ limit: INVENTORY_PAGE_SIZE, offset });
  return {
    async fetchProposals(userId) {
      return parsed(
        ProposalsSchema,
        await api.request<unknown>(InventoryEndpoint.PROPOSALS, {
          timeoutMs: SMALL_REQUEST_TIMEOUT_MS,
          sentAs: userId,
        }),
      );
    },

    async confirm(userId, confirmation) {
      await api.request(InventoryEndpoint.CONFIRMATIONS, {
        method: HttpMethod.POST,
        body: confirmation,
        timeoutMs: SMALL_REQUEST_TIMEOUT_MS,
        sentAs: userId,
      });
    },

    async fetchToday(userId, offset) {
      return parsed(
        MovementsPageSchema,
        await api.request<unknown>(InventoryEndpoint.MOVEMENTS, {
          query: page(offset),
          timeoutMs: SMALL_REQUEST_TIMEOUT_MS,
          sentAs: userId,
        }),
      );
    },

    async fetchBalances(userId, offset) {
      return parsed(
        BalancesPageSchema,
        await api.request<unknown>(InventoryEndpoint.BALANCES, {
          query: page(offset),
          timeoutMs: SMALL_REQUEST_TIMEOUT_MS,
          sentAs: userId,
        }),
      );
    },
  };
}
