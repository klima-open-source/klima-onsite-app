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
- **Acceso por cédula** (`AccessSwitchPanel`, `useAccessSwitch`, solo oficina): interruptor general con aviso de requisitos.

## Rol -> acción

| Acción                                                                                                             | Oficina (admin)             | Residente                    | Resto |
| ------------------------------------------------------------------------------------------------------------------ | --------------------------- | ---------------------------- | ----- |
| Entrar a `/personas` (`people:register`)                                                                           | sí                          | sí                           | 403   |
| Registrar                                                                                                          | cualquier obra, tres cargos | solo almacenistas de su obra | no    |
| Restablecer acceso (`people:reset`)                                                                                | sí                          | solo almacenistas de su obra | no    |
| Retirar (`people:retire`)                                                                                          | sí                          | solo almacenistas de su obra | no    |
| Reintegrar (`people:reinstate`), Mover de obra (`people:move`)                                                     | sí                          | no                           | no    |
| Interruptor (`people:settings`)                                                                                    | sí                          | no                           | no    |
| Esconder pestañas y botones es presentación: la página la decide `AUTH_ROUTE_PERMISSIONS['/personas']` y cada ruta |
| vuelve a pedir su permiso. Lo que ve cada rol lo decide la base.                                                   |

## Dónde se maneja la clave

Solo en estado local, mientras el diálogo (`ActivationKeyDialog`) está abierto: `useRegisterPerson.key` y
`usePeopleOfProject.key`. `dismiss()` / `dismissKey()` la borran por cualquier vía de cierre. No pasa por
`useState`, el payload de SSR, la URL, almacenamiento ni `logger`. Los servicios la devuelven una vez (`register`,
`resetAccess`) y nada más la lee.

## Contrato asumido (confirmar contra el servidor)

Escrito antes de que existiera el informe del servidor; si algo difiere, el único lugar es `services/people.ts` y
`types.ts`:

- `GET /api/people?page=` -> `Page<RegisteredPerson>` (con `lastEvent` y las banderas `can*`).
- `POST /api/people` `{ projectId, cedula, name, company, role }` -> `{ person, activationKey }`.
- `POST /api/people/:id/reset-access` -> `{ activationKey }`; `retire`, `reinstate` -> 204; `move` `{ projectId }` -> 204.
- `GET|PUT /api/people/access-switch` -> `{ enabled }` / `{ enabled }`.
- Valores de `AccessStatus` y `AccessEventKind` (en `types.ts`) tal como los pensamos; un valor que el servidor invente no tiene texto.
- En esta rama las rutas viejas de reclamos, códigos y ajustes siguen en `server/` (las quita la rama del servidor), y con
  ellas los tipos viejos de `types.ts` (`PendingClaim`, `ClaimSettings`…) y los permisos `people:approve`, `people:code`:
  al unir, borrarlos.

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
