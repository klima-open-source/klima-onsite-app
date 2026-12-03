/**
 * The terms and conditions, as legal approves them. Only legal changes this file,
 * and every change is a new `TERMS_VERSION` with its own row in `terms_versions`
 * (its hash is the text's SHA-256): a published text is never edited.
 *
 * A value in braces (`{NIT}`…) is one legal has not filled: while one is left, the
 * server does not offer the terms nor take a decision on them. The current version
 * has none, so it is published by its own migration (`20261203010000_terms_v2.sql`,
 * whose hash a test keeps equal to this text's). Version 2 replaces `2026-12-01`,
 * which never reached `terms_versions`; the NIT, a data e-mail and the policy's
 * address would go in a version 3 if legal wants them in the text.
 */
import { UserRole } from '~/types/user'

/** The day this text was written (legal confirms it before O&M is turned on). */
export const TERMS_VERSION = '2026-12-03'

/**
 * Who must decide before using the app as what they are. Residents and the office
 * get the same document when the owner and legal say so, by adding their role here
 * — for whoever reports, never in the way of a report.
 */
export const TERMS_REQUIRED_ROLES: readonly UserRole[] = [UserRole.OM_TECHNICIAN]

export function termsRequiredFor(role: UserRole): boolean {
  return TERMS_REQUIRED_ROLES.includes(role)
}

const PLACEHOLDER = /\{[A-Z][A-Z_]*\}/g

/** «{NIT}», «{CORREO_DATOS}», «{URL_POLITICA}»…: what legal has not filled yet, once each, in order. */
export function unfilledPlaceholders(text: string): string[] {
  return [...new Set(text.match(PLACEHOLDER) ?? [])]
}

export const TERMS_TEXT = `Términos y condiciones de Klima Onsite
Versión del 3 de diciembre de 2026

Klima Onsite es la app de SOLENIUM S.A.S. para el trabajo en las obras y granjas solares: reportes de obra, visitas de operación y mantenimiento (O&M), avisos de la oficina y asistencia. La app registra las visitas a los proyectos —quién va, a qué proyecto, cuándo, con qué fotos y notas— para que la empresa pueda revisar el trabajo que se hace en sus proyectos. Aquí te contamos qué datos tuyos usamos, quién los ve, cuánto tiempo los guardamos y qué derechos tienes.

1. Qué datos usamos. Tu nombre, tu correo y tu rol en la empresa. Lo que grabas, escribes y fotografías en la app. La hora de cada cosa, según la app y según tu teléfono. El sistema del teléfono, la versión de la app y un número al azar que identifica este teléfono para la app.

2. Tu ubicación.

Si eres técnico de O&M: Klima Onsite lee la ubicación de tu teléfono solo en estos momentos: cuando abres una visita, cada 10 minutos mientras la visita está abierta y tienes la app en pantalla, y cuando la cierras. Si lo permites, la app también sabe cuándo llegas a una granja de la empresa y cuándo sales de ella, aunque la app esté cerrada. Fuera de esos momentos no la lee: no sigue tu recorrido ni sabe dónde estás en tu casa o en tu tiempo libre. Guardamos también si el teléfono tenía la ubicación apagada o sin permiso, si la ubicación parecía simulada y si la hora del teléfono no cuadra con la nuestra. La usamos para comprobar en qué granja se hizo cada visita y cuánto duró. Si algo de una visita no se entiende, un grupo de máximo tres personas de la empresa puede pedirte que lo expliques, y antes de cualquier decisión se te escucha. Tu jefe y la oficina ven tus visitas y tus reportes, no tus puntos de ubicación. Tu teléfono puede avisarte que la app usa la ubicación: un ícono, un mensaje del sistema o una pregunta para seguir permitiéndolo. Es normal y no lo escondemos.

Si eres residente de obra o tienes una obra asignada: Klima Onsite lee la ubicación de tu teléfono cuando abres la app (como máximo una vez cada 10 minutos) y mientras grabas o tomas fotos de un reporte, para saber si el reporte se hizo en la obra. Solo la oficina lo ve. Con la app cerrada no la lee.

Si trabajas en la oficina sin obra asignada: Klima Onsite no lee tu ubicación.

Asistencia con tu cara: tiene su propia autorización, que firmas en la asistencia. Tu cara no sale del teléfono hacia Klima Onsite.

3. Para qué. Para organizar y comprobar el trabajo de obra y de O&M, publicar reportes y visitas en los canales internos de la empresa y mejorar la app.

4. Quién los ve. La oficina (ingenieros de proyectos, coordinación, calidad y líderes regionales de su zona) ve reportes y visitas. El grupo de auditoría (máximo tres personas nombradas por la gerencia) ve ubicaciones. Nos ayudan proveedores que guardan o procesan datos por nosotros, algunos fuera de Colombia: Supabase (base de datos), Vercel (servidor), Discord (canales internos), Groq (convierte el audio en texto) y Anthropic (ordena el texto del reporte). Nadie más, salvo una autoridad con orden legal.

5. Cuánto tiempo. La ubicación, 24 meses. Los reportes y las visitas, 5 años. Si una revisión está abierta, lo necesario para cerrarla. Tu respuesta a estos términos, mientras guardemos datos tuyos.

6. Tus derechos. Puedes conocer, actualizar y corregir tus datos; pedir prueba de esta autorización; saber cómo los usamos; pedir que se borren o retirar tu autorización cuando no haya un deber legal o contractual de guardarlos; y quejarte ante la Superintendencia de Industria y Comercio. Para ejercer estos derechos habla con tu jefe o con gestión humana.

7. Si no aceptas. Si eres técnico de O&M, sin esta autorización no puedes usar Klima Onsite como técnico de O&M, porque la app necesita registrar tus visitas así. Habla con tu jefe o con gestión humana.

8. Cambios. Si estos términos cambian, la app te muestra la versión nueva una vez y te pide aceptarla.`
