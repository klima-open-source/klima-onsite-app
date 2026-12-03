import tailwindcss from '@tailwindcss/vite'

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },

  modules: [
    '@nuxt/eslint',
    'shadcn-nuxt',
    '@vueuse/nuxt',
    '@pinia/nuxt',
    '@nuxtjs/color-mode',
    '@vite-pwa/nuxt',
  ],

  css: ['~/assets/css/tailwind.css'],

  // Nuxt prefixes a component's name with its folder path by default
  // (components/layout/AppSidebar.vue -> <LayoutAppSidebar>). The pyramid is
  // already legible from the folder, so the prefix is turned off and components
  // are used under their own name. `ui/` is handled by shadcn-nuxt.
  //
  // Feature components (`app/features/<slice>/components/`) are deliberately not
  // auto-imported: they belong to one slice, and importing them by path is what
  // keeps that visible at the call site.
  // Gandalf va primero: si un día un `G*` de kit y uno de base comparten nombre,
  // gana el más compuesto, que es el que quieres usar.
  components: [
    { path: '~/components/gandalf/kit', pathPrefix: false },
    { path: '~/components/gandalf/base', pathPrefix: false },
    { path: '~/components/blocks', pathPrefix: false },
    { path: '~/components/layout', pathPrefix: false },
  ],

  // Class-free dark mode toggling: the class goes on <html> with no suffix, so
  // Tailwind's `dark:` variant works and there is no flash before hydration.
  colorMode: {
    classSuffix: '',
    // Light unless the person picks dark: a dark screen is harder to read in
    // full sun, and that is where this app is used.
    preference: 'light',
    fallback: 'light',
  },

  app: {
    head: { htmlAttrs: { lang: 'es' } },
  },

  /**
   * The environment-driven half of the configuration. The other half — branding,
   * the login path — is in `app/config/app.ts`, because it changes once per
   * project rather than once per deploy.
   *
   * Every key here is overridable by an env var: `NUXT_PUBLIC_API_BASE_URL`,
   * `NUXT_AUTH_COOKIE_SECURE`, and so on. See `.env.example`.
   */
  runtimeConfig: {
    // Server-only, all of it. The browser never talks to Supabase or Discord:
    // every call goes through `server/api/*`, with the user's own session, so
    // the database's row-level security decides what each person reaches.
    supabaseUrl: '',
    // The project's publishable (anon) key. Never the service-role key: that one
    // bypasses row-level security and this app has no use for it.
    supabaseKey: '',
    // The native app's pilot. `nativeReportEnabled` is the global switch; each
    // person also needs `app_metadata.native_report` (set by an admin).
    // `nativeMinVersion` (`x.y.z`, empty for none) is the oldest build that is
    // not asked to update — below it the app still sends what it has.
    nativeReportEnabled: true,
    nativeMinVersion: '',
    // The way in with cédula and PIN has ONE kill switch, and it is in the database (`access_settings`, closed until the
    // office opens it): GoTrue and PostgREST answer to the public key directly, so no flag here could be enforced.
    // The routes ask for the answer to a CAPTCHA only when this is a literal `true`. It is `false`: no account is made
    // without a valid one-time key or PIN, so a CAPTCHA no longer protects the routes. The answer is passed through to
    // Supabase when the phone has one.
    deviceCaptchaRequired: false,
    // Secret that makes the digest of a cédula (`HMAC-SHA256`) unguessable from the cédula alone: at least 32
    // characters, kept in the secrets manager. Lost, every person claims again; changed, the digests no longer match.
    cedulaPepper: '',
    // The company bot's Discord token. Whoever holds it can act as the bot.
    discordBotToken: '',
    // Discord's API. Only overridden to point at a stand-in during local tests.
    discordApiUrl: 'https://discord.com/api/v10',
    // The auditors' private channel (`#oym-seguridad`, at most three people): O&M alerts, the day's summary
    // and the record's daily head. Never a farm's thread. Empty: alerts are stored and nothing is posted.
    discordSecurityChannelId: '',
    // Solarverso (Sun Factory): read-only, with one account. Empty credentials
    // turn the integration off; the app works without it.
    solarversoApiUrl: 'https://sunfactory.sole.tech/api',
    solarversoAuthUrl: 'https://auth.sole.tech/api/token/',
    solarversoUsername: '',
    solarversoPassword: '',
    // Voice notes to text (Groq Whisper). Empty key: notes go out as audio only.
    groqApiKey: '',
    transcriptionModel: 'whisper-large-v3-turbo',
    // Claude, through Vercel's AI Gateway: the review of each voice report. On
    // Vercel it authenticates with the project's OIDC token; the key is only
    // for running elsewhere.
    aiGatewayUrl: 'https://ai-gateway.vercel.sh',
    aiGatewayApiKey: '',
    // Alternative to the gateway: the company's own Anthropic key, used directly.
    anthropicApiKey: '',
    // The model that reads each voice report, named for each way in: Sonnet,
    // to keep a review under 10 s. Measured with synthetic Spanish voices
    // through the real APIs (2026-11-29): with Opus a review took a median of
    // 4.9 s, p90 10.1 s, and 10–12 s for long notes; Sonnet read the 2.5-minute
    // closing in 4.6 s, with the same quality on the sample. Still to be
    // confirmed by the pilot.
    reviewModel: 'claude-sonnet-5-5',
    reviewGatewayModel: 'anthropic/claude-sonnet-5.5',
    // La plataforma de inventarios de la empresa (docs/inventario-conector.md): NO conectada todavía. Edgar y Camilo
    // descomentan estas dos claves al conectarla (`server/utils/inventory-connector.ts`, buscar TODO(edgar-camilo)).
    // Vacías, el inventario hablado funciona completo y los movimientos quedan `no_configurado`. Privadas: nunca en `public`.
    // inventoryPlatformUrl: '',
    // inventoryPlatformApiKey: '',
    // Phone reminders (docs/adr/0002-recordatorios-robot.md). Any of these
    // empty and no reminder goes out; the app works the same.
    // The scheduled job's secret. Vercel sends it as `Authorization: Bearer …`
    // only when the project has an env var named exactly CRON_SECRET, so the
    // same value goes in both CRON_SECRET and NUXT_CRON_SECRET.
    cronSecret: '',
    // Signs every notification. Its public half is `public.vapidPublicKey`.
    vapidPrivateKey: '',
    // How push services reach whoever sends the notifications: the app's address.
    vapidSubject: 'https://klima-onsite.vercel.app',
    // The robot account the job signs in as — never the service role.
    reminderBotEmail: '',
    reminderBotPassword: '',
    authCookieDomain: '',
    authCookieSecure: true,
    authCookieSameSite: 'lax',
    // A month: a resident signs in once, with signal, and the phone has to keep
    // working through weeks on site.
    authCookieMaxAge: 60 * 60 * 24 * 30,

    public: {
      apiBaseUrl: '',
      authEnabled: true,
      authPasswordEnabled: true,
      authGoogleEnabled: false,
      googleClientId: '',
      // The browser subscribes with it; public by design.
      vapidPublicKey: '',
      // Which build a usage event came from: the short commit Vercel built, or
      // 'dev'. Evaluated when the app is built, on purpose: it names the build
      // the phone is running, not the server answering it.
      appVersion: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || 'dev',
    },
  },

  vite: {
    plugins: [tailwindcss()],
  },

  /**
   * On Vercel the whole server is one function, and this is how long a request
   * may run before Vercel cuts it off. 300 s is both the default and the most
   * the Hobby plan allows with Fluid compute (Pro goes to 800 s): written here
   * so it does not hang on a dashboard setting. The longest request is a
   * publish — reviews, transcriptions and the post — about
   * 20 s on a normal day. Each call in it has a much shorter limit of its own
   * (Supabase 20 s, Discord 30 s, Groq 60 s and a review 30 s), so a service
   * that hangs ends the publish as "try again later" instead of Vercel cutting
   * it off between a post and its record.
   */
  nitro: {
    vercel: { functions: { maxDuration: 300 } },
  },

  /**
   * What makes the app open, and send reports, with no signal. The service
   * worker is ours (`service-worker/sw.ts`): besides storing the build and the
   * last copy of the field page (`/`), it empties the outbox in the background
   * when signal returns, even with the app closed (Chrome on Android).
   *
   * It is registered by `plugins/app-update.client.ts`, not by this module's
   * plugin (`registerPlugin: false`): that one reloads the page the moment a
   * new version takes over, recording or not. Ours lets a new version wait
   * until reloading loses nothing.
   */
  pwa: {
    strategies: 'buildSW',
    registerType: 'prompt',
    manifest: {
      // The install card says «Busca el ícono de Klima Onsite»: the icon must be named that.
      name: 'Klima Onsite',
      short_name: 'Klima Onsite',
      description: 'Reportes diarios de obra, con o sin señal.',
      lang: 'es',
      id: '/',
      start_url: '/',
      display: 'standalone',
      background_color: '#0f172a',
      theme_color: '#0f172a',
      icons: [
        { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
        { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    },
    buildSW: {
      swSrc: './service-worker/sw.ts',
      globPatterns: ['**/*.{js,css,svg,png,ico,woff2}'],
    },
    client: { installPrompt: false, registerPlugin: false },
  },

  shadcn: {
    prefix: '',
    componentDir: '@/components/ui',
  },
})
