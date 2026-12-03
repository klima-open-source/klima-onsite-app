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
import { PhotoFlowMode } from './photo-day';
import { createPhotoDayApi } from './photo-gateway';
import { PointCameraScreen } from './PointCameraScreen';
import { PHOTO_TEXTS } from './texts';
import { usePhotoDay, usePhotoDayRefresh } from './use-photo-day';

const LOG_SCOPE = 'photo-day';
const FILE_SCHEME = 'file://';
const PHOTO_EXTENSION = 'jpg';

const uriOfShot = (photo: CapturedPhoto) => `${FILE_SCHEME}${photo.tmpPath}`;

/** The reference photo of the point as the ghost reads it; null while it comes, or when it could not. */
function useReference(userId: string, pointId: string | null): string | null {
  const { api } = useSession();
  const [uri, setUri] = useState<string | null>(null);
  useEffect(() => {
    if (pointId === null) return undefined;
    let current = true;
    createPhotoDayApi(api)
      .fetchReference(userId, pointId)
      .then(found => {
        if (current) setUri(found);
      })
      .catch(err => logger.error(LOG_SCOPE, err));
    return () => {
      current = false;
    };
  }, [api, userId, pointId]);
  return uri;
}

function CaptureFlow(props: {
  user: User;
  project: HomeProject;
  point: TodayPhotoPoint;
  onDone: () => void;
}): React.JSX.Element {
  const { user, project, point, onDone } = props;
  const refresh = usePhotoDayRefresh();
  const { afterCapture } = useOutbox();
  const reference = useReference(user.id, point.id);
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
        .forOwner(user.id)
        .enqueue({
          id: shot.photo.mediaId,
          ownerId: user.id,
          projectId: project.id,
          pointId: point.id,
          framing,
          capturedAt: shot.at.toISOString(),
          capturedOn: bogotaDay(shot.at),
          relPath,
          mime: shot.photo.mime,
          size,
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
      files.discardTemp(photo.tmpPath).catch(err => logger.error(LOG_SCOPE, err));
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
        onSend={send}
        onRetake={retake}
      />
    );
  }
  return (
    <PointCameraScreen
      ghostUri={reference}
      framing={framing}
      guidance={PHOTO_TEXTS.matchGuide}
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
      await createPhotoDayApi(api).createPoint(user.id, {
        id: pointId.current,
        projectId: project.id,
        name: name.trim(),
        hint: hint.trim(),
        photo: { uri, mime: photo.mime, size },
      });
      files.discardTemp(photo.tmpPath).catch(err => logger.error(LOG_SCOPE, err));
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
