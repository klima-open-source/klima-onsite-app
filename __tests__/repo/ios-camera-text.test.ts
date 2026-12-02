/**
 * @jest-environment node
 *
 * The camera takes the face for attendance and the photos of the reports: the
 * system's question says both, in the spec's words (spec §8.5), and in the
 * name of the app it is now.
 */
import fs from 'fs';
import path from 'path';

const plist = fs.readFileSync(
  path.resolve(__dirname, '..', '..', 'ios', 'Facial', 'Info.plist'),
  'utf8',
);

it('iOS asks for the camera for attendance and for the photos of the reports', () => {
  const match =
    /<key>NSCameraUsageDescription<\/key>\s*<string>([^<]*)<\/string>/.exec(
      plist,
    );
  expect(match?.[1]).toBe(
    'Klima Onsite usa la cámara para el reconocimiento facial de la asistencia y para las fotos de tus reportes.',
  );
});
