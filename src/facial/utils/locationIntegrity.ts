export interface LocationIntegrityInput {
  mocked?: boolean | null;
}

export const MOCK_LOCATION_MESSAGE =
  'Se detectó una ubicación simulada. Desactiva Fake GPS o la simulación de ubicación e inténtalo de nuevo.';

export function assertTrustedLocation(input: LocationIntegrityInput): void {
  if (input.mocked === true) {
    throw new Error(MOCK_LOCATION_MESSAGE);
  }
}
