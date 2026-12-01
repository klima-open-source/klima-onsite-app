export interface Persona {
  id: number;
  nombre: string;
  cedula: string;
  rol: string | null;
  embedding: Float32Array;
  embedding_norm: number;
  foto_frente: string | null;
  created_at: string;
  consent_accepted_at: string | null;
  consent_version: string | null;
}

export interface Proyecto {
  id: number;
  remote_id: string | null;
  nombre: string;
  latitud: number | null;
  longitud: number | null;
  radio_metros: number | null;
  // Discriminador de lugar: la misma tabla `proyectos` guarda proyectos y sedes.
  tipo_lugar: 'proyecto' | 'sede';
  created_at: string;
}

export interface RegistroAsistencia {
  id: number;
  persona_id: number;
  proyecto_id: number;
  tipo: 'Entrada' | 'Salida';
  fecha: string;
  hora: string;
  // Clock anchor for the backend cross-check: the monotonic clock (tamper-proof,
  // ms since boot) + reboot counter. Null on iOS / old rows. (The wall clock is
  // carried by `date`; the raw-epoch wall_ms column is dormant — no longer stored.)
  elapsed_ms: number | null;
  boot_count: number | null;
  // Tamper flag: "automatic time" off (clock set by hand). The verdict itself is
  // the backend's job.
  auto_time_off: boolean;
  nombre_snapshot: string | null;
  cedula_snapshot: string | null;
  latitud: number | null;
  longitud: number | null;
  enviado: boolean;
  foto_path: string | null;
  // Comentario opcional capturado tras validar la identidad (máx. 500 caracteres)
  observacion: string | null;
  // Snapshot del lugar contra el que se capturó el registro, congelado al
  // insertarlo (no al publicarlo): un registro offline debe saber si viaja como
  // proyecto o como sede aunque el lugar cambie o desaparezca antes del envío.
  lugar_tipo_snapshot: 'proyecto' | 'sede' | null;
  lugar_remote_id_snapshot: string | null;
}

export interface RecognitionResult {
  persona: Persona | null;
  similarity: number;
  matched: boolean;
}

export interface FaceDetectionResult {
  boundingBox: { x: number; y: number; width: number; height: number };
  confidence: number;
  isReal: boolean;
  livenessScore: number;
}

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FaceLandmarks {
  rightEye: [number, number];
  leftEye: [number, number];
  nose: [number, number];
  mouth: [number, number];
}

export interface FaceDetection {
  bbox: BoundingBox;
  landmarks: FaceLandmarks | null;
}
