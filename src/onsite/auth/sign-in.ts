import { AppError, normalizeError } from '~/core/errors';
import { LoginSchema } from '~/features/auth/schemas';

/** The first problem with the form, in LoginSchema's own words; null when it can be sent. */
export function signInProblem(form: {
  email: string;
  password: string;
}): string | null {
  const result = LoginSchema.safeParse({
    email: form.email.trim(),
    password: form.password,
  });
  return result.success ? null : result.error.issues[0].message;
}

/**
 * What the screen says after a failed attempt: the server's message (wrong
 * credentials, 401) or the network one — what was typed stays. Always safe to
 * show: `AppError.message` is, and anything else is normalized first.
 */
export function signInFailureLine(err: unknown): string {
  return (err instanceof AppError ? err : normalizeError(err)).message;
}
