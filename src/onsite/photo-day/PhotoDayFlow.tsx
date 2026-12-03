/**
 * The flows of «Foto del día», wired: taking the photo of a point (the camera with the reference ghosted over it,
 * then the photo beside the reference) and creating a point (name, hint, reference photo).
 *
 * A frame is kept on the phone, in the person's own queue and the outbox's folder, and the outbox sends it when
 * there is signal (`outbox/runner.ts`): this screen never waits for the network and never fails for the lack of
 * it. Creating a point is the one thing that needs signal, and says so. Nothing here blocks a report or the day's
 * attendance: «Cancelar» and the phone's back leave at any moment.
 */
import React, { useEffect, useRef, useState } from 'react';
import { logger } from '~/core/logger';
import { PhotoFraming } from '~/features/fotograma/types';
import type { TodayPhotoPoint } from '~/features/fotograma/types';
import type { User } from '~/types/user';
import { randomUuid } from '../../platform/polyfills';
import { useSession } from '../auth/SessionProvider';
import type { HomeProject } from '../home/my-project';
import { openOnsiteDb } from '../outbox/db';
import { createOnsiteFiles } from '../outbox/files';
import { useOutbox } from '../outbox/useOutbox';
import type { CapturedPhoto } from '../report/photo';
import { bogotaDay } from '../version';
import { CreatePointView } from './CreatePointView';
import { FrameConfirmScreen } from './FrameConfirmScreen';
import { createFramesQueue } from './frames-queue';
import { PhotoFlowMode, ReferenceStep } from './photo-day';
import { createPhotoDayApi } from './photo-gateway';
import { openReferenceCache } from './reference-cache-db';
import { sentAsOf } from '../auth/session-kind';
import { PointCameraScreen } from './PointCameraScreen';
import { PHOTO_TEXTS } from './texts';
import {
  mayCreatePoint,
  usePhotoDay,
  usePhotoDayRefresh,
} from './use-photo-day';

const LOG_SCOPE = 'photo-day';
const FILE_SCHEME = 'file://';
const PHOTO_EXTENSION = 'jpg';

const uriOfShot = (photo: CapturedPhoto) => `${FILE_SCHEME}${photo.tmpPath}`;

/**
 * The reference photo of the point as the ghost reads it, from the phone's disk (`reference-cache.ts`): never the
 * network. `checked` says the disk has been looked at; `uri` is null when the phone does not have it.
 */
function useCachedReference(
  userId: string,
  point: TodayPhotoPoint,
): { checked: boolean; uri: string | null } {
  const { api } = useSession();
  const [found, setFound] = useState<{ checked: boolean; uri: string | null }>({
    checked: false,
    uri: null,
  });
  useEffect(() => {
    let current = true;
    openReferenceCache(api, userId)
      .cachedUri(point)
      .then(uri => {
        if (current) setFound({ checked: true, uri });
      })
      .catch(err => {
        logger.error(LOG_SCOPE, err);
        if (current) setFound({ checked: true, uri: null });
      });
    return () => {
      current = false;
    };
  }, [api, userId, point]);
  return found;
}

function CaptureFlow(props: {
  user: User;
  project: HomeProject;
  point: TodayPhotoPoint;
  onDone: () => void;
}): React.JSX.Element {
  const { user, project, point, onDone } = props;
  // The person's key, as the rest of her data on the phone.
  const owner = sentAsOf(user);
  const refresh = usePhotoDayRefresh();
  const { afterCapture } = useOutbox();
  const cached = useCachedReference(owner, point);
  const reference = cached.uri;
  const [referenceStep, setReferenceStep] = useState(ReferenceStep.OFFERED);
  const [files] = useState(() => createOnsiteFiles());
  const [framing, setFraming] = useState(PhotoFraming.SAME);
  const [shot, setShot] = useState<{ photo: CapturedPhoto; at: Date } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function send(): Promise<void> {
    if (!shot || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const { relPath, size } = await files.saveFrom(
        shot.photo.tmpPath,
        shot.photo.mediaId,
        PHOTO_EXTENSION,
      );
      createFramesQueue(openOnsiteDb())
        .forOwner(owner)
        .enqueue({
          id: shot.photo.mediaId,
          ownerId: owner,
          projectId: project.id,
          pointId: point.id,
          framing,
          capturedAt: shot.at.toISOString(),
          capturedOn: bogotaDay(shot.at),
          relPath,
          mime: shot.photo.mime,
          size,
          useAsReference: referenceStep === ReferenceStep.CHOSEN,
        });
      refresh();
      // Sent now if there is signal, or when it comes back: never waited for.
      afterCapture().catch(err => logger.error(LOG_SCOPE, err));
      onDone();
    } catch (err) {
      logger.error(LOG_SCOPE, err);
      setProblem(PHOTO_TEXTS.notSaved);
      setBusy(false);
    }
  }

  function retake(): void {
    const photo = shot?.photo;
    setShot(null);
    setProblem(null);
    if (photo) {
      files
        .discardTemp(photo.tmpPath)
        .catch(err => logger.error(LOG_SCOPE, err));
    }
  }

  if (shot) {
    return (
      <FrameConfirmScreen
        photoUri={uriOfShot(shot.photo)}
        referenceUri={reference}
        framing={framing}
        busy={busy}
        problem={problem}
        reference={
          // Only the resident (the database lets only her or an admin), and only a photo from the same place.
          mayCreatePoint(user) && framing === PhotoFraming.SAME
            ? {
                step: referenceStep,
                onAsk: () => setReferenceStep(ReferenceStep.ASKING),
                onConfirm: () => setReferenceStep(ReferenceStep.CHOSEN),
                onCancel: () => setReferenceStep(ReferenceStep.OFFERED),
              }
            : undefined
        }
        onSend={send}
        onRetake={retake}
      />
    );
  }
  // The disk is looked at before the camera opens, so the guidance is the right one from the first moment.
  if (!cached.checked) return <></>;
  return (
    <PointCameraScreen
      ghostUri={reference}
      framing={framing}
      // Without the reference on the phone there is no silhouette to match: it says so and asks for the same place.
      guidance={reference ? PHOTO_TEXTS.matchGuide : PHOTO_TEXTS.noReference}
      hint={point.hint}
      onChangeFraming={setFraming}
      onPhoto={photo => setShot({ photo, at: new Date() })}
      onClose={onDone}
    />
  );
}

