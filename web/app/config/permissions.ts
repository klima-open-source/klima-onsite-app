import { UserRole } from '~/types/user'

/**
 * What can be done, as `resource:action` — the convention OAuth scopes, GitHub
 * tokens and most RBAC systems use, and for the same reason: it names a
 * capability instead of a place in the UI. A permission like `invoices:delete`
 * still means the same thing after the page that used it is renamed, moved or
 * removed.
 *
 * Add one when something in the app needs it, not before. Every entry here has
 * a caller; a permission nobody asks for protects nothing.
 * (`visitors:report` and `visitors:read` are the one entry added ahead of its caller:
 * the database half of visitors already exists and the roles that may use it must
 * be fixed with it; their endpoints arrive in TOyM.V2 (`visitors:report`) and TOyM.V5
 * (`visitors:read`).)
 *
 * - `projects:read` — open the app and list the projects one is assigned to.
 * - `projects:manage` — bring the project list in line with Solarverso.
 * - `reports:create` — write site reports, from the field screens, and see what
 *   became of the blockers one's own reports opened («Lo que pediste»).
 * - `board:read` — see which projects reported today and how the week is going.
 * - `ranking:read` — see the weekly table (who sent the week's reports, and the
 *   full days in a row) and one's own streak under today's reports. Everyone
 *   holds it: a table only motivates if the people in it can see it.
 * - `notices:send` — send notices to the residents in the field and see who read them.
 * - `notices:read` — receive notices and confirm them with «Entendido».
 * - `usage:write` — record how one uses the app. Everyone holds it: the app is
 *   improved from what people actually do in it, never from what they say.
 * - `usage:read` — see how the residents use the app, on «Uso».
 * - `assignments:manage` — decide who works on which project, each project's
 *   region and which regions a regional leader follows, on «Asignaciones».
 * - `terms:accept` — read the terms and conditions and decide on them. Every role
 *   of the app holds it; who *must* decide is `TERMS_REQUIRED_ROLES`.
 * - `visits:create` — open, locate, report and close an O&M visit, and read the
 *   farms to choose from: the O&M technician.
 * - `visits:read` — read the O&M visits and their reports: the office.
 * - `visits:audit` — the integrity views. The database asks for the audit flag
 *   as well (`is_auditor()`), so this alone opens nothing.
 * - `visitors:report` — report visitors at a farm one is at: create the report, add its files and
 *   text, mark the departure, have it reviewed and published. The database decides WHERE
 *   (`can_report_visitors_at`): a resident only on his own site. Their endpoints arrive with the
 *   server half (TOyM.V2).
 * - `visitors:read` — read the visitors' reports, with names and plates, and search by plate: the
 *   office. Nobody else reads them (a regional leader sees the farm's thread, which has none of
 *   that); the database checks it too (RLS).
 * - `presence:write` — record that one's own phone entered or left a company farm, and read the
 *   farms the phone watches for that. Every role holds it, as `usage:write`: whoever enters a farm
 *   leaves the record. The database stores it only for a moment the person had accepted the terms,
 *   and never a position. Nobody reads anyone's entries through the app.
 * - `people:register` — register a worker (name, cédula, company, role, project) and hand her a one-time key. The
 *   database decides WHICH: a resident only a storekeeper of her own project, the office the three field roles.
 * - `people:reset` — give a person back her way in (a new one-time key; the PIN and the bound phone stop at once).
 *   The same reach as retiring.
 * - `people:retire` — end a person's role. The database allows a resident only her own storekeepers.
 * - `people:reinstate` — give a retired person her role back: the office.
 * - `people:move` — move a person to another project: the office.
 * - `people:link` — join a person to the email account she already has, so her history follows her: the office.
 * - `people:erase` — erase a person's record (her name, cédula, PIN and key; what she wrote stays): the office.
 * - `people:settings` — open and close the way in with cédula and PIN for everyone: the office.
 * - `photos:read` — read the photo points of one's obra and their reference photo: every role that sees an obra.
 * - `photos:capture` — be asked for the photo of the day and send a frame of a point: the three reporting roles
 *   (resident, SST, storekeeper). The database decides WHICH obra: the one they are assigned to.
 * - `photos:create` — create a photo point of an obra, and change its reference photo: the obra's resident and the
 *   office's admin. The database checks it again.
 * - `photos:manage` — rename or retire a photo point: the admin.
 * - `photos:watch` — the fotograma: the frames of every point of the obras one follows, in order: the office and
 *   the resident of the obra.
 * - `inventory:record` — dictate stock movements by voice, and confirm, edit or discard one's own proposals
 *   («Inventario hablado», rama `inventario-hablado`): the storekeeper and the obra's resident. The database decides
 *   WHICH obra (the one they are assigned to) and that only one's own proposals move.
 * - `inventory:read` — read the obra's movements and its balance: the storekeeper, the resident, the SST and an
 *   admin. The database decides which rows.
 * - `inventory:sync` — see which confirmed movements reached the external inventory platform and which wait for it,
 *   on «Inventario»: the admin.
 */
