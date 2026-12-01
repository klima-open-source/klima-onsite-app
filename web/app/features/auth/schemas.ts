import { z } from 'zod'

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

export type LoginFormData = z.infer<typeof LoginSchema>
