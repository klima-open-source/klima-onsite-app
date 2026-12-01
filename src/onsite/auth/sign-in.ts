import { AppError, normalizeError } from '~/core/errors';
import { LoginSchema } from '~/features/auth/schemas';
import { COPIED_TEXTS } from '../home/texts';

const HTTP_SERVICE_UNAVAILABLE = 503;

export interface SignInProblems {
  email?: string;
  password?: string;
}

/** Each field's problem, in LoginSchema's own words; empty when the form can be sent. */
export function signInProblems(form: {
  email: string;
  password: string;
}): SignInProblems {
  const result = LoginSchema.safeParse({
    email: form.email.trim(),
    password: form.password,
  });
  if (result.success) return {};
  const problems: SignInProblems = {};
  for (const issue of result.error.issues) {
    const field = issue.path[0];
    if ((field === 'email' || field === 'password') && !problems[field]) {
      problems[field] = issue.message;
    }
  }
  return problems;
}

/**
 * What the screen says after a failed attempt, always the deck's own words:
 * «Correo o contraseña incorrectos.» for a 401, «Sin conexión…» for no signal
 * or an unavailable server (503). Anything else shows its `AppError` message,
 * which is always safe to show.
 */
export function signInFailureLine(err: unknown): string {
  const error = err instanceof AppError ? err : normalizeError(err);
  if (error.code === 'UNAUTHORIZED') return COPIED_TEXTS.badCredentials;
  if (
    error.code === 'NETWORK' ||
    error.context?.httpStatus === HTTP_SERVICE_UNAVAILABLE
  ) {
    return COPIED_TEXTS.network;
  }
  return error.message;
}
