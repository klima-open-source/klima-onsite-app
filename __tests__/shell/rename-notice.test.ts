/**
 * @jest-environment node
 */
import {
  RENAME_NOTICE_SEEN_KEY,
  RenameNoticeStep,
  renameNoticeStep,
} from '../../src/shell/rename-notice';
import { RENAME_TEXTS } from '../../src/shell/texts';

describe('the notice of the new name', () => {
  it('shown to a phone that already had face profiles, until it is seen', () => {
    expect(renameNoticeStep({ faceProfiles: 2, seen: false })).toBe(
      RenameNoticeStep.SHOW,
    );
    expect(renameNoticeStep({ faceProfiles: 2, seen: true })).toBe(
      RenameNoticeStep.DONE,
    );
  });

  it('never to a phone without profiles: that is settled at once, so a face enrolled later does not bring it', () => {
    expect(renameNoticeStep({ faceProfiles: 0, seen: false })).toBe(
      RenameNoticeStep.SETTLE,
    );
    expect(renameNoticeStep({ faceProfiles: 1, seen: true })).toBe(
      RenameNoticeStep.DONE,
    );
  });

  it('nothing while the attendance read or the mark is unknown', () => {
    expect(renameNoticeStep({ faceProfiles: null, seen: false })).toBe(
      RenameNoticeStep.WAIT,
    );
    expect(renameNoticeStep({ faceProfiles: 2, seen: null })).toBe(
      RenameNoticeStep.WAIT,
    );
    expect(renameNoticeStep({ faceProfiles: 0, seen: null })).toBe(
      RenameNoticeStep.WAIT,
    );
    expect(renameNoticeStep({ faceProfiles: null, seen: true })).toBe(
      RenameNoticeStep.DONE,
    );
  });

  it('keeps its mark with the app’s own keys, and says what the documents say', () => {
    expect(RENAME_NOTICE_SEEN_KEY).toBe('klima-onsite:rename-notice-seen');
    expect(RENAME_TEXTS).toEqual({
      title: 'Solé Face ID ahora se llama Klima Onsite',
      body: 'Marcas igual que siempre: con tu cara.',
      data: 'Tus datos siguen en este teléfono.',
      ok: 'ENTENDIDO',
    });
  });
});