export type Permission =
  | 'projects:read'
  | 'projects:manage'
  | 'reports:create'
  | 'board:read'
  | 'ranking:read'
  | 'notices:send'
  | 'notices:read'
  | 'usage:write'
  | 'usage:read'
  | 'assignments:manage'
  | 'terms:accept'
  | 'visits:create'
  | 'visits:read'
  | 'visits:audit'
  | 'visitors:report'
  | 'visitors:read'
  | 'presence:write'
  | 'people:register'
  | 'people:reset'
  | 'people:retire'
  | 'people:reinstate'
  | 'people:move'
  | 'people:link'
  | 'people:erase'
  | 'people:settings'
  | 'photos:read'
  | 'photos:capture'
  | 'photos:create'
  | 'photos:manage'
  | 'photos:watch'
  | 'inventory:record'
  | 'inventory:read'
  | 'inventory:sync'

export const ROLE_LABELS: Record<UserRole, string> = {
  [UserRole.ADMIN]: 'Ingeniero de proyectos',
  [UserRole.COORDINATOR]: 'Coordinador',
  [UserRole.QUALITY]: 'Ingeniero de calidad',
  [UserRole.REGIONAL_LEADER]: 'Líder regional',
  [UserRole.RESIDENT]: 'Residente',
  [UserRole.OM_TECHNICIAN]: 'Técnico de O&M',
  [UserRole.SAFETY_OFFICER]: 'SST',
  [UserRole.STOREKEEPER]: 'Almacenista',
}

/**
 * What reporting by voice on the one project an admin gave you needs, and nothing of the office: the SST
 * and the storekeeper hold exactly this, each with a report of their own (a resident holds it as well,
 * and reports visitors too).
 */
const SITE_REPORTER_PERMISSIONS = [
  'projects:read',
  'reports:create',
  'ranking:read',
  'notices:read',
  'usage:write',
  'terms:accept',
  'presence:write',
  'photos:read',
  'photos:capture',
] as const satisfies readonly Permission[]

/**
 * Whoever follows every project from the office without writing reports. Two
 * roles, one grant list: quality reads exactly what a coordinator reads.
 */
const OFFICE_READER_PERMISSIONS = [
  'projects:read',
  'board:read',
  'ranking:read',
  'notices:send',
  'notices:read',
  'usage:write',
  'usage:read',
  'terms:accept',
  'visits:read',
  'visits:audit',
  'visitors:read',
  'presence:write',
  'photos:read',
  'photos:watch',
] as const satisfies readonly Permission[]

/**
 * What each role may do. This is the whole authorization model, and the one
 * thing both halves of the app share: a permission means the same for a page
 * and for an endpoint, so defining it twice would be two definitions to keep
 * in sync.
 *
 * Read it as a grant list, and grant explicitly: a role holds exactly what is
 * written here. Deny by default then falls out of the data instead of being a
 * check someone can forget — a role the backend invents tomorrow arrives with
 * an empty grant list and can do nothing until you decide otherwise.
 *
 * These grants decide which screens and endpoints open. Which *rows* a person
 * reaches is a second, independent check, made by the database: a resident only
 * ever gets the projects they are assigned to (see the RLS policies in
 * `supabase/migrations/`).
 */
