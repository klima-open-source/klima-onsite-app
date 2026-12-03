/**
 * Who the attendance module has as its current profile, as far as linking an
 * account needs it. The cédula is read once, by the shell's door
 * (`src/shell/attendance-identity.ts`), and handed to the one caller that
 * sends it: it is never kept in state, written to a store or logged.
 */
export interface LinkIdentity {
  personaId: number;
  name: string;
  cedula: string;
  /** The profile has a mark of today: a mark needs the face, so its owner unlocked it today. */
  markedToday: boolean;
}

/** The door that reads it: injected, so the account screens never import the attendance module. */
export type ReadLinkIdentity = (today: string) => Promise<LinkIdentity | null>;