function CreateFlow(props: {
  user: User;
  project: HomeProject;
  onDone: () => void;
}): React.JSX.Element {
  const { user, project, onDone } = props;
  const owner = sentAsOf(user);
  const { api } = useSession();
  const refresh = usePhotoDayRefresh();
  const [files] = useState(() => createOnsiteFiles());
  // Kept for the retry: the same id is the same point on the server.
  const pointId = useRef(randomUuid());
  const [name, setName] = useState('');
  const [hint, setHint] = useState('');
  const [photo, setPhoto] = useState<CapturedPhoto | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function save(): Promise<void> {
    if (busy) return;
    if (name.trim() === '') return setProblem(PHOTO_TEXTS.needName);
    if (!photo) return setProblem(PHOTO_TEXTS.needReference);
    setBusy(true);
    setProblem(null);
    try {
      const uri = uriOfShot(photo);
      const size = await files.sizeOfUri(uri);
      if (size === null) throw new Error(PHOTO_TEXTS.needReference);
      await createPhotoDayApi(api).createPoint(owner, {
        id: pointId.current,
        projectId: project.id,
        name: name.trim(),
        hint: hint.trim(),
        photo: { uri, mime: photo.mime, size },
      });
      files
        .discardTemp(photo.tmpPath)
        .catch(err => logger.error(LOG_SCOPE, err));
      refresh();
      onDone();
    } catch (err) {
      logger.error(LOG_SCOPE, err);
      const code = (err as { code?: unknown } | null)?.code;
      // The server's own words when it said no (a fourth point, a name taken); the signal's when it did not answer.
      setProblem(
        code === 'NETWORK'
          ? PHOTO_TEXTS.needSignal
          : code === 'BAD_REQUEST' || code === 'CONFLICT'
          ? (err as Error).message
          : PHOTO_TEXTS.pointNotSaved,
      );
      setBusy(false);
    }
  }

  if (cameraOpen) {
    return (
      <PointCameraScreen
        ghostUri={null}
        framing={PhotoFraming.SAME}
        guidance={PHOTO_TEXTS.referenceGuide}
        onPhoto={taken => {
          setPhoto(taken);
          setCameraOpen(false);
          setProblem(null);
        }}
        onClose={() => setCameraOpen(false)}
      />
    );
  }
  return (
    <CreatePointView
      name={name}
      hint={hint}
      photoUri={photo ? uriOfShot(photo) : null}
      busy={busy}
      problem={problem}
      onName={setName}
      onHint={setHint}
      onTakePhoto={() => setCameraOpen(true)}
      onSave={save}
      onBack={onDone}
    />
  );
}

export function PhotoDayFlow(props: {
  mode: PhotoFlowMode;
  user: User;
  project: HomeProject;
  onDone: () => void;
}): React.JSX.Element | null {
  const { card } = usePhotoDay();
  // The point is the one the card was about when the person tapped: it does not change under them.
  const [point] = useState(card.point);
  const { mode, onDone } = props;
  const missing = mode === PhotoFlowMode.CAPTURE && point === null;
  useEffect(() => {
    if (missing) onDone();
  }, [missing, onDone]);
  if (mode === PhotoFlowMode.CREATE) {
    return (
      <CreateFlow user={props.user} project={props.project} onDone={onDone} />
    );
  }
  return point ? (
    <CaptureFlow
      user={props.user}
      project={props.project}
      point={point}
      onDone={onDone}
    />
  ) : null;
}
