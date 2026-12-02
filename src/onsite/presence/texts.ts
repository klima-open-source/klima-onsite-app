/**
 * «Antes de empezar», copied exact from the approved design
 * (`docs/klima-onsite/ui/rediseno-pantallas.html`, «1 · Entrar»). The owner's
 * rule for every text a person may read about the farm-entry record: say what
 * is recorded and why in general terms; never the night, alerts, thefts,
 * monitoring or tracking, nor what makes anything be looked at
 * (`presence-texts.test.ts` checks it).
 */
export const PRESENCE_INTRO_TEXTS = {
  title: 'Antes de empezar',
  cards: [
    {
      title: 'La app sabe cuándo llegas a una minigranja',
      body: 'Así te recuerda marcar y tus horas quedan bien contadas.',
    },
    {
      title: 'Queda tu registro de ingreso',
      body: 'Qué granja y a qué hora. Lo ves en Mi registro.',
    },
    {
      title: 'No te sigue',
      body: 'Fuera de las minigranjas no se registra dónde estás.',
    },
  ],
  continue: 'ENTENDIDO, CONTINUAR',
  notNow: 'Ahora no',
} as const;
