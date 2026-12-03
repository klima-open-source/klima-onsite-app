import { z } from 'zod'
import { isPinFormat } from '~/features/auth/pin'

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

const CedulaField = z
  .string('Escribe tu cédula.')
  .trim()
  .min(1, 'Escribe tu cédula.')
  .max(32, 'La cédula no es válida.')

/** 4 to 8 digits; whether it is an easy one is checked apart, with the person's cédula at hand. */
const PinField = z
  .string('Escribe tu PIN.')
  .refine(isPinFormat, 'El PIN son de 4 a 8 números.')

const ConsentField = z.string('Falta aceptar la autorización.').trim().min(1, 'Falta aceptar la autorización.').max(64)


/**
 * What the phone sends to get the account of its device: nothing, or the answer to a CAPTCHA it solved (only passed
 * through, never required unless the server says so). Unknown fields are dropped.
 */
export const DeviceSchema = z.object({
  captchaToken: z.string().min(1, 'Falta la verificación de seguridad.').max(4096).optional(),
})

/**
 * The first entry of a registered person: her cédula, the one-time key she was handed and a PIN of her own, with the
 * version of the consent text she accepted. The cédula goes as typed: the server reduces it to digits and hashes it.
 */
export const ActivateSchema = z.object({
  cedula: CedulaField,
  key: z.string('Escribe la clave temporal.').trim().min(1, 'Escribe la clave temporal.').max(32, 'La clave temporal no es válida.'),
  pin: PinField,
  consentVersion: ConsentField,
})

/**
 * Entering on a new phone, or after a reinstall: cédula and PIN. The consent version is sent only when the server
 * asked for a new one.
 */
export const CedulaLoginSchema = z.object({
  cedula: CedulaField,
  pin: PinField,
  consentVersion: ConsentField.optional(),
})

/** The signed-in person changes her PIN: the current one, and a new one. */
export const ChangePinSchema = z.object({
  currentPin: z.string('Escribe tu PIN actual.').min(1, 'Escribe tu PIN actual.').max(64, 'El PIN no es válido.'),
  newPin: PinField,
})
