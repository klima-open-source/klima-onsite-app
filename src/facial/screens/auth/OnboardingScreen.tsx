import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, TextInput, Image,
  Modal, ScrollView, Dimensions, ActivityIndicator, DeviceEventEmitter, Linking,
  KeyboardAvoidingView, Platform, Keyboard, TouchableWithoutFeedback,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Feather from 'react-native-vector-icons/Feather';
const FLASHLIGHT_ON = require('../../assets/flashlight_filled.png');
const FLASHLIGHT_OFF = require('../../assets/flashlight_outline.png');
import { Camera, useCameraDevice } from 'react-native-vision-camera';
import { staticBrightenBias } from '../../utils/exposureControl';
import RNFS from 'react-native-fs';
import ImageResizer from 'react-native-image-resizer';
import jpeg from 'jpeg-js';
import { Buffer } from 'buffer';
import { Colors, Shadows, Spacing, Radii } from '../../constants/theme';
import { mlService } from '../../services/MLService';
import { useFillLightBrightness } from '../../utils/screenBrightness';
import { databaseService } from '../../services/DatabaseService';
import {
  addRegisteredId, setCurrentUser, getActiveProjectId, setActiveProjectId,
} from '../../services/SessionService';
import { averageEmbeddings } from '../../utils/cosineSimilarity';
import type { AuthScreenProps } from '../../navigation/types';
import type { AppScreenProps } from '../../navigation/types';
import PermissionScreen from '../../components/PermissionScreen';
import { useCameraAccess } from '../../hooks/useCameraAccess';

type Props = AuthScreenProps<'Onboarding'> | AppScreenProps<'Onboarding'>;

const { width: SCREEN_W } = Dimensions.get('window');

const POSES = [
  { label: 'Frente',           desc: 'Mira directamente a la cámara' },
  { label: 'Perfil Derecho',   desc: 'Gira levemente a la derecha' },
  { label: 'Perfil Izquierdo', desc: 'Gira levemente a la izquierda' },
  { label: 'Arriba',           desc: 'Levanta un poco el mentón' },
  { label: 'Abajo',            desc: 'Baja un poco el mentón' },
  { label: 'Sonrisa',          desc: 'Una sonrisa natural para validar' },
];
const POSE_ICONS: string[] = ['user', 'arrow-right', 'arrow-left', 'arrow-up', 'arrow-down', 'smile'];

// Register flow phases:
//   instructions → camera (fast capture all 6) → processing (batch embed) → retake? → userdata → done
// Verify flow phases:
//   camera → processing → done
// v2: policy URL updated + consent now also covers GPS location and device
// time-integrity telemetry. Bumped to force existing users to re-accept.
// v5: attendance photos are retained for approximately one year.
const CURRENT_POLICY_VERSION = 'v5';

// 'reconsent' = verify mode, policy changed — show consent again before granting access
type Phase = 'consent' | 'instructions' | 'camera' | 'processing' | 'retake' | 'userdata' | 'error' | 'reconsent';


