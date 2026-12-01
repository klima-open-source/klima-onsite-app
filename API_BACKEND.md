# API Backend — App de Asistencia Facial (ZenTrack)

Documento de referencia para el desarrollador de backend. Describe los **2 endpoints** que consume la app móvil y el significado de **cada campo** que envía.

Fuente en la app: `src/facial/services/BackendService.ts` y `src/facial/constants/backend.ts`.

---

## 1. Listado de proyectos

```
GET /api/project/project_list/
Authorization: token <PROJECT_LIST_TOKEN>
Timeout de la app: 10 s
```

La app lo llama al sincronizar el dashboard. Acepta como respuesta un **array JSON** directo o un objeto paginado `{ "results": [...] }`.

Por cada proyecto la app lee estos campos (acepta varios alias, basta con enviar uno de cada grupo):

| Campo (alias aceptados) | Tipo | Significado |
|---|---|---|
| `id` / `pk` | string o número | **Obligatorio.** Identificador único del proyecto en el backend. La app lo guarda como `remote_id` y lo devuelve luego en cada registro como `project_id`. Si falta, el proyecto se ignora. |
| `name` / `nombre` | string | Nombre visible del proyecto. Si falta, se usa el id. |
| `lat` / `latitude` / `latitud` | número | Latitud del sitio del proyecto. |
| `lon` / `lng` / `longitude` / `longitud` | número | Longitud del sitio del proyecto. |
| `radius` / `radio` / `radio_metros` | número | Radio de geocerca en **metros** alrededor del punto del proyecto. La app lo usa para validar que el check-in ocurre dentro del sitio. |

Comportamiento importante: tras una sincronización exitosa la app **elimina los proyectos locales que ya no vienen en la lista**. La lista del backend es la fuente de verdad.

---

## 2. Registro de entrada/salida (check-in / check-out)

```
POST /api/people/checkinout/register/
Authorization: Token <PUBLISH_TOKEN>
Content-Type: multipart/form-data
Timeout de la app: 60 s (incluye foto)
```

La app trabaja **offline-first**: los registros se guardan en SQLite y se publican en lotes de hasta 100 cuando hay conexión (automáticamente tras cada check-in y con el botón "Sincronizar"). Cada registro es un POST independiente.

### Campos del formulario

#### Identidad de la persona

| Campo | Presencia | Significado |
|---|---|---|
| `id` | Siempre | **Cédula** de la persona al momento del registro (snapshot — no cambia aunque luego se edite la persona). |
| `name` | Siempre | Nombre completo de la persona (snapshot, mismo criterio). |

#### Evento

| Campo | Presencia | Significado |
|---|---|---|
| `type` | Siempre | `"in"` = Entrada, `"out"` = Salida. |
| `date` | Siempre | Fecha y hora del evento en formato `YYYY-MM-DDTHH:mm:ss-05:00` (zona fija de Colombia). ⚠️ Proviene del **reloj del teléfono, que es falsificable**. Es el valor que se muestra a humanos, pero su veracidad se valida con los campos de integridad de abajo. |
| `observation` | Siempre | Comentario libre del usuario. Viaja **siempre**, vacío si no hay comentario — persistirlo como `null` cuando llegue vacío. |
| `app_version` | Siempre | Versión de la app (ej. `"1.2.4"`) **al momento del envío**, para acotar debugging por versión. ⚠️ Como la app es offline-first, un registro capturado con una versión puede publicarse con una más nueva tras actualizar. |
| `os_name` | Siempre | Sistema operativo del dispositivo que envía el registro: `"android"` o `"iOS"`. Se incluye también al sincronizar registros pendientes de versiones anteriores. |

#### Señales de integridad horaria (anti-manipulación del reloj)

Estos campos permiten al backend detectar si el usuario alteró el reloj del teléfono para falsear la hora de asistencia. El **backend es quien emite el veredicto**; la app solo transporta las señales.

