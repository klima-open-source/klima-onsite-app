import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Dimensions, Image, Linking, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Feather from 'react-native-vector-icons/Feather';
const FLASHLIGHT_ON = require('../../assets/flashlight_filled.png');
const FLASHLIGHT_OFF = require('../../assets/flashlight_outline.png');
import { Colors, Spacing, Radii } from '../../constants/theme';
import {
  Camera,
  useCameraDevice,
} from 'react-native-vision-camera';
import RNFS from 'react-native-fs';
import ImageResizer from 'react-native-image-resizer';
import jpeg from 'jpeg-js';
import { Buffer } from 'buffer';
import { mlService } from '../../services/MLService';
import { useFillLightBrightness } from '../../utils/screenBrightness';
import { regionLuma, nextExposure, FACE_REGION } from '../../utils/exposureControl';
import { locationService } from '../../services/LocationService';
import { databaseService } from '../../services/DatabaseService';
import { getCurrentUser } from '../../services/SessionService';
import { getBogotaDate } from '../../utils/dateUtils';
import type { AppScreenProps } from '../../navigation/types';
import type { RecognitionResult } from '../../types';
import PermissionScreen from '../../components/PermissionScreen';
import { useCameraAccess } from '../../hooks/useCameraAccess';

const { width: SCREEN_W } = Dimensions.get('window');
const POLL_INTERVAL_MS = 500;
// How long a scan attempt runs before timing out. Single source for both the
// abort timer and the on-screen countdown so they never drift apart.
const SCAN_TIMEOUT_MS = 15000;
// How many recent frame embeddings to average before matching. Fusing frames
// denoises the query so one bad frame can't sink the score.
const FRAME_FUSION_K = 5;