export const ROLE_PERMISSIONS = {
  [UserRole.ADMIN]: [
    'projects:read',
    'projects:manage',
    'reports:create',
    'board:read',
    'ranking:read',
    'notices:send',
    'notices:read',
    'usage:write',
    'usage:read',
    'assignments:manage',
    'terms:accept',
    'visits:read',
    'visits:audit',
    'visitors:report',
    'visitors:read',
    'presence:write',
    'people:register',
    'people:reset',
    'people:retire',
    'people:reinstate',
    'people:move',
    'people:link',
    'people:erase',
    'people:settings',
    'photos:read',
    'photos:create',
    'photos:manage',
    'photos:watch',
    'inventory:read',
    'inventory:sync',
  ],
  [UserRole.COORDINATOR]: OFFICE_READER_PERMISSIONS,
  [UserRole.QUALITY]: OFFICE_READER_PERMISSIONS,
  // Reads the board of her regions (which rows is the database's call) and
  // reports on her own project when an admin gave her one.
  [UserRole.REGIONAL_LEADER]: [
    'projects:read',
    'reports:create',
    'board:read',
    'ranking:read',
    'notices:send',
    'notices:read',
    'usage:write',
    'terms:accept',
    'visitors:report',
    'presence:write',
  ],
  [UserRole.RESIDENT]: [
    'projects:read',
    'reports:create',
    'ranking:read',
    'notices:read',
    'usage:write',
    'terms:accept',
    'visitors:report',
    'presence:write',
    'people:register',
    'people:reset',
    'people:retire',
    'photos:read',
    'photos:capture',
    'photos:create',
    'photos:watch',
    'inventory:record',
    'inventory:read',
  ],
  // Never sees a project, a report or the board: only the visits it makes, the visitors it
  // reports at a farm, its own farm entries, and the terms those rest on.
  [UserRole.OM_TECHNICIAN]: [
    'terms:accept',
    'visits:create',
    'visitors:report',
    'usage:write',
    'presence:write',
  ],
  // Report on their project and read its terrain (the database's call, by assignment), as a resident
  // does. Visitors and the material log arrive with their own tasks, and their permissions with them.
  [UserRole.SAFETY_OFFICER]: [...SITE_REPORTER_PERMISSIONS, 'inventory:read'],
  // The storekeeper also speaks the stock movements of her obra.
  [UserRole.STOREKEEPER]: [...SITE_REPORTER_PERMISSIONS, 'inventory:record', 'inventory:read'],
} as const satisfies Record<UserRole, readonly Permission[]>

/**
 * Reachable without a session. Matched by prefix, so '/login' also covers
 * '/login/callback'. Everything else requires one — that part stays central,
 * because a route that forgets to authenticate must not be a route that opens.
 *
 * `/api/auth` and `/auth/google` are here for the same reason `/login` is: they
 * are how a visitor *gets* a session, so requiring one would close the door
 * from the inside.
 *
 * `/cron` is the scheduled jobs: no user is behind them, so no session can be.
 * Each one checks the scheduler's secret itself (`server/routes/cron/`).
 */
export const AUTH_PUBLIC_ROUTE_PREFIXES = [
  '/login',
  '/logout',
  '/authorize',
  '/auth/google',
  '/api/auth',
  '/cron',
] as const

/**
 * Under a public prefix and still not open: the doors a device account uses with its own session — to enter (`activate`,
 * `cedula-login`: the database counts every failure against that device, so the session is resolved for them) and to change
 * a PIN. An exception to `AUTH_PUBLIC_ROUTE_PREFIXES` by route, whole segments only: the way to GET a device account
 * (`/api/auth/native/device`) and `login`, `refresh` and `logout` stay open.
 */
export const AUTH_SESSION_ROUTES = [
  '/api/auth/native/pin',
  '/api/auth/native/activate',
  '/api/auth/native/cedula-login',
  '/api/auth/native/delete-request',
] as const

/**
 * Which permission each **page** needs. Pages are a tree the user navigates, so
 * they are declared as a tree and enforced once, in the global route middleware,
 * before any page renders: every page needs an entry and one that is missing is
 * denied, so a new page fails loudly on the first click instead of shipping open.
 *
 * This is the page axis and only the page axis. Endpoints under `/api/` are
 * deliberately absent — not because a table could not hold them (the value
 * could be keyed by method), but because page access and API access are things
 * you want to move independently: showing someone a screen and letting them
 * call the endpoint behind it are separate decisions. Endpoints ask for their
 * own permission, per method, in the handler.
 */
export const AUTH_ROUTE_PERMISSIONS = {
  '/': 'projects:read',
  '/tablero': 'board:read',
  '/ranking': 'ranking:read',
  '/cronograma': 'board:read',
  '/avisos': 'notices:send',
  // The office's notices, on the field screen's menu.
  '/oficina': 'notices:read',
  '/uso': 'usage:read',
  '/asignaciones': 'assignments:manage',
  // Whoever registers people: register a person, see the people of the project and (the office) the settings.
  // Its sections hide by their own permission (retire, settings, import); the endpoints ask again.
  '/personas': 'people:register',
  // The fotograma: the photo of the day of each point of an obra, in order.
  '/fotograma': 'photos:watch',
  // The movements of the spoken inventory and what has not reached the platform yet.
  '/inventario': 'inventory:sync',
} as const satisfies Record<string, Permission>