| Campo | Presencia | Significado |
|---|---|---|
| `in_elapsed_ms` / `out_elapsed_ms` | Si está disponible (solo el que corresponda a `type`) | Entero de milisegundos del **reloj monotónico** del dispositivo (tiempo desde el arranque, no manipulable por el usuario) capturados en el momento del registro. iOS produce internamente una fracción de milisegundo, que la app redondea al enviar. **Uso:** entre la Entrada y la Salida de una misma persona, comparar `Δelapsed_ms` contra la diferencia de los `date`. Si no coinciden (con tolerancia), el `date` fue manipulado y la duración real de la jornada es la del reloj monotónico. |
| `in_boot_count` / `out_boot_count` | Si está disponible (solo el que corresponda a `type`) | Contador de reinicios del dispositivo (Android). En iOS se envía `-1`, que indica que Apple no expone este contador. El backend debe usar `os_name` para interpretar esta limitación. Si el valor local es `null`, se omite el campo. Si cambia entre la Entrada y la Salida, el teléfono se reinició y la comparación de `elapsed_ms` **ya no es válida** (el monotónico se reseteó) — no marcar como fraude, solo como "no verificable". |
| `in_auto_time` / `out_auto_time` | Siempre (solo el que corresponda a `type`) (`"true"`/`"false"`) | `true` = la fecha/hora automática del sistema operativo está **activa** (caso normal). `false` = el usuario la desactivó y el reloj está puesto a mano — es la señal de sospecha más directa sobre el `date`. Reemplaza al antiguo `auto_time_off` (lógica invertida). **En iOS se envía `true` por compatibilidad**, porque Apple no expone este ajuste mediante una API pública: no confirma que la hora automática esté activa. Usar `os_name` para interpretar esta limitación. |

#### Ubicación

| Campo | Presencia | Significado |
|---|---|---|
| `location` | Si hay fix de GPS | Coordenadas del teléfono al registrar, formato `"lat,lon"` (ej. `"6.2442,-75.5812"`). |
| `project_id` | Si el proyecto vino del backend | El `id`/`pk` que el backend entregó en `project_list`. Permite asociar el registro al proyecto. |
| `project_location` | Si el proyecto tiene coordenadas | Coordenadas del **sitio del proyecto** `"lat,lon"`, tal como las conoce la app. Útil para recalcular la distancia persona↔sitio en el servidor. |

#### Consentimiento biométrico

La app maneja reconocimiento facial, por lo que cada persona enrolada acepta un consentimiento de uso de datos biométricos (fotos/embeddings faciales). Estos campos solo viajan **si la persona tiene consentimiento aceptado**:

| Campo | Presencia | Significado |
|---|---|---|
| `biometric_authorization` | Solo con consentimiento | `"true"` — la persona autorizó el tratamiento de sus datos biométricos. |
| `biometric_consent_at` | Solo con consentimiento | Timestamp de cuándo aceptó el consentimiento. |
| `biometric_consent_version` | Solo con consentimiento | Versión del texto de consentimiento que aceptó (para trazabilidad legal si el texto cambia). Puede llegar vacío. |

Recomendación: persistir los tres tal cual — son la evidencia legal (Habeas Data / Ley 1581) de que el registro con foto fue autorizado.

#### Foto

| Campo | Presencia | Significado |
|---|---|---|
| `file` | Siempre en un registro real | JPEG en el **mismo multipart**. Filename: `<cedula>-<fecha>T<HH-mm-ss>-<in\|out>.jpg`. El sufijo `in`/`out` evita que la foto de salida pise la de entrada si la clave S3 sale de este nombre. Tras un 2xx la app borra la foto local. |

### Respuestas esperadas

| Código | Efecto en la app |
|---|---|
| Cualquier 2xx | El registro se marca como enviado (`enviado=1`) y no se reintenta. El body puede ser vacío. Solo después de confirmar SQLite se elimina la foto local. |
| 4xx / 5xx | El registro queda pendiente y **se reintentará** en la próxima sincronización con el mismo contenido. |

⚠️ **Emparejar in/out:** cada POST es un evento independiente (`type=in` o `type=out`), no un reemplazo del día. Si ya existe un par cerrado para esa cédula y llega otro `in`, debe abrirse un **nuevo** registro (o dejarse el anterior intacto). El `out` siguiente se liga al `in` **abierto más reciente** de esa cédula, no al primer `in` del día ni a un `out` que ya estaba lleno. Un 200 que no actualiza la fila explica un check-in huérfano con foto de salida “recibida”.

⚠️ **Idempotencia:** ante timeouts el POST puede repetirse. Deduplicar por (`id` de cédula + `date` exacto + `type`), no solo por (`id` + día + `type`): si se ignora un segundo `out` del mismo día, la app lo da por enviado y el supervisor ve un check-in sin salida.

---

## Resumen de configuración

| Parámetro | Valor |
|---|---|
| Timeout GET proyectos | 10 s |
| Timeout POST registro (con foto) | 60 s |
| Tamaño de lote de publicación | 100 registros por sincronización |
| Auth proyectos | Header `Authorization: token <...>` |
| Auth registros | Header `Authorization: Token <...>` |