export default function ReconocimientoFacialScreen({
  route,
  navigation,
}: AppScreenProps<'ReconocimientoFacial'>) {
  const { proyecto_id, tipo } = route.params;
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

  const [modelsReady] = useState(() => mlService.isReady());
  const [locationChecking, setLocationChecking] = useState(true);
  const [locationBlocked, setLocationBlocked] = useState(false);
  const [locationNeedsSettings, setLocationNeedsSettings] = useState(false);
  const [locationMessage, setLocationMessage] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [spoofDetected, setSpoofDetected] = useState(false);
  const [cameraError, setCameraError] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  // Seconds left in the current scan attempt — shown to the user so they know
  // when the attempt will give up. Driven off cameraActive (see effect below).
  const [secondsLeft, setSecondsLeft] = useState(SCAN_TIMEOUT_MS / 1000);
  const [identityMismatch, setIdentityMismatch] = useState(false);
  const [mismatchName, setMismatchName] = useState<string | null>(null);
  // Manual screen-flash: a user-toggled bright overlay that lights the face from the
  // screen when the front camera has no hardware flash (dark room / backlight).
  const [flashOn, setFlashOn] = useState(false);
  // Face-metered auto-exposure bias (EV) fed to the Camera. The 500ms loop meters
  // the face region and nudges this so backlit / darker-skin faces don't go dark.
  // exposureRef mirrors it so the loop (stale closure) reads the live value.
  const [exposure, setExposure] = useState(0);
  const exposureRef = useRef(0);

  // Logged-in user identity — a match must belong to this persona to count.
  const currentUserId = useRef<number | null>(null);
  const currentUserName = useRef<string | null>(null);

  const isProcessing = useRef(false);
  const isMounted = useRef(true);
  const resultHandled = useRef(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recognizedPhotoPath = useRef<string | null>(null);
  const verifiedCoords = useRef<{
    latitude: number;
    longitude: number;
  } | null>(null);
  // Rolling buffer of recent query embeddings for multi-frame fusion. Reset
  // whenever a fresh scan starts so stale frames don't bleed across sessions.
  const frameEmbeddings = useRef<Float32Array[]>([]);
  // True unless GPS placed the user outside the project radius. Threaded to the
  // result screen, which records + flags out-of-area; it is NOT a hard block here.
  const withinRadiusRef = useRef<boolean>(true);

  useEffect(() => {
    return () => {
      isMounted.current = false;
      if (intervalRef.current) clearInterval(intervalRef.current);
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, []);

  // Max panel brightness only while the fill light is actually showing (toggle on
  // AND camera active), so a timeout/mismatch screen never sits pinned at max.
  useFillLightBrightness(flashOn && cameraActive);

  // Countdown shown to the user. The abort timer always starts together with
  // setCameraActive(true) (initial scan + retry), so tying the tick to
  // cameraActive keeps the displayed seconds aligned with the real deadline.
  useEffect(() => {
    if (!cameraActive) return;
    setSecondsLeft(SCAN_TIMEOUT_MS / 1000);
    const id = setInterval(() => {
      setSecondsLeft(s => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => clearInterval(id);
  }, [cameraActive]);

  useEffect(() => {
    getCurrentUser().then(uid => {
      if (!isMounted.current) return;
      currentUserId.current = uid;
      currentUserName.current = uid != null ? (databaseService.getPersonaById(uid)?.nombre ?? null) : null;
    });
  }, []);

  const verifyLocation = useCallback(() => {
    const proyecto = databaseService.getProyectoById(proyecto_id);
    setLocationChecking(true);
    setLocationBlocked(false);
    setLocationNeedsSettings(false);
    locationService.verifyForProject(proyecto).then(result => {
      if (!isMounted.current) return;
      setLocationChecking(false);
      verifiedCoords.current = result.coordinates
        ? {
            latitude: result.coordinates.latitude,
            longitude: result.coordinates.longitude,
          }
        : null;
      withinRadiusRef.current = result.withinRadius;
      setLocationMessage(result.message || 'No se pudo obtener la ubicación. Activa el GPS e inténtalo de nuevo.');
      setLocationNeedsSettings(result.needsLocationSettings);
      // Ubicación no disponible o simulada (assertTrustedLocation) bloquea: sin
      // coordenadas el backend responde 400. Estar FUERA de la geocerca NO
      // bloquea (decisión de d5373a6): el registro se guarda igual y viaja con
      // withinRadius=false para que el backend/supervisor lo evalúe.
      if (result.coordinates === null) {
        setLocationBlocked(true);
      } else {
        frameEmbeddings.current = [];
        setCameraActive(true);
        timeoutRef.current = setTimeout(() => {
          if (!isMounted.current) return;
          if (intervalRef.current) { clearInterval(intervalRef.current); intervalRef.current = null; }
          setCameraActive(false);
          setTimedOut(true);
        }, SCAN_TIMEOUT_MS);
      }
    });
  }, [proyecto_id]);

  useEffect(() => {
    if (hasPermission) verifyLocation();
  }, [hasPermission, verifyLocation]);

  // iOS does not show its location prompt again after a denial. Re-check as soon
  // as the user returns from Settings, so they can continue without restarting
  // the check-in flow.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active' && locationBlocked && locationNeedsSettings) verifyLocation();
    });
    return () => subscription.remove();
  }, [locationBlocked, locationNeedsSettings, verifyLocation]);

  const openLocationSettings = useCallback(async () => {
    await Linking.openSettings();
  }, []);

  const handleResult = useCallback(
    (resultado: RecognitionResult) => {
      if (resultHandled.current) return;
      resultHandled.current = true;
      if (intervalRef.current) clearInterval(intervalRef.current);
      const safeResultado: RecognitionResult = resultado.persona
        ? { ...resultado, persona: { ...resultado.persona, embedding: new Float32Array(0) } }
        : resultado;

      if (resultado.matched) {
        if (timeoutRef.current) { clearTimeout(timeoutRef.current); timeoutRef.current = null; }
        setCameraActive(false);
        setTimedOut(false);
        setSpoofDetected(false);
        // Derive tipo from today's registros — no dual buttons ever needed
        let resolvedTipo: 'Entrada' | 'Salida' = tipo ?? 'Entrada';
        if (!tipo && resultado.persona) {
          const fechaHoy = getBogotaDate();
          const todayRegs = databaseService.getRegistros({ persona_id: resultado.persona.id, fecha_inicio: fechaHoy, fecha_fin: fechaHoy });
          const hasEntrada = todayRegs.some(r => r.tipo === 'Entrada');
          resolvedTipo = hasEntrada ? 'Salida' : 'Entrada';
        }
        // Identidad validada — pedir la observación antes de mostrar el resultado
        navigation.replace('RegistroComentario', {
          resultado: safeResultado,
          proyecto_id,
          tipo: resolvedTipo,
          coordinates: verifiedCoords.current,
          photoPath: recognizedPhotoPath.current,
          withinRadius: withinRadiusRef.current,
          locationMessage,
        });
      } else {
        navigation.replace('ResultadoReconocimiento', {
          resultado: safeResultado,
          proyecto_id,
          tipo: tipo ?? 'Entrada',
          coordinates: verifiedCoords.current,
          withinRadius: withinRadiusRef.current,
          locationMessage,
        });
      }
    },
    [navigation, proyecto_id, tipo, locationMessage]
  );

  const consecutiveMatchRef = useRef<{ personaId: number; count: number } | null>(null);

  const runInference = useCallback(async () => {
    if (!cameraRef.current || isProcessing.current || !isMounted.current || !cameraActive) return;
    isProcessing.current = true;

    // Transient capture files for this tick — removed in finally so the scan loop
    // doesn't leak a snapshot + resized copy every 500ms. Only a matched frame is kept.
    let rawPath: string | null = null;
    let resizedPath: string | null = null;

    try {
      const photo = await cameraRef.current.takeSnapshot({ quality: 90 });
      if (!isMounted.current) return;

      rawPath = photo.path.replace(/^file:\/\//, '');
      // 720px wide (up from 540) gives the r50 crop more real detail and a sharper
      // stored registro photo; quality 92 cuts JPEG mush that was capping the
      // embedding. Heavier per-frame decode in the 500ms loop, but the detail gain
      // matters more for low-light/backlit faces where every pixel counts.
      const resized = await ImageResizer.createResizedImage(
        `file://${rawPath}`, 720, 1280, 'JPEG', 92, 0, undefined, false,
        { mode: 'contain', onlyScaleDown: true }
      );
      if (!isMounted.current) return;
      resizedPath = resized.uri.replace(/^file:\/\//, '');
      const b64 = await RNFS.readFile(resizedPath, 'base64');
      if (!isMounted.current) return;
      // Yield one tick so navigation/UI events can fire before blocking JS decode
      await new Promise<void>(r => setImmediate(r));
      if (!isMounted.current) return;
      const jpegBytes = Buffer.from(b64, 'base64');
      const { data: rgba, width, height } = jpeg.decode(jpegBytes, { useTArray: true });
      if (!isMounted.current) return;

      // Face-metered auto-exposure: read the face region luma off the frame we
      // already decoded and bias the camera brighter/darker toward the target.
      // Cheap (subsampled) and runs every tick even when no face embeds.
      if (device) {
        const luma = regionLuma(
          rgba, width, height,
          FACE_REGION.x0, FACE_REGION.y0, FACE_REGION.x1, FACE_REGION.y1,
        );
        const next = nextExposure(exposureRef.current, luma, {
          min: device.minExposure,
          max: device.maxExposure,
        });
        if (next !== exposureRef.current) {
          exposureRef.current = next;
          setExposure(next);
        }
      }

      // RGBA → RGB
      const rgb = new Uint8Array(width * height * 3);
      for (let i = 0; i < width * height; i++) {
        rgb[i * 3] = rgba[i * 4];
        rgb[i * 3 + 1] = rgba[i * 4 + 1];
        rgb[i * 3 + 2] = rgba[i * 4 + 2];
      }

      const queryEmb = await mlService.processFaceForEmbedding(rgb, width, height);
      if (!isMounted.current) return;

      let resultado: RecognitionResult | null = null;
      if (queryEmb) {
        const buf = frameEmbeddings.current;
        buf.push(queryEmb);
        if (buf.length > FRAME_FUSION_K) buf.shift();
        // Match this single frame AND the fused buffer, keep the higher score:
        // fusion denoises (stability), the best single frame peaks (higher %).
        const single = mlService.matchQueryEmbedding(queryEmb);
        if (buf.length === 1) {
          resultado = single;
        } else {
          const fused = mlService.matchQueryEmbedding(mlService.averageEmbeddings(buf));
          resultado = fused.similarity >= single.similarity ? fused : single;
        }
      }

      if (!resultado || !resultado.matched || !resultado.persona) {
        consecutiveMatchRef.current = null;
      } else {
        const pid = resultado.persona.id;
        const prev = consecutiveMatchRef.current;
        if (prev && prev.personaId === pid) {
          prev.count += 1;
        } else {
          consecutiveMatchRef.current = { personaId: pid, count: 1 };
        }
        const cur = consecutiveMatchRef.current!;
        if (cur.count >= 1) {
          consecutiveMatchRef.current = null;
          // Identity guard: the scanned face must be the logged-in user. A registered
          // but not-logged-in person (or no session) is blocked — never writes a registro.
          if (currentUserId.current == null || pid !== currentUserId.current) {
            if (intervalRef.current) { clearInterval(intervalRef.current); intervalRef.current = null; }
            if (timeoutRef.current) { clearTimeout(timeoutRef.current); timeoutRef.current = null; }
            setCameraActive(false);
            setMismatchName(resultado.persona.nombre ?? null);
            setIdentityMismatch(true);
            return;
          }
          // Window-only learning: grow this user's gallery from their own
          // verified check-ins during the post-registration window. Identity
          // guard above already proved the face is the logged-in user. Learn the
          // single best frame (queryEmb) — it peaks higher than the fused query.
          if (queryEmb) mlService.learnIfEligible(pid, queryEmb);
          await new Promise<void>(r => setTimeout(r, 400));
          if (!isMounted.current) return;
          // Copy matched frame to stable temp path before camera overwrites it.
          // Without this file the later POST would go out with no `file` part and
          // still look successful — do not continue the check-in if the copy fails.
          try {
            const pendingDir = `${RNFS.DocumentDirectoryPath}/registros`;
            await RNFS.mkdir(pendingDir);
            const pendingPath = `${pendingDir}/pending_${Date.now()}.jpg`;
            await RNFS.copyFile(resizedPath, pendingPath);
            recognizedPhotoPath.current = pendingPath;
          } catch {
            recognizedPhotoPath.current = null;
            return;
          }
          handleResult(resultado);
        }
      }
    } catch (err: any) {
      // Snapshot fails when camera preview not ready (e.g. re-activating after spoof retry) — skip frame silently
      if (!err?.message?.includes('Snapshot')) {
      }
    } finally {
      isProcessing.current = false;
      // Delete this tick's transient snapshots. On a match the frame was already
      // copied to /registros above, so removing raw + resized never loses the keeper.
      if (rawPath) { try { await RNFS.unlink(rawPath); } catch { /* non-fatal */ } }
      if (resizedPath) { try { await RNFS.unlink(resizedPath); } catch { /* non-fatal */ } }
    }
  }, [handleResult, cameraActive, device]);

  useEffect(() => {
    if (!modelsReady) return;
    intervalRef.current = setInterval(runInference, POLL_INTERVAL_MS);
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [modelsReady, runInference]);

  function retryScan() {
    consecutiveMatchRef.current = null;
    resultHandled.current = false;
    setSpoofDetected(false);
    setTimedOut(false);
    setIdentityMismatch(false);
    setMismatchName(null);
    frameEmbeddings.current = [];
    // Keep the fill light as the user left it — if they turned it on for a dark
    // room, the retry needs it too (clearing it would just time out again).
    // Delay re-activation: camera session needs time to tear down before reinit
    setTimeout(() => {
      if (!isMounted.current) return;
      setCameraActive(true);
      timeoutRef.current = setTimeout(() => {
        if (!isMounted.current) return;
        if (intervalRef.current) { clearInterval(intervalRef.current); intervalRef.current = null; }
        setCameraActive(false);
        setTimedOut(true);
      }, SCAN_TIMEOUT_MS);
    }, 1500);
  }

  if (!hasPermission) {
    return (
      <PermissionScreen
        status={cameraPermissionStatus}
        mustUseSettings={cameraMustUseSettings}
        onContinue={requestCameraAccess}
        onOpenSettings={openCameraSettings}
        onBack={() => navigation.goBack()}
        isRequesting={isRequestingCameraPermission}
        dark
      />
    );
  }

  if (!device) {
    return (
      <View style={rfStyles.darkContainer}>
        <SafeAreaView style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: Colors.paper }} numberOfLines={1} adjustsFontSizeToFit>Cámara no disponible.</Text>
        </SafeAreaView>
      </View>
    );
  }

  return (
    <View style={rfStyles.darkContainer}>
      {modelsReady && (
        <Camera
          ref={cameraRef}
          style={StyleSheet.absoluteFill}
          device={device}
          isActive={cameraActive}
          video={Platform.OS === 'ios'}
          pixelFormat="rgb"
          exposure={exposure}
          onError={() => {
            if (isMounted.current) setCameraError(true);
          }}
        />
      )}
      <View style={rfStyles.overlay} />

      {/* Screen-flash fill light — bright translucent overlay emits light from the
          screen onto the face when the camera lacks a front flash. Declared before
          the header/instructions/scan UI (which carry no or higher zIndex), so by
          source order those paint on top and stay visible; only the camera preview
          behind it dims. The camera stream is captured natively, so this JS overlay
          never appears in the snapshot — it only lights the user. */}
      {flashOn && <View style={rfStyles.flashOverlay} pointerEvents="none" />}

      {/* Location checking overlay */}
      {locationChecking && (
        <View style={rfStyles.spoofOverlay}>
          <Feather name="map-pin" size={48} color={Colors.brandSky} />
          <Text style={rfStyles.spoofText} numberOfLines={1} adjustsFontSizeToFit>Verificando ubicación...</Text>
        </View>
      )}

      {/* Location blocked overlay — camera never starts until a valid location is available. */}
      {locationBlocked && (
        <View style={rfStyles.spoofOverlay}>
          <Feather name="map-pin" size={48} color={Colors.error} />
          <Text style={rfStyles.spoofText} numberOfLines={3} adjustsFontSizeToFit>{locationMessage || 'Activa el GPS para poder registrar tu asistencia.'}</Text>
          {locationNeedsSettings && (
            <TouchableOpacity style={rfStyles.spoofRetryBtn} onPress={openLocationSettings}>
              <Text style={rfStyles.spoofRetryText} numberOfLines={1} adjustsFontSizeToFit>Abrir Configuración</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity style={[rfStyles.spoofRetryBtn, locationNeedsSettings && rfStyles.locationBackBtn]} onPress={() => navigation.goBack()}>
            <Text style={rfStyles.spoofRetryText} numberOfLines={1} adjustsFontSizeToFit>Volver</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Camera init error overlay */}
      {cameraError && (
        <View style={rfStyles.spoofOverlay}>
          <Feather name="camera-off" size={48} color={Colors.error} />
          <Text style={rfStyles.spoofText} numberOfLines={1} adjustsFontSizeToFit>Error al iniciar la cámara. Toca para reintentar.</Text>
          <TouchableOpacity style={rfStyles.spoofRetryBtn} onPress={() => {
            setCameraError(false);
            setCameraActive(false);
            setTimeout(() => { if (isMounted.current) setCameraActive(true); }, 1500);
          }}>
            <Text style={rfStyles.spoofRetryText} numberOfLines={1} adjustsFontSizeToFit>Reintentar</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Timeout overlay */}
      {timedOut && (
        <View style={rfStyles.spoofOverlay}>
          <Feather name="clock" size={48} color={Colors.warning} />
          <Text style={rfStyles.spoofText} numberOfLines={4} adjustsFontSizeToFit>No se pudo reconocer tu rostro. Asegúrate de estar bien iluminado y mirar directo a la cámara.</Text>
          <TouchableOpacity style={rfStyles.spoofRetryBtn} onPress={retryScan}>
            <Text style={rfStyles.spoofRetryText} numberOfLines={1} adjustsFontSizeToFit>Intentar de nuevo</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Identity mismatch overlay — recognized face is not the logged-in user */}
      {identityMismatch && (
        <View style={rfStyles.spoofOverlay}>
          <Feather name="user-x" size={48} color={Colors.error} />
          <Text style={rfStyles.spoofText} numberOfLines={5} adjustsFontSizeToFit>
            {mismatchName && currentUserName.current
              ? `Rostro reconocido como ${mismatchName}, pero la sesión es de ${currentUserName.current}. Inicia sesión con tu propio usuario para registrar tu asistencia.`
              : 'Esta no es tu cuenta. Inicia sesión con tu propio usuario para registrar tu asistencia.'}
          </Text>
          <TouchableOpacity style={rfStyles.spoofRetryBtn} onPress={retryScan}>
            <Text style={rfStyles.spoofRetryText} numberOfLines={1} adjustsFontSizeToFit>Reintentar</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Spoof detected overlay */}
      {spoofDetected && (
        <View style={rfStyles.spoofOverlay}>
          <Feather name="alert-octagon" size={48} color={Colors.error} />
          <Text style={rfStyles.spoofText} numberOfLines={2} adjustsFontSizeToFit>Detección de suplantación. Por favor intenta de nuevo.</Text>
          <TouchableOpacity style={rfStyles.spoofRetryBtn} onPress={retryScan}>
            <Text style={rfStyles.spoofRetryText} numberOfLines={1} adjustsFontSizeToFit>Reintentar</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Header */}
      <SafeAreaView style={rfStyles.safeHeader} edges={['top']}>
        <View style={rfStyles.header}>
          <TouchableOpacity style={rfStyles.closeBtn} onPress={() => {
            isMounted.current = false;
            isProcessing.current = false;
            if (intervalRef.current) { clearInterval(intervalRef.current); intervalRef.current = null; }
            navigation.navigate('Dashboard');
          }}>
            <Feather name="chevron-left" size={24} color={Colors.paper} />
          </TouchableOpacity>
          <Text style={rfStyles.headerTitle} numberOfLines={1} adjustsFontSizeToFit>Face ID Solenium</Text>
          <TouchableOpacity
            style={[rfStyles.flashBtn, flashOn && rfStyles.flashBtnOn]}
            onPress={() => setFlashOn(v => !v)}
            accessibilityLabel="Flash de pantalla"
          >
            <Image
              source={flashOn ? FLASHLIGHT_ON : FLASHLIGHT_OFF}
              style={{ width: 24, height: 24 }}
              resizeMode="contain"
              tintColor={flashOn ? '#000' : Colors.paper}
            />
          </TouchableOpacity>
        </View>
      </SafeAreaView>

      {/* Instruction */}
      <Text style={rfStyles.instruction} numberOfLines={1} adjustsFontSizeToFit>
        Mira fijamente a la cámara
      </Text>
      <Text style={rfStyles.instructionSub} numberOfLines={1} adjustsFontSizeToFit>
        Muévete levemente si no te reconoce
      </Text>

      {/* Scan ring */}
      <View style={rfStyles.scannerContainer}>
        <View style={rfStyles.scanCircle}>
          <View style={rfStyles.trackingDots}>
            <View style={[rfStyles.dot, { top: '35%', left: '45%' }]} />
            <View style={[rfStyles.dot, { top: '35%', right: '45%' }]} />
            <View style={[rfStyles.dot, { top: '50%', left: '48%' }]} />
            <View style={[rfStyles.dot, { bottom: '30%', left: '40%' }]} />
            <View style={[rfStyles.dot, { bottom: '30%', right: '40%' }]} />
          </View>
        </View>
      </View>

      {/* Footer */}
      <SafeAreaView style={rfStyles.safeFooter} edges={['bottom']}>
        <View style={rfStyles.scanningStatus}>
          <View style={rfStyles.statusDot} />
          <Text style={rfStyles.statusText} numberOfLines={1} adjustsFontSizeToFit>Escaneando biometría...</Text>
        </View>
        {secondsLeft > 0 ? (
          <View style={rfStyles.countdownBox}>
            <Text style={rfStyles.countdownNumber} numberOfLines={1} adjustsFontSizeToFit>{secondsLeft}</Text>
            <Text style={rfStyles.countdownLabel} numberOfLines={1} adjustsFontSizeToFit>segundos restantes</Text>
          </View>
        ) : (
          <Text style={rfStyles.countdownLabel} numberOfLines={1} adjustsFontSizeToFit>Finalizando intento...</Text>
        )}
      </SafeAreaView>
    </View>
  );
}

const rfStyles = StyleSheet.create({
  darkContainer: { flex: 1, backgroundColor: '#000' },
  overlay: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.5)' },
  // No zIndex: source order alone places this above the camera + dark overlay but
  // below the later-declared instructions/scan ring/footer and the header (zIndex
  // 10), so guidance stays visible and the toggle button stays tappable. Translucent
  // white so the user can still faintly see their face to align while it lights them.
  flashOverlay: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(255,255,255,0.85)' },
  flashBtn: {
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center', justifyContent: 'center',
  },
  flashBtnOn: { backgroundColor: Colors.paper },
  safeHeader: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 10 },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: Spacing.ph, paddingTop: Spacing.md,
  },
  closeBtn: {
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center', justifyContent: 'center',
  },
  headerTitle: { fontSize: 18, fontWeight: '700', color: Colors.paper },
  instruction: {
    position: 'absolute', top: '20%', left: 0, right: 0,
    fontSize: 22, fontWeight: '800', color: Colors.paper,
    textAlign: 'center',
  },
  instructionSub: {
    position: 'absolute', top: '24%', left: 0, right: 0,
    fontSize: 13, fontWeight: '400', color: 'rgba(255,255,255,0.6)',
    textAlign: 'center',
  },
  scannerContainer: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  scanCircle: {
    width: SCREEN_W * 0.7, height: SCREEN_W * 0.7,
    borderRadius: (SCREEN_W * 0.7) / 2,
    borderWidth: 4, borderColor: 'rgba(255,255,255,0.3)',
    alignItems: 'center', justifyContent: 'center',
  },
  trackingDots: { width: '60%', height: '60%', position: 'relative' },
  dot: {
    position: 'absolute', width: 6, height: 6, borderRadius: 3,
    // brandSky sobre la cámara: el navy se pierde en el fondo oscuro
    backgroundColor: Colors.brandSky,
    shadowColor: Colors.brandSky, shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.8, shadowRadius: 10, elevation: 10,
  },
  safeFooter: { position: 'absolute', bottom: 0, left: 0, right: 0, paddingHorizontal: Spacing.ph, paddingBottom: Spacing.xxl },
  scanningStatus: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  statusDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: Colors.brandSky, marginRight: Spacing.sm },
  statusText: { color: Colors.paper, fontSize: 15, fontWeight: '600' },
  countdownBox: { alignItems: 'center', marginTop: Spacing.md },
  countdownNumber: { color: Colors.paper, fontSize: 64, fontWeight: '900', textAlign: 'center', lineHeight: 68 },
  countdownLabel: { color: 'rgba(255,255,255,0.85)', fontSize: 16, fontWeight: '600', textAlign: 'center', marginTop: Spacing.xs },
  spoofOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.85)',
    alignItems: 'center', justifyContent: 'center',
    padding: Spacing.xl, zIndex: 20,
  },
  spoofText: {
    color: Colors.paper, fontSize: 16, fontWeight: '600',
    textAlign: 'center', marginVertical: Spacing.lg,
    paddingHorizontal: Spacing.xl, alignSelf: 'stretch',
  },
  spoofRetryBtn: {
    backgroundColor: Colors.error, borderRadius: Radii.full,
    paddingHorizontal: Spacing.ph, paddingVertical: Spacing.md,
  },
  locationBackBtn: { marginTop: Spacing.md },
  spoofRetryText: { color: Colors.paper, fontSize: 15, fontWeight: '700' },
});
