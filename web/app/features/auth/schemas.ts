import { z } from 'zod'
import { ClaimableRole } from '~/features/people/types'

export const LoginSchema = z.object({
  email: z.email('Escribe un correo válido.'),
  password: z.string().min(1, 'Escribe tu contraseña.'),
})

export const RecoverSchema = z.object({
  email: z.email('Escribe un correo válido.'),
})

export const MIN_PASSWORD_LENGTH = 8

export const NewPasswordSchema = z
  .object({
    password: z
      .string()
      .min(MIN_PASSWORD_LENGTH, `Usa al menos ${MIN_PASSWORD_LENGTH} caracteres.`),
    confirmation: z.string(),
  })
  .refine((value) => value.password === value.confirmation, {
    path: ['confirmation'],
    message: 'Las contraseñas no coinciden.',
  })

/** What the browser sends to finish a password link: the link's own session, plus the new password. */
export const SetPasswordSchema = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  password: z.string().min(MIN_PASSWORD_LENGTH, `Usa al menos ${MIN_PASSWORD_LENGTH} caracteres.`),
})

export type SetPasswordRequest = z.infer<typeof SetPasswordSchema>

/** What the native app sends to renew its session: the refresh token it holds, nothing else. */
export const NativeRefreshSchema = z.object({ refreshToken: z.string().min(1).max(4096) })

export type LoginFormData = z.infer<typeof LoginSchema>

/**
 * What the phone sends to get an account of its own: nothing, or the token of a CAPTCHA it solved. Unknown fields
 * (the app's version, say) are dropped, not refused.
 */
export const DeviceSchema = z.object({
  captchaToken: z.string().min(1, 'Falta la verificación de seguridad.').max(4096).optional(),
})

/** A person's name and her company as the database holds them (`claim_account` checks the same ranges). */
const MIN_NAME_LENGTH = 3
const MAX_NAME_LENGTH = 120
const MAX_COMPANY_LENGTH = 80
/** Longer than any code a project has: a guard on the size of the body, not a rule on the code. */
const MAX_CODE_LENGTH = 32

/**
 * What the phone sends to claim a person. The cédula travels as typed (the server reduces it to digits, hashes it
 * and forgets it); the project is the place's id in Solarverso, the project's code, or both (the code wins).
 */
export const ClaimSchema = z
  .object({
    cedula: z
      .string('Escribe tu cédula.')
      .trim()
      .min(1, 'Escribe tu cédula.')
      .max(32, 'La cédula no es válida.'),
    name: z
      .string('Escribe tu nombre.')
      .trim()
      .min(MIN_NAME_LENGTH, 'Escribe tu nombre completo.')
      .max(MAX_NAME_LENGTH, 'El nombre es demasiado largo.'),
    company: z
      .string('Escribe tu empresa.')
      .trim()
      .min(1, 'Escribe tu empresa.')
      .max(MAX_COMPANY_LENGTH, 'El nombre de la empresa es demasiado largo.'),
    role: z.enum(ClaimableRole, 'Elige tu cargo.'),
    solarversoId: z
      .number('La obra no es válida.')
      .int('La obra no es válida.')
      .positive('La obra no es válida.')
      .optional(),
    // Case, spaces and hyphens are no part of a project's code (its alphabet has none): a typo of that kind is not
    // a wrong code, which the database counts against the account.
    code: z
      .string()
      .transform((typed) => typed.toUpperCase().replace(/[\s-]/g, ''))
      .pipe(z.string().min(1).max(MAX_CODE_LENGTH, 'El código no es válido.'))
      .optional(),
    consentVersion: z
      .string('Falta aceptar la autorización.')
      .trim()
      .min(1, 'Falta aceptar la autorización.')
      .max(64),
  })
  .refine((claim) => claim.solarversoId !== undefined || claim.code !== undefined, {
    path: ['code'],
    message: 'Falta la obra: el lugar o el código.',
  })
