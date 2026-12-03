# Personas (`/personas`)

Cédula y PIN: la cédula es el usuario y cada persona tiene un PIN de 4 dígitos. Esta página es de quien entrega
el acceso: registra a la persona, le da su clave de un solo uso, restablece su acceso, la retira o la mueve.

## Qué hace

- **Registrar persona** (`RegisterPersonPanel`, `useRegisterPerson`): cédula (se valida y se muestra normalizada con
  `~/features/auth/cedula`), nombre, empresa, cargo y obra -> confirmación («Vas a registrar a … como almacenista de …»)
  -> `POST /api/people` -> clave de un solo uso en un diálogo.
- **Personas** (`PeopleList`, `usePeopleOfProject`): lista con estado y último evento; aviso visible si hubo un
  teléfono nuevo o un bloqueo en los últimos 7 días (`needsAttention`). Acciones según las banderas que manda el
  servidor (`canReset`, `canRetire`, `canReinstate`, `canMove`).
- **Importar listado** (`ImportPeoplePanel`, `useImportPeople`, `import.ts`, solo oficina): se pegan filas copiadas de la
  hoja de cálculo (separadas por tabulación: nombre, empresa, cédula, cargo y, opcional, código de obra). El cargo se
  traduce a rol (`roleOfJobTitle`: «almacenista»; «sst» o «hseq»; «residente»; lo demás es solo asistencia y no se
  importa, salvo que la oficina elija un rol en esa fila). Una obra desconocida se importa sin obra. Se envía en
  llamadas de 300 filas; el resumen cuenta por resultado y lista las filas que fallaron. Las cédulas solo viven en el
  texto del formulario, que se borra al terminar bien. Nadie recibe clave: se entrega una por una con «Restablecer acceso».
- **Acceso por cédula** (`AccessSwitchPanel`, `useAccessSwitch`, solo oficina): interruptor general con aviso de requisitos.

## Rol -> acción

| Acción                                                                                                             | Oficina (admin)             | Residente                    | Resto |
| ------------------------------------------------------------------------------------------------------------------ | --------------------------- | ---------------------------- | ----- |
| Entrar a `/personas` (`people:register`)                                                                           | sí                          | sí                           | 403   |
| Registrar                                                                                                          | cualquier obra, tres cargos | solo almacenistas de su obra | no    |
| Restablecer acceso (`people:reset`)                                                                                | sí                          | solo almacenistas de su obra | no    |
| Retirar (`people:retire`)                                                                                          | sí                          | solo almacenistas de su obra | no    |
| Reintegrar (`people:reinstate`), Mover de obra (`people:move`), Unir con cuenta de correo (`people:link`)           | sí                          | no                           | no    |
| Interruptor (`people:settings`)                                                                                    | sí                          | no                           | no    |
| Esconder pestañas y botones es presentación: la página la decide `AUTH_ROUTE_PERMISSIONS['/personas']` y cada ruta |
| vuelve a pedir su permiso. Lo que ve cada rol lo decide la base.                                                   |

## Dónde se maneja la clave

Solo en estado local, mientras el diálogo (`ActivationKeyDialog`) está abierto: `useRegisterPerson.key` y
`usePeopleOfProject.key`. `dismiss()` / `dismissKey()` la borran por cualquier vía de cierre. No pasa por
`useState`, el payload de SSR, la URL, almacenamiento ni `logger`. Los servicios la devuelven una vez (`register`,
`resetAccess`) y nada más la lee.

## Contrato con el servidor

Verificado contra los manejadores y `server/utils/people-repository.ts` (el servidor manda; si algo cambia, el único
lugar en la web es `services/people.ts` y `types.ts`):

- `GET /api/people?page=` -> `Page<RegisteredPerson>` (con `lastEvent` y las banderas `can*`; `project` es null para quien
  se importó sin obra).
- `POST /api/people` `{ projectId, cedula, name, company, role }` -> `{ person, activationKey }`; cédula ya registrada: 409.
- `POST /api/people/:id/reset-access` -> `{ activationKey }`; `retire`, `reinstate` -> 204; `move` `{ projectId }` -> 204
  (también da obra a quien se importó sin ella).
- `POST /api/people/:id/link-account` `{ email }` (solo oficina) -> 204; 404 si no hay cuenta con ese correo o la persona no existe, 409 si
  la cuenta ya es de otra persona. Une la cuenta de correo a la persona: su historial se lee por las dos y la cuenta sigue igual.
- `POST /api/people/:id/unlink-account` `{ email, reason? }` (solo oficina) -> 204; 404 si la persona o la cuenta unida no existen, 400 si falta el motivo (la persona ya activó). `link-account` responde además 409 si la cuenta no es unible (sin confirmar, anónima o de otro cargo).
- `POST /api/people/import` `{ rows: [{ cedula, name, company, role, projectId?, email? }] }` (1 a 300, solo oficina) ->
  `{ results: [{ index, outcome, emailOutcome? }] }`, sin ninguna clave (`emailOutcome` solo si la fila traía correo).
- `GET|PUT /api/people/access-switch` -> `{ enabled }` / 204.

## Sin verificar

- No se corrió en un navegador ni contra Supabase. No hay pruebas de montaje de componentes (el repo no tiene
  `@vue/test-utils` ni DOM): la lógica vive en composables probados; las plantillas solo la pintan.
- Portapapeles en iOS, diálogos con Esc / clic afuera mientras hay una llamada, diseño a 360 px, que `TabsContent`
  desmonte el panel al cambiar de pestaña.

## Revisión manual de 10 minutos (teléfono o 360 px; con oficina y con residente)

1. Residente: `/personas` abre, no hay pestaña de acceso; coordinador y SST: 403.
2. Registrar: con la cédula mal escrita no avanza y dice qué falta; con puntos (`1.234.567`) muestra «Se registrará con el número 1234567»; CONTINUAR pide confirmación y cancelar no registra nada; doble toque en confirmar manda una sola vez.
3. La clave sale grande, se puede copiar, el texto dice «en persona», «una sola vez» y «7 días»; cerrar con Esc, clic afuera y «Listo» la borra; volver a abrir no la muestra; mirar en la pestaña de red que la respuesta es `no-store`.
4. Registrar una cédula ya registrada: el error del servidor sale dentro del diálogo, que sigue abierto.
5. Residente: el cargo está fijo en Almacenista y la obra es la suya. Oficina: elige cargo y obra.
6. Personas: estado y último evento visibles; con un teléfono nuevo reciente o un bloqueo, el aviso «Mira esta persona».
7. Restablecer acceso: la confirmación dice «Su PIN actual deja de servir y este teléfono pierde el acceso»; la clave nueva sale una vez. Retirar pide confirmar. Oficina: Reintegrar y Mover de obra (exige elegir obra).
8. Oficina: el interruptor pide confirmación con los requisitos; apagarlo advierte que nadie entra con cédula y PIN.
9. Menú ☰ de campo: «Personas» solo para residente y oficina.