export default function OnboardingScreen({ route, navigation }: Props) {
  const { mode } = route.params;
  const personaId = mode === 'verify'
    ? (route.params as { mode: 'verify'; personaId: number }).personaId
    : null;
  const isVerify = mode === 'verify';
  // Verificación solo para autorizar la edición de datos: no inicia sesión.
  const isEditGate = mode === 'verify'
    && (route.params as { mode: 'verify'; next?: 'edit' }).next === 'edit';

  const insets = useSafeAreaInsets();
  const {
    status: cameraPermissionStatus,
    hasPermission,
    isRequesting: isRequestingCameraPermission,
    requestAccess: requestCameraAccess,
    openSettings: openCameraSettings,
    mustUseSettings: cameraMustUseSettings,
  } = useCameraAccess();
  const device = useCameraDevice('front');
  const cameraRef = useRef<Camera>(null);
  // One-shot capture has no preview loop to meter against, so apply a static
  // positive EV bias: keeps backlit / darker-skin faces from enrolling/verifying
  // dark. Capped to a sane window so normal frontal scenes aren't blown out.
  const exposureBias = useMemo(
    () => (device ? staticBrightenBias({ min: device.minExposure, max: device.maxExposure }) : 0),
    [device],
  );

  const [phase, setPhase] = useState<Phase>(isVerify ? 'camera' : 'consent');
  // Register: queue of pose indices still to capture (starts as [0..5], becomes retake subset)
  const [poseQueue, setPoseQueue] = useState<number[]>([0, 1, 2, 3, 4, 5]);
  const [queueIndex, setQueueIndex] = useState(0); // current position in poseQueue
  const [capturing, setCapturing] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [flash, setFlash] = useState(false);
  // Manual screen fill-light (distinct from the 150ms capture `flash` shutter): a
  // user-toggled translucent overlay that lights the face from the screen in a dark
  // room / backlight, since the front camera has no hardware flash.
  const [fillLight, setFillLight] = useState(false);
  // Store photo paths keyed by pose index
  const photoPaths = useRef<Record<number, string>>({});
  // Final good embeddings keyed by pose index
  const goodEmbeddings = useRef<Record<number, Float32Array>>({});

  // Processing progress
  const [processMsg, setProcessMsg] = useState('');
  // Failed pose indices after batch processing
  const [failedPoses, setFailedPoses] = useState<number[]>([]);

  // Verify result
  const [errorMsg, setErrorMsg] = useState('');

  // User data fields
  const [nombre, setNombre] = useState('');
  const [cedula, setCedula] = useState('');
  const [rol, setRol] = useState('Operario');
  const [saving, setSaving] = useState(false);

  const consentTimestamp = useRef<string | null>(null);

  const isMounted = useRef(true);
  useEffect(() => {
    return () => { isMounted.current = false; };
  }, []);

  // Max panel brightness only while the fill light is on AND the camera phase is
  // showing, so consent/processing/error phases never sit pinned at max.
  useFillLightBrightness(fillLight && phase === 'camera');

  // Current pose index being captured
  const currentPoseIndex = poseQueue[queueIndex] ?? 0;
  const currentPose = POSES[currentPoseIndex];

  // takeSnapshot needs the video pipeline running. On a cold camera (fresh launch,
  // permission just granted) the first frame may not be ready yet and it throws.
  // Retry a few times with a short delay before giving up.
  async function snapshotWithRetry(opts: { quality: number }, tries = 5) {
    let lastErr: unknown;
    for (let i = 0; i < tries; i++) {
      try {
        return await cameraRef.current!.takeSnapshot(opts);
      } catch (e) {
        lastErr = e;
        await new Promise<void>(r => setTimeout(r, 250));
      }
    }
    throw lastErr;
  }

  // ── Fast capture (register): just snapshot, no processing ─────────────────
  async function capturePhoto() {
    if (!cameraRef.current || capturing) return;
    setCapturing(true);
    setFlash(true);
    setTimeout(() => setFlash(false), 150);
    try {
      const photo = await snapshotWithRetry({ quality: 40 });
      const cleanPath = photo.path.replace(/^file:\/\//, '');
      photoPaths.current[currentPoseIndex] = cleanPath;
      const nextIndex = queueIndex + 1;
      if (nextIndex < poseQueue.length) {
        setQueueIndex(nextIndex);
        setCapturing(false);
      } else {
        // All poses captured — start batch processing
        setCapturing(false);
        startBatchProcessing(poseQueue, { ...photoPaths.current }).catch(e => {
          if (isMounted.current) {
            setErrorMsg('Error procesando fotos. Intenta de nuevo.');
            setPhase('error');
          }
        });
      }
    } catch (e) {
      if (isMounted.current) {
        setCapturing(false);
        setErrorMsg('No se pudo tomar la foto. Intenta de nuevo.');
        setPhase('error');
      }
    }
  }

  // ── Batch process all captured photos ──────────────────────────────────────
  async function startBatchProcessing(poses: number[], paths: Record<number, string>) {
    setPhase('processing');
    const failed: number[] = [];

    for (let i = 0; i < poses.length; i++) {
      const idx = poses[i];
      if (!isMounted.current) return;
      setProcessMsg(`Procesando foto ${i + 1} de ${poses.length}...`);
      let resizedPath: string | null = null;
      try {
        // Native resize bakes in EXIF orientation — jpeg-js ignores the
        // orientation tag, so a rotated iOS snapshot would otherwise feed
        // sideways pixels to the detector. Enrollment is one-shot per pose, so
        // it can afford higher res/quality than the check-in loop — sharper
        // templates raise the similarity ceiling for every future match.
        const resized = await ImageResizer.createResizedImage(
          `file://${paths[idx]}`, 720, 1280, 'JPEG', 92, 0, undefined, false,
          { mode: 'contain', onlyScaleDown: true }
        );
        resizedPath = resized.uri.replace(/^file:\/\//, '');
        const b64 = await RNFS.readFile(resizedPath, 'base64');
        const jpegBytes = Buffer.from(b64, 'base64');
        const { data: rgba, width, height } = jpeg.decode(jpegBytes, { useTArray: true });
        const rgb = new Uint8Array(width * height * 3);
        for (let p = 0; p < width * height; p++) {
          rgb[p * 3]     = rgba[p * 4];
          rgb[p * 3 + 1] = rgba[p * 4 + 1];
          rgb[p * 3 + 2] = rgba[p * 4 + 2];
        }
        const embedding = await mlService.processFaceForEmbedding(rgb, width, height);
        if (embedding) {
          goodEmbeddings.current[idx] = embedding;
        } else {
          failed.push(idx);
        }
      } catch (e) {
        failed.push(idx);
      } finally {
        // Registration photo is never persisted (foto_frente stays empty) — drop it
        // after the embedding is extracted. Failed poses get a fresh snapshot on retake.
        try { await RNFS.unlink(paths[idx]); } catch { /* non-fatal */ }
        if (resizedPath) { try { await RNFS.unlink(resizedPath); } catch { /* non-fatal */ } }
      }
    }

    if (!isMounted.current) return;

    if (failed.length > 0) {
      setFailedPoses(failed);
      // Reset queue for retake
      setPoseQueue(failed);
      setQueueIndex(0);
      setPhase('retake');
    } else {
      // Check for duplicate face before showing user data form
      const allEmbeddings = Object.values(goodEmbeddings.current);
      const candidate = averageEmbeddings(allEmbeddings);
      const dupCheck = mlService.checkDuplicateFace(candidate);
      if (dupCheck.isDuplicate) {
        setErrorMsg(`Ya existe un usuario con características faciales similares: ${dupCheck.persona!.nombre}.`);
        setPhase('error');
      } else {
        setPhase('userdata');
      }
    }
  }

  // ── Verify capture ─────────────────────────────────────────────────────────
  async function captureAndVerify() {
    if (!cameraRef.current || capturing) return;
    setCapturing(true);
    setFlash(true);
    setTimeout(() => setFlash(false), 150);
    let cleanPath: string | null = null;
    let resizedPath: string | null = null;
    try {
      const photo = await snapshotWithRetry({ quality: 85 });
      cleanPath = photo.path.replace(/^file:\/\//, '');
      setCapturing(false);
      setPhase('processing');
      setProcessMsg('Verificando identidad...');
      // Native resize bakes in EXIF orientation (jpeg-js ignores the tag).
      // Login is one-shot, so match enrollment's higher res — the old quality:40
      // snapshot was throwing away detail the verify needed.
      const resized = await ImageResizer.createResizedImage(
        `file://${cleanPath}`, 720, 1280, 'JPEG', 92, 0, undefined, false,
        { mode: 'contain', onlyScaleDown: true }
      );
      resizedPath = resized.uri.replace(/^file:\/\//, '');
      const b64 = await RNFS.readFile(resizedPath, 'base64');
      const jpegBytes = Buffer.from(b64, 'base64');
      const { data: rgba, width, height } = jpeg.decode(jpegBytes, { useTArray: true });
      const rgb = new Uint8Array(width * height * 3);
      for (let i = 0; i < width * height; i++) {
        rgb[i * 3]     = rgba[i * 4];
        rgb[i * 3 + 1] = rgba[i * 4 + 1];
        rgb[i * 3 + 2] = rgba[i * 4 + 2];
      }
      const result = await mlService.verifyPersona(rgb, width, height, personaId!);
      if (!result || !result.matched || result.persona?.id !== personaId) {
        // Similarity score is logged to console in MLService.verifyPersona for
        // field support; keep the user-facing message actionable instead.
        setErrorMsg(result
          ? 'No pudimos verificarte. Intenta mejorar la iluminación, usa la linterna o cambia de posición.'
          : 'No se detectó un rostro claro. Acércate y busca mejor iluminación.');
        setPhase('error');
        return;
      }
      if (isEditGate) {
        (navigation as any).replace('EditarCuenta', { personaId: personaId! });
        return;
      }
      await setCurrentUser(personaId!);
      const projId = await getActiveProjectId();
      if (!projId) {
        const proyectos = databaseService.getAllProyectos();
        if (proyectos.length > 0) await setActiveProjectId(proyectos[0].id);
      }
      // Check if persona needs to re-accept updated policy
      const persona = databaseService.getPersonaById(personaId!);
      if (persona?.consent_version !== CURRENT_POLICY_VERSION) {
        setPhase('reconsent');
        return;
      }
      DeviceEventEmitter.emit('authSuccess');
    } catch {
      setErrorMsg('Error al capturar. Intenta de nuevo.');
      setPhase('error');
      if (isMounted.current) setCapturing(false);
    } finally {
      // Verify snapshot is never reused or stored — delete it once matching is done.
      if (cleanPath) { try { await RNFS.unlink(cleanPath); } catch { /* non-fatal */ } }
      if (resizedPath) { try { await RNFS.unlink(resizedPath); } catch { /* non-fatal */ } }
    }
  }

  // ── Start retake: go back to camera with the failed pose queue ─────────────
  function startRetake() {
    setQueueIndex(0);
    setPhase('camera');
  }

  // ── Save persona after all embeddings collected ────────────────────────────
  async function savePersona() {
    if (!nombre.trim() || !cedula.trim()) return;
    setSaving(true);
    try {
      const allEmbeddings = Object.values(goodEmbeddings.current);
      const averaged = averageEmbeddings(allEmbeddings);
      const { float32, norm } = mlService.normalizeForStorage(averaged);
      // 1. Get/validate project before touching session state
      const projId = await getActiveProjectId();
      let resolvedProjId = projId;
      if (!resolvedProjId) {
        const proyectos = databaseService.getAllProyectos();
        if (proyectos.length > 0) resolvedProjId = proyectos[0].id;
      }
      // 2. Save persona to DB — centroid in personas, each pose as its own template
      const id = databaseService.insertPersona({ nombre: nombre.trim(), cedula: cedula.trim(), rol });
      databaseService.updatePersonaEmbedding(id, float32, norm, '');
      // Multi-template gallery: keep every pose's embedding (unit-normalized) so
      // matching can take the best over all poses instead of one washed-out average.
      for (const emb of allEmbeddings) {
        databaseService.insertPersonaTemplate(id, mlService.normalizeForStorage(emb).float32);
      }
      if (consentTimestamp.current) {
        databaseService.updatePersonaConsent(id, consentTimestamp.current, CURRENT_POLICY_VERSION);
      }
      // 3. THEN update session state (project lookup already succeeded)
      await addRegisteredId(id);
      await setCurrentUser(id);
      if (!projId && resolvedProjId) {
        await setActiveProjectId(resolvedProjId);
      }
      // 4. Navigate
      DeviceEventEmitter.emit('authSuccess');
    } catch (e: any) {
      const msg = String(e?.message ?? e);
      const isDupe = msg.includes('UNIQUE') || msg.includes('unique');
      setErrorMsg(isDupe
        ? 'Ya existe un usuario con esa cédula. Usa una cédula diferente.'
        : 'Error al guardar. Intenta de nuevo.');
      setPhase('error');
    } finally {
      if (isMounted.current) setSaving(false);
    }
  }

  // ── Consent ────────────────────────────────────────────────────────────────
  if (phase === 'consent') {
    return (
      <View style={styles.container}>
        <SafeAreaView style={styles.safe}>
          <View style={consentStyles.header}>
            <TouchableOpacity onPress={() => navigation.goBack()}>
              <Feather name="arrow-left" size={24} color={Colors.textPrimary} />
            </TouchableOpacity>
            <Text style={consentStyles.headerTitle} numberOfLines={1} adjustsFontSizeToFit>Autorización Biométrica</Text>
            <View style={{ width: 24 }} />
          </View>
          <ScrollView contentContainerStyle={consentStyles.body} showsVerticalScrollIndicator={true}>
            <View style={consentStyles.iconWrap}>
              <Feather name="shield" size={40} color={Colors.primary} />
            </View>
            <Text style={consentStyles.title} numberOfLines={2} adjustsFontSizeToFit>
              Autorización para el{'\n'}Tratamiento de Datos Sensibles
            </Text>
            <Text style={consentStyles.body_text}>De conformidad con lo dispuesto en la Ley 1581 de 2012 y el Decreto 1377 de 2013 y la Política de Tratamiento de Datos de la compañía,</Text>
            <Text style={consentStyles.body_text}>autorizo de manera previa, expresa, informada y voluntaria a SOLENIUM S.A.S. en su calidad de responsable del tratamiento de datos personales,</Text>
            <Text style={consentStyles.body_text}>para recolectar, almacenar, usar, procesar y conservar mis datos personales de carácter sensible, en particular mis datos biométricos,</Text>
            <Text style={consentStyles.body_text}>en particular, reconocimiento facial,</Text>
            <Text style={consentStyles.body_text}>con la finalidad exclusiva de realizar el control de ingreso y salida, verificación de jornada laboral y validación de horas extras efectivamente trabajadas, como soporte para su reconocimiento y pago.</Text>
            <Text style={[consentStyles.body_text, { marginTop: Spacing.md }]}>Asimismo autorizo la recolección de mi ubicación geográfica (GPS) al momento del registro y de datos técnicos del dispositivo —tales como la configuración de fecha y hora y señales de integridad del reloj— con la finalidad exclusiva de verificar el lugar y la autenticidad de los registros de asistencia.</Text>
            <Text style={[consentStyles.body_text, { marginTop: Spacing.md }]}>Durante el registro biométrico se capturan 6 fotografías del rostro y se procesan localmente para generar un vector matemático facial. Las fotografías originales no se transmiten ni se conservan; el vector se almacena localmente mientras el usuario esté activo.</Text>
            <Text style={consentStyles.body_text}>En cada registro de ingreso o salida se captura una fotografía y se transmite cifrada mediante HTTPS a servidores seguros administrados por SOLENIUM S.A.S. La copia local en el dispositivo se elimina una vez confirmada la transmisión.</Text>
            <Text style={consentStyles.body_text}>Las fotografías se conservan aproximadamente 1 año y luego se eliminan automáticamente. El acceso está restringido al líder autorizado para auditar los registros y aprobar horas extras. No se comparten con terceros ni se permite su acceso a contabilidad.</Text>
            <Text style={[consentStyles.body_text, { marginTop: Spacing.md }]}>Declaro que he sido informado(a) de que el suministro de estos datos sensibles es facultativo,</Text>
            <Text style={consentStyles.body_text}>que conozco mis derechos como titular de la información y que puedo ejercerlos en los términos establecidos en la política de tratamiento de datos personales de la compañía</Text>
            <Text style={consentStyles.body_text}>que puedo consultar en: <Text style={consentStyles.link} onPress={() => Linking.openURL('https://sole.tech/politica-tratamiento-datos/')}>Política de Tratamiento de Datos</Text></Text>
            <View style={consentStyles.footer}>
              <TouchableOpacity style={consentStyles.acceptBtn} onPress={() => { consentTimestamp.current = new Date().toISOString(); setPhase('instructions'); }}>
                <Text style={consentStyles.acceptBtnText} numberOfLines={1} adjustsFontSizeToFit>Acepto y continuar</Text>
              </TouchableOpacity>
              <TouchableOpacity style={consentStyles.declineBtn} onPress={() => navigation.goBack()}>
                <Text style={consentStyles.declineBtnText} numberOfLines={1} adjustsFontSizeToFit>No acepto</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </SafeAreaView>
      </View>
    );
  }

  // ── Re-consent (verify mode, policy updated) ──────────────────────────────
  if (phase === 'reconsent') {
    const handleReconsentAccept = () => {
      const ts = new Date().toISOString();
      databaseService.updatePersonaConsent(personaId!, ts, CURRENT_POLICY_VERSION);
      DeviceEventEmitter.emit('authSuccess');
    };
    return (
      <View style={styles.container}>
        <SafeAreaView style={styles.safe}>
          <View style={consentStyles.header}>
            <View style={{ width: 24 }} />
            <Text style={consentStyles.headerTitle} numberOfLines={1} adjustsFontSizeToFit>Autorización Biométrica</Text>
            <View style={{ width: 24 }} />
          </View>
          <ScrollView contentContainerStyle={consentStyles.body} showsVerticalScrollIndicator={true}>
            <View style={consentStyles.iconWrap}>
              <Feather name="shield" size={40} color={Colors.primary} />
            </View>
            <Text style={consentStyles.title} numberOfLines={2} adjustsFontSizeToFit>
              Política Actualizada{'\n'}— Autorización Requerida
            </Text>
            <Text style={consentStyles.body_text}>Nuestra política de tratamiento de datos ha sido actualizada. Para continuar, debes volver a aceptar los términos.</Text>
            <Text style={[consentStyles.body_text, { marginTop: Spacing.md }]}>De conformidad con lo dispuesto en la Ley 1581 de 2012 y el Decreto 1377 de 2013 y la Política de Tratamiento de Datos de la compañía,</Text>
            <Text style={consentStyles.body_text}>autorizo de manera previa, expresa, informada y voluntaria a SOLENIUM S.A.S. en su calidad de responsable del tratamiento de datos personales,</Text>
            <Text style={consentStyles.body_text}>para recolectar, almacenar, usar, procesar y conservar mis datos personales de carácter sensible, en particular mis datos biométricos,</Text>
            <Text style={consentStyles.body_text}>en particular, reconocimiento facial,</Text>
            <Text style={consentStyles.body_text}>con la finalidad exclusiva de realizar el control de ingreso y salida, verificación de jornada laboral y validación de horas extras efectivamente trabajadas, como soporte para su reconocimiento y pago.</Text>
            <Text style={[consentStyles.body_text, { marginTop: Spacing.md }]}>Asimismo autorizo la recolección de mi ubicación geográfica (GPS) al momento del registro y de datos técnicos del dispositivo —tales como la configuración de fecha y hora y señales de integridad del reloj— con la finalidad exclusiva de verificar el lugar y la autenticidad de los registros de asistencia.</Text>
            <Text style={[consentStyles.body_text, { marginTop: Spacing.md }]}>Durante el registro biométrico se capturan 6 fotografías del rostro y se procesan localmente para generar un vector matemático facial. Las fotografías originales no se transmiten ni se conservan; el vector se almacena localmente mientras el usuario esté activo.</Text>
            <Text style={consentStyles.body_text}>En cada registro de ingreso o salida se captura una fotografía y se transmite cifrada mediante HTTPS a servidores seguros administrados por SOLENIUM S.A.S. La copia local en el dispositivo se elimina una vez confirmada la transmisión.</Text>
            <Text style={consentStyles.body_text}>Las fotografías se conservan aproximadamente 1 año y luego se eliminan automáticamente. El acceso está restringido al líder autorizado para auditar los registros y aprobar horas extras. No se comparten con terceros ni se permite su acceso a contabilidad.</Text>
            <Text style={[consentStyles.body_text, { marginTop: Spacing.md }]}>Declaro que he sido informado(a) de que el suministro de estos datos sensibles es facultativo,</Text>
            <Text style={consentStyles.body_text}>que conozco mis derechos como titular de la información y que puedo ejercerlos en los términos establecidos en la política de tratamiento de datos personales de la compañía</Text>
            <Text style={consentStyles.body_text}>que puedo consultar en: <Text style={consentStyles.link} onPress={() => Linking.openURL('https://sole.tech/politica-tratamiento-datos/')}>Política de Tratamiento de Datos</Text></Text>
            <View style={consentStyles.footer}>
              <TouchableOpacity style={consentStyles.acceptBtn} onPress={handleReconsentAccept}>
                <Text style={consentStyles.acceptBtnText} numberOfLines={1} adjustsFontSizeToFit>Acepto y continuar</Text>
              </TouchableOpacity>
              <TouchableOpacity style={consentStyles.declineBtn} onPress={() => navigation.goBack()}>
                <Text style={consentStyles.declineBtnText} numberOfLines={1} adjustsFontSizeToFit>No acepto</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </SafeAreaView>
      </View>
    );
  }

  // ── Instructions ───────────────────────────────────────────────────────────
  if (phase === 'instructions') {
    return (
      <View style={styles.container}>
        <SafeAreaView style={styles.safe}>
          <View style={styles.header}>
            <TouchableOpacity onPress={() => navigation.goBack()}>
              <Feather name="arrow-left" size={24} color={Colors.textPrimary} />
            </TouchableOpacity>
            <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit>Registro Biométrico</Text>
            <View style={{ width: 24 }} />
          </View>
          <ScrollView contentContainerStyle={styles.instructionScroll}>
            <View style={styles.inner}>
            <View style={styles.introIconCircle}>
              <Feather name="user-check" size={40} color={Colors.primary} />
            </View>
            <Text style={styles.introTitle} numberOfLines={1} adjustsFontSizeToFit>Primer Registro Biométrico</Text>
            <Text style={styles.introDesc} numberOfLines={3} adjustsFontSizeToFit>
              Tomaremos 6 fotos rápidas en distintos ángulos. Después procesamos todo de una vez.
            </Text>
            <View style={styles.poseGrid}>
              {POSES.map((pose, i) => (
                <View key={i} style={styles.poseCell}>
                  <Feather name={POSE_ICONS[i]} size={28} color={Colors.primary} style={{ marginBottom: 4 }} />
                  <Text style={styles.poseCellLabel} numberOfLines={1} adjustsFontSizeToFit>{pose.label}</Text>
                </View>
              ))}
            </View>
            <View style={styles.infoBox}>
              <Feather name="info" size={16} color={Colors.textSecondary} />
              <Text style={styles.infoText} numberOfLines={3} adjustsFontSizeToFit>
                Si alguna foto no es válida, solo repetirás las fotos fallidas.
              </Text>
            </View>
            </View>
          </ScrollView>
          <TouchableOpacity
            style={[styles.startBtn, { marginBottom: Math.max(insets.bottom, Spacing.lg) }]}
            onPress={() => setPhase('camera')}
          >
            <Text style={styles.startBtnText} numberOfLines={1} adjustsFontSizeToFit>Entendido, continuar</Text>
            <Feather name="camera" size={20} color={Colors.paper} />
          </TouchableOpacity>
        </SafeAreaView>
      </View>
    );
  }

  // ── Error ──────────────────────────────────────────────────────────────────
  if (phase === 'error') {
    return (
      <View style={[styles.container, styles.centered]}>
        <Feather name="alert-circle" size={48} color={Colors.error} />
        <Text style={styles.errorText} numberOfLines={3} adjustsFontSizeToFit>{errorMsg}</Text>
        <TouchableOpacity style={styles.retryBtn} onPress={() => setPhase('camera')}>
          <Text style={styles.retryBtnText} numberOfLines={1} adjustsFontSizeToFit>Intentar de nuevo</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // ── Processing ─────────────────────────────────────────────────────────────
  if (phase === 'processing') {
    const photoMatch = processMsg.match(/(\d+) de (\d+)/);
    const current = photoMatch ? parseInt(photoMatch[1]) : 0;
    const total = photoMatch ? parseInt(photoMatch[2]) : 0;
    return (
      <View style={[styles.container, styles.centered]}>
        <ActivityIndicator size="large" color={Colors.primary} />
        {total > 0 && (
          <Text style={styles.processCount} numberOfLines={1} adjustsFontSizeToFit>{current} / {total}</Text>
        )}
        <Text style={styles.processingText} numberOfLines={1} adjustsFontSizeToFit>{processMsg || 'Iniciando...'}</Text>
      </View>
    );
  }

  // ── Retake: show which poses failed ───────────────────────────────────────
  if (phase === 'retake') {
    return (
      <View style={[styles.container, styles.centered]}>
        <View style={styles.retakeIconCircle}>
          <Feather name="alert-triangle" size={36} color={Colors.warning} />
        </View>
        <Text style={styles.retakeTitle}>
          {failedPoses.length === 1 ? '1 foto no fue válida' : `${failedPoses.length} fotos no fueron válidas`}
        </Text>
        <Text style={styles.retakeDesc}>
          No se detectó un rostro claro. Repetirás solo {failedPoses.length === 1 ? 'esta foto' : 'estas fotos'}:
        </Text>
        <View style={styles.failedPosesList}>
          {failedPoses.map(idx => (
            <View key={idx} style={styles.failedPoseRow}>
              <Feather name={POSE_ICONS[idx]} size={24} color={Colors.primary} />
              <Text style={styles.failedPoseName} numberOfLines={1} adjustsFontSizeToFit>{POSES[idx].label}</Text>
            </View>
          ))}
        </View>
        <TouchableOpacity style={styles.startBtn} onPress={startRetake}>
          <Text style={styles.startBtnText} numberOfLines={1} adjustsFontSizeToFit>Retomar fotos</Text>
          <Feather name="camera" size={18} color={Colors.paper} />
        </TouchableOpacity>
      </View>
    );
  }

  // ── User data modal ────────────────────────────────────────────────────────
  if (phase === 'userdata') {
    const roles = ['Operario', 'Supervisor'];
    return (
      <View style={[styles.container, styles.centered]}>
        <Modal visible transparent animationType="slide">
          <KeyboardAvoidingView
            style={{ flex: 1 }}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
          <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
          <View style={styles.modalOverlay}>
            <View style={styles.modalSheet}>
              <Text style={styles.modalTitle} numberOfLines={1} adjustsFontSizeToFit>Completa tu perfil</Text>
              <Text style={styles.modalSubtitle} numberOfLines={1} adjustsFontSizeToFit>Estos datos se asociarán a tu registro biométrico.</Text>
              <Text style={styles.inputLabel} numberOfLines={1} adjustsFontSizeToFit>Nombre completo</Text>
              <TextInput
                style={styles.input}
                placeholder="Ej. Juan López"
                placeholderTextColor={Colors.textMuted}
                value={nombre}
                onChangeText={setNombre}
                autoCapitalize="words"
                returnKeyType="next"
              />
              <Text style={styles.inputLabel} numberOfLines={1} adjustsFontSizeToFit>Cédula / ID</Text>
              <TextInput
                style={styles.input}
                placeholder="Ej. 12345678"
                placeholderTextColor={Colors.textMuted}
                value={cedula}
                onChangeText={setCedula}
                keyboardType="numeric"
                returnKeyType="done"
                onSubmitEditing={Keyboard.dismiss}
              />
              <Text style={styles.inputLabel} numberOfLines={1} adjustsFontSizeToFit>Rol</Text>
              <View style={styles.rolRow}>
                {roles.map(r => (
                  <TouchableOpacity
                    key={r}
                    style={[styles.rolPill, rol === r && styles.rolPillActive]}
                    onPress={() => setRol(r)}
                  >
                    <Text style={[styles.rolPillText, rol === r && styles.rolPillTextActive]} numberOfLines={1} adjustsFontSizeToFit>{r}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <TouchableOpacity
                style={[styles.startBtn, (!nombre.trim() || !cedula.trim()) && { opacity: 0.5 }]}
                onPress={savePersona}
                disabled={saving || !nombre.trim() || !cedula.trim()}
              >
                {saving
                  ? <ActivityIndicator color={Colors.paper} />
                  : <Text style={styles.startBtnText} numberOfLines={1} adjustsFontSizeToFit>Guardar y continuar</Text>}
              </TouchableOpacity>
            </View>
          </View>
          </TouchableWithoutFeedback>
          </KeyboardAvoidingView>
        </Modal>
      </View>
    );
  }

  // ── Camera ─────────────────────────────────────────────────────────────────
  if (!hasPermission) {
    return (
      <PermissionScreen
        status={cameraPermissionStatus}
        mustUseSettings={cameraMustUseSettings}
        onContinue={requestCameraAccess}
        onOpenSettings={openCameraSettings}
        onBack={() => navigation.goBack()}
        isRequesting={isRequestingCameraPermission}
      />
    );
  }

  if (!device) {
    return (
      <View style={[styles.container, styles.centered]}>
        <Text style={styles.errorText}>No hay una cámara frontal disponible en este dispositivo.</Text>
      </View>
    );
  }

  const onCapture = isVerify ? captureAndVerify : capturePhoto;
  const stepLabel = isVerify
    ? 'Mira a la cámara'
    : `Foto ${queueIndex + 1} de ${poseQueue.length}`;

  return (
    <View style={styles.darkContainer}>
      <Camera
        ref={cameraRef}
        style={StyleSheet.absoluteFill}
        device={device}
        isActive={true}
        video={Platform.OS === 'ios'}
        pixelFormat="rgb"
        exposure={exposureBias}
        onInitialized={() => setCameraReady(true)}
      />
      <View style={styles.overlay} />
      {/* Persistent manual fill light — declared before the header/title/frame/footer
          so by source order those stay visible; only the camera preview behind it
          dims. Native snapshot is unaffected; it only lights the user. */}
      {fillLight && <View style={styles.fillLightOverlay} pointerEvents="none" />}
      {flash && <View style={styles.flashOverlay} />}

      {/* Header */}
      <SafeAreaView style={styles.safeHeader} edges={['top']}>
        <View style={styles.cameraHeader}>
          <TouchableOpacity style={styles.closeBtn} onPress={() => navigation.goBack()}>
            <Feather name="chevron-left" size={24} color={Colors.paper} />
          </TouchableOpacity>
          {!isVerify && (
            <View style={styles.stepDots}>
              {poseQueue.map((_, i) => (
                <View
                  key={i}
                  style={[
                    styles.dot,
                    i === queueIndex && styles.dotActive,
                    i < queueIndex && styles.dotDone,
                  ]}
                />
              ))}
            </View>
          )}
          <TouchableOpacity
            style={[styles.closeBtn, fillLight && styles.fillBtnOn]}
            onPress={() => setFillLight(v => !v)}
            accessibilityLabel="Flash de pantalla"
          >
            <Image
              source={fillLight ? FLASHLIGHT_ON : FLASHLIGHT_OFF}
              style={{ width: 24, height: 24 }}
              resizeMode="contain"
              tintColor={fillLight ? '#000' : Colors.paper}
            />
          </TouchableOpacity>
        </View>
      </SafeAreaView>

      <Text style={styles.cameraTitle} numberOfLines={1} adjustsFontSizeToFit>{isVerify ? 'Validación Facial' : currentPose.label}</Text>
      <Text style={styles.cameraDesc} numberOfLines={1} adjustsFontSizeToFit>{currentPose.desc}</Text>

      <View style={styles.frameContainer}>
        <View style={styles.cameraFrame}>
          <View style={styles.faceGuide} />
        </View>
        <View style={styles.stepBadge}>
          <Text style={styles.stepBadgeText} numberOfLines={1} adjustsFontSizeToFit>{isVerify ? 'Frente' : currentPose.label}</Text>
        </View>
      </View>

      <View style={[styles.captureFooter, { paddingBottom: Math.max(insets.bottom + 20, Spacing.xl) }]}>
        <TouchableOpacity
          style={[styles.captureBtn, (capturing || !cameraReady) && styles.captureBtnDisabled]}
          onPress={onCapture}
          disabled={capturing || !cameraReady}
        >
          {(capturing || !cameraReady)
            ? <ActivityIndicator color={Colors.primary} size="small" />
            : <View style={styles.captureBtnInner} />}
        </TouchableOpacity>
        <Text style={styles.stepHint} numberOfLines={1} adjustsFontSizeToFit>{cameraReady ? stepLabel : 'Iniciando cámara…'}</Text>
      </View>
    </View>
  );
}

const FRAME_SIZE = SCREEN_W * 0.75;

const consentStyles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: Spacing.ph, paddingVertical: Spacing.lg },
  headerTitle: { fontSize: 17, fontWeight: '800', color: Colors.textPrimary },
  body: { paddingHorizontal: Spacing.ph, paddingBottom: Spacing.xl },
  iconWrap: { alignItems: 'center', marginBottom: Spacing.lg, marginTop: Spacing.sm },
  title: { fontSize: 18, fontWeight: '800', color: Colors.textPrimary, textAlign: 'center', marginBottom: Spacing.lg },
  body_text: { fontSize: 13, color: Colors.textSecondary, lineHeight: 20, textAlign: 'justify' },
  link: { color: Colors.primary, textDecorationLine: 'underline' },
  footer: { paddingHorizontal: Spacing.ph, paddingBottom: Spacing.xl, gap: Spacing.sm },
  acceptBtn: { backgroundColor: Colors.primary, borderRadius: Radii.md, paddingVertical: 14, alignItems: 'center' },
  acceptBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  declineBtn: { borderWidth: 1, borderColor: Colors.divider, borderRadius: Radii.md, paddingVertical: 12, alignItems: 'center' },
  declineBtnText: { color: Colors.textSecondary, fontSize: 14, fontWeight: '600' },
});

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  safe: { flex: 1 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Spacing.xl },
  darkContainer: { flex: 1, backgroundColor: '#000' },
  overlay: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.45)' },
  flashOverlay: { ...StyleSheet.absoluteFill, backgroundColor: '#FFF', opacity: 0.8 },
  // Manual fill light — translucent so the face stays faintly visible for alignment.
  fillLightOverlay: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(255,255,255,0.85)' },

  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: Spacing.ph, paddingVertical: Spacing.lg,
  },
  headerTitle: { fontSize: 18, fontWeight: '700', color: Colors.textPrimary },
  instructionScroll: { paddingBottom: Spacing.xl },
  inner: { paddingHorizontal: Spacing.ph, alignItems: 'center', alignSelf: 'stretch' },
  introIconCircle: {
    width: 80, height: 80, borderRadius: 40, backgroundColor: Colors.primaryLight,
    alignItems: 'center', justifyContent: 'center', marginBottom: Spacing.lg, ...Shadows.md,
  },
  introTitle: { fontSize: 22, fontWeight: '800', color: Colors.textPrimary, textAlign: 'center', marginBottom: Spacing.sm },
  introDesc: { fontSize: 14, color: Colors.textSecondary, textAlign: 'center', marginBottom: Spacing.lg },
  poseGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, justifyContent: 'center', marginBottom: Spacing.lg },
  poseCell: {
    width: (SCREEN_W - Spacing.xl * 2 - Spacing.sm * 2) / 3,
    backgroundColor: Colors.paper, borderRadius: Radii.md,
    padding: Spacing.sm, alignItems: 'center', ...Shadows.sm,
  },
  poseCellLabel: { fontSize: 11, fontWeight: '600', color: Colors.textPrimary, textAlign: 'center' },
  infoBox: {
    flexDirection: 'row', gap: Spacing.sm, backgroundColor: Colors.successLight,
    padding: Spacing.md, borderRadius: Radii.md,
  },
  infoText: { flex: 1, fontSize: 12, color: Colors.textSecondary },
  startBtn: {
    height: 52, backgroundColor: Colors.primary, borderRadius: Radii.full,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: Spacing.sm, marginHorizontal: Spacing.ph,
  },
  startBtnText: { fontSize: 16, fontWeight: '700', color: Colors.paper },

  safeHeader: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 10 },
  cameraHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: Spacing.ph, paddingTop: Spacing.md,
  },
  closeBtn: {
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center', justifyContent: 'center',
  },
  fillBtnOn: { backgroundColor: Colors.paper },
  stepDots: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.3)' },
  dotActive: { width: 14, height: 6, borderRadius: 3, backgroundColor: Colors.primary },
  dotDone: { backgroundColor: Colors.success },
  cameraTitle: {
    position: 'absolute', top: 110, left: 0, right: 0,
    fontSize: 22, fontWeight: '800', color: Colors.paper, textAlign: 'center',
  },
  cameraDesc: {
    position: 'absolute', top: 140, left: Spacing.ph, right: Spacing.ph,
    fontSize: 14, color: 'rgba(255,255,255,0.7)', textAlign: 'center',
  },
  frameContainer: {
    position: 'absolute', top: '50%', left: '50%',
    marginTop: -(FRAME_SIZE / 2), marginLeft: -(FRAME_SIZE / 2),
    alignItems: 'center',
  },
  cameraFrame: {
    width: FRAME_SIZE, height: FRAME_SIZE, borderRadius: FRAME_SIZE / 2,
    // brandSky sobre la cámara: el navy se pierde en el fondo oscuro
    borderWidth: 3, borderColor: Colors.brandSky,
    alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
    backgroundColor: 'transparent',
  },
  faceGuide: {
    width: '70%', height: '80%',
    borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.25)',
    borderRadius: 100, borderStyle: 'dashed',
  },
  stepBadge: {
    position: 'absolute', bottom: -14,
    backgroundColor: Colors.brandSky,
    paddingHorizontal: Spacing.md, paddingVertical: 5,
    borderRadius: Radii.full, ...Shadows.md,
  },
  stepBadgeText: { color: Colors.brandNavy, fontWeight: '800', fontSize: 12 },
  captureFooter: {
    position: 'absolute', bottom: 0, left: 0, right: 0,
    alignItems: 'center', paddingBottom: Spacing.xl,
  },
  captureBtn: {
    width: 72, height: 72, borderRadius: 36,
    borderWidth: 4, borderColor: Colors.brandSky,
    alignItems: 'center', justifyContent: 'center', marginBottom: Spacing.sm,
  },
  captureBtnDisabled: { borderColor: Colors.divider },
  captureBtnInner: { width: 56, height: 56, borderRadius: 28, backgroundColor: Colors.brandSky },
  stepHint: { fontSize: 12, color: 'rgba(255,255,255,0.5)' },

  errorText: { fontSize: 15, color: Colors.textPrimary, textAlign: 'center', marginVertical: Spacing.lg },
  retryBtn: {
    height: 48, backgroundColor: Colors.primary, borderRadius: Radii.full,
    paddingHorizontal: Spacing.ph, alignItems: 'center', justifyContent: 'center',
  },
  retryBtnText: { fontSize: 15, fontWeight: '700', color: Colors.paper },

  processingText: { fontSize: 15, color: Colors.textPrimary, marginTop: Spacing.sm, textAlign: 'center' },
  processCount: { fontSize: 36, fontWeight: '900', color: Colors.primary, marginTop: Spacing.lg },

  retakeIconCircle: {
    width: 72, height: 72, borderRadius: 36, backgroundColor: '#FFF3E0',
    alignItems: 'center', justifyContent: 'center', marginBottom: Spacing.lg,
  },
  retakeTitle: { fontSize: 20, fontWeight: '800', color: Colors.textPrimary, textAlign: 'center', marginBottom: Spacing.sm },
  retakeDesc: { fontSize: 13, color: Colors.textSecondary, textAlign: 'center', marginBottom: Spacing.lg },
  failedPosesList: { gap: Spacing.sm, marginBottom: Spacing.xl, alignSelf: 'stretch' },
  failedPoseRow: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.md,
    backgroundColor: Colors.paper, borderRadius: Radii.md,
    padding: Spacing.md, ...Shadows.sm,
  },
  failedPoseName: { fontSize: 15, fontWeight: '600', color: Colors.textPrimary },

  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalSheet: {
    backgroundColor: Colors.paper, borderTopLeftRadius: Radii.xl, borderTopRightRadius: Radii.xl,
    paddingHorizontal: Spacing.ph, paddingTop: Spacing.xl, paddingBottom: Spacing.xxl, gap: Spacing.sm,
  },
  modalTitle: { fontSize: 20, fontWeight: '800', color: Colors.textPrimary },
  modalSubtitle: { fontSize: 13, color: Colors.textSecondary, marginBottom: Spacing.sm },
  inputLabel: { fontSize: 13, fontWeight: '600', color: Colors.textPrimary },
  input: {
    height: 48, borderWidth: 1.5, borderColor: Colors.border, borderRadius: Radii.md,
    paddingHorizontal: Spacing.md, fontSize: 15, color: Colors.textPrimary,
    backgroundColor: Colors.background,
  },
  rolRow: { flexDirection: 'row', gap: Spacing.sm, flexWrap: 'wrap' },
  rolPill: {
    paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm,
    borderRadius: Radii.full, borderWidth: 1.5, borderColor: Colors.border,
  },
  rolPillActive: { borderColor: Colors.primary, backgroundColor: Colors.primaryLight },
  rolPillText: { fontSize: 13, color: Colors.textSecondary },
  rolPillTextActive: { color: Colors.primary, fontWeight: '700' },
});
