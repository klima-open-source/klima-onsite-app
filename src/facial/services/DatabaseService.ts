import { open, type DB, type Scalar } from '@op-engineering/op-sqlite';
import type { Persona, Proyecto, RegistroAsistencia } from '../types';

const DB_NAME = 'zentrack.db';

const CREATE_TABLES = [
  'PRAGMA journal_mode=WAL',
  `CREATE TABLE IF NOT EXISTS personas (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre         TEXT NOT NULL,
    cedula         TEXT NOT NULL UNIQUE,
    rol            TEXT,
    embedding      BLOB NOT NULL,
    embedding_norm REAL NOT NULL,
    foto_frente    TEXT,
    created_at     TEXT DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS proyectos (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    remote_id    TEXT,
    nombre       TEXT NOT NULL,
    latitud      REAL,
    longitud     REAL,
    radio_metros REAL,
    tipo_lugar   TEXT NOT NULL DEFAULT 'proyecto',
    created_at   TEXT DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS registros_asistencia (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    persona_id      INTEGER REFERENCES personas(id),
    -- Puede apuntar a un proyecto O a una sede; el tipo vive en proyectos.tipo_lugar.
    proyecto_id     INTEGER REFERENCES proyectos(id),
    tipo            TEXT NOT NULL CHECK(tipo IN ('Entrada','Salida')),
    fecha           TEXT NOT NULL,
    hora            TEXT NOT NULL,
    nombre_snapshot TEXT,
    cedula_snapshot TEXT,
    latitud         REAL,
    longitud        REAL,
    lugar_tipo_snapshot TEXT,
    lugar_remote_id_snapshot TEXT
  )`,
  // Per-pose face templates: each enrolled photo keeps its own embedding instead
  // of being averaged away into one centroid. Matching takes the max similarity
  // over all of a persona's templates, so off-angle captures stay recognizable.
  `CREATE TABLE IF NOT EXISTS persona_embeddings (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    persona_id INTEGER NOT NULL REFERENCES personas(id),
    embedding  BLOB NOT NULL,
    created_at TEXT DEFAULT (datetime('now'))
  )`,
  'CREATE INDEX IF NOT EXISTS idx_persona_embeddings_persona ON persona_embeddings(persona_id)',
  'CREATE UNIQUE INDEX IF NOT EXISTS idx_personas_cedula ON personas(cedula)',
  'CREATE INDEX IF NOT EXISTS idx_registros_fecha ON registros_asistencia(fecha)',
  'CREATE INDEX IF NOT EXISTS idx_registros_proyecto ON registros_asistencia(proyecto_id)',
  'CREATE INDEX IF NOT EXISTS idx_registros_persona ON registros_asistencia(persona_id)',
  // OJO: el índice único idx_proyectos_tipo_remote NO va aquí. CREATE_TABLES corre
  // ANTES de las migraciones y en una base v16 la columna tipo_lugar todavía no
  // existe: crearlo aquí reventaría el arranque en upgrades. Lo crea la v17 (que
  // también corre en bases frescas, así que ambos caminos terminan idénticos).
];

class DatabaseService {
  private db: DB | null = null;

  async initialize(): Promise<void> {
    if (this.db) return;
    this.db = open({ name: DB_NAME });
    try {
      for (const sql of CREATE_TABLES) {
        this.db.executeSync(sql);
      }
      this.runMigrations();
      this.seedInitialData();
    } catch (err) {
      // A half-initialised handle must not look initialised: close it so a retry runs everything again.
      try {
        this.db?.close();
      } catch {
        // Nothing more to do with a handle that will not close.
      }
      this.db = null;
      throw err;
    }
  }

  private runMigrations(): void {
    const db = this.getDb();
    const version = (db.executeSync('PRAGMA user_version').rows?.[0] as { user_version: number })?.user_version ?? 0;

    if (version < 1) {
      // v1: add enviado column + clear legacy test data
      try {
        db.executeSync(
          'ALTER TABLE registros_asistencia ADD COLUMN enviado INTEGER NOT NULL DEFAULT 0'
        );
      } catch {
        // Column already exists
      }
      db.executeSync('DELETE FROM registros_asistencia');
      db.executeSync('PRAGMA user_version = 1');
    }

    if (version < 2) {
      // v2: add remote_id to proyectos for backend sync
      try {
        db.executeSync('ALTER TABLE proyectos ADD COLUMN remote_id TEXT');
      } catch {
        // Column already exists
      }
      db.executeSync('PRAGMA user_version = 2');
    }

    if (version < 3) {
      // v3: invalidate Int8 embeddings — re-register required for Float32 storage
      db.executeSync('UPDATE personas SET embedding = ?, embedding_norm = 0', [new ArrayBuffer(512 * 4)]);
      db.executeSync('PRAGMA user_version = 3');
    }

    if (version < 4) {
      // v4: wipe all personas + registros — Float32 re-register required
      db.executeSync('DELETE FROM registros_asistencia');
      db.executeSync('DELETE FROM personas');
      db.executeSync('PRAGMA user_version = 4');
    }

    if (version < 5) {
      // v5: wipe all personas + registros — landmark-aligned embeddings incompatible with unaligned
      db.executeSync('DELETE FROM registros_asistencia');
      db.executeSync('DELETE FROM personas');
      db.executeSync('PRAGMA user_version = 5');
    }

    if (version < 6) {
      // v6: wipe all personas — registration pose set changed (phone angle poses replace up/down)
      db.executeSync('DELETE FROM registros_asistencia');
      db.executeSync('DELETE FROM personas');
      db.executeSync('PRAGMA user_version = 6');
    }

    if (version < 7) {
      // v7: add foto_path column for storing local check-in/out photo path
      try {
        db.executeSync('ALTER TABLE registros_asistencia ADD COLUMN foto_path TEXT');
      } catch {
        // Column already exists
      }
      db.executeSync('PRAGMA user_version = 7');
    }

    if (version < 8) {
      // v8: add consent audit columns — timestamp + policy version per persona
      try {
        db.executeSync('ALTER TABLE personas ADD COLUMN consent_accepted_at TEXT');
      } catch { /* already exists */ }
      try {
        db.executeSync('ALTER TABLE personas ADD COLUMN consent_version TEXT');
      } catch { /* already exists */ }
      db.executeSync('PRAGMA user_version = 8');
    }

    if (version < 9) {
      // v9: wipe all personas + registros — embeddings now come from a 3-point
      // (eyes+nose) least-squares alignment. Old centroids were built with the
      // prior eyes-only alignment and live in a different space, so everyone must
      // re-enroll. Stale registered IDs in AsyncStorage are filtered out by
      // SwitchAccount (it lists only personas still present in the DB).
      db.executeSync('DELETE FROM registros_asistencia');
      db.executeSync('DELETE FROM personas');
      db.executeSync('PRAGMA user_version = 9');
    }

    if (version < 10) {
      // v10: embeddings now flip-augmented + stored as per-pose templates
      // (multi-template gallery). Old single centroids are incompatible — wipe
      // personas, their templates, and registros so everyone re-enrolls.
      db.executeSync('DELETE FROM registros_asistencia');
      db.executeSync('DELETE FROM persona_embeddings');
      db.executeSync('DELETE FROM personas');
      db.executeSync('PRAGMA user_version = 10');
    }

    if (version < 11) {
      // v11: recognition model swapped MobileFaceNet → ResNet50 (w600k_r50).
      // Embeddings live in a different space — wipe so everyone re-enrolls.
      db.executeSync('DELETE FROM registros_asistencia');
      db.executeSync('DELETE FROM persona_embeddings');
      db.executeSync('DELETE FROM personas');
      db.executeSync('PRAGMA user_version = 11');
    }

    if (version < 12) {
      // v12: face crops now pass through CLAHE luminance normalization before the
      // model (equalizeLuminance in getCropNormalized). Old embeddings were built
      // from un-equalized crops and live in a different space — wipe so everyone
      // re-enrolls under the new lighting-normalized pipeline.
      db.executeSync('DELETE FROM registros_asistencia');
      db.executeSync('DELETE FROM persona_embeddings');
      db.executeSync('DELETE FROM personas');
      db.executeSync('PRAGMA user_version = 12');
    }

    if (version < 13) {
      // v13: face alignment now uses a 4-point fit (eyes + nose + mouth) instead
      // of 3-point (eyes + nose). The added mouth correspondence changes the warp,
      // so crops — and the embeddings built from them — live in a different space.
      // Wipe so everyone re-enrolls under the new alignment.
      db.executeSync('DELETE FROM registros_asistencia');
      db.executeSync('DELETE FROM persona_embeddings');
      db.executeSync('DELETE FROM personas');
      db.executeSync('PRAGMA user_version = 13');
    }

    if (version < 14) {
      // v14: tamper-integrity columns for the attendance clock. Of the six added
      // here, three (mocked, clock_suspect, wall_ms) were later dropped — see v15.
      // Still used: auto_time_off = "automatic date & time" disabled (clock set by
      // hand); elapsed_ms = monotonic clock (ms since boot, tamper-proof);
      // boot_count = reboot counter (so the backend knows when elapsed_ms reset).
      // The backend compares the elapsed delta vs the date delta across the
      // Entrada/Salida pair to verify the real duration. Additive + nullable, NO
      // wipe (embeddings unaffected).
      const addCols = [
        'ALTER TABLE registros_asistencia ADD COLUMN mocked INTEGER NOT NULL DEFAULT 0',
        'ALTER TABLE registros_asistencia ADD COLUMN auto_time_off INTEGER NOT NULL DEFAULT 0',
        'ALTER TABLE registros_asistencia ADD COLUMN clock_suspect INTEGER NOT NULL DEFAULT 0',
        'ALTER TABLE registros_asistencia ADD COLUMN wall_ms REAL',
        'ALTER TABLE registros_asistencia ADD COLUMN elapsed_ms REAL',
        'ALTER TABLE registros_asistencia ADD COLUMN boot_count INTEGER',
      ];
      for (const sql of addCols) {
        try {
          db.executeSync(sql);
        } catch {
          // Column already exists
        }
      }
      db.executeSync('PRAGMA user_version = 14');
    }

    if (version < 15) {
      // v15: drop the three v14 columns that are no longer written/read/sent —
      // mocked (fake-GPS, GPS dropped from the time verdict), wall_ms (the wall
      // clock is carried by `date`), clock_suspect (the verdict is now the
      // backend's job). DROP COLUMN needs SQLite ≥ 3.35; the try/catch leaves the
      // column dormant on older engines (harmless — nothing references it).
      const dropCols = [
        'ALTER TABLE registros_asistencia DROP COLUMN mocked',
        'ALTER TABLE registros_asistencia DROP COLUMN wall_ms',
        'ALTER TABLE registros_asistencia DROP COLUMN clock_suspect',
      ];
      for (const sql of dropCols) {
        try {
          db.executeSync(sql);
        } catch {
          // Column absent (fresh schema) or SQLite < 3.35 — leave dormant.
        }
      }
      db.executeSync('PRAGMA user_version = 15');
    }

    if (version < 16) {
      // v16: observación opcional del check-in — el comentario que el usuario
      // escribe tras validar su identidad, revisado por el supervisor del turno.
      // Migración NO destructiva: no cambia el método de identificación, así que
      // personas, embeddings y registros existentes se conservan; las filas
      // previas quedan con observacion = NULL.
      try {
        db.executeSync('ALTER TABLE registros_asistencia ADD COLUMN observacion TEXT');
      } catch {
        // Columna ya presente (esquema fresco re-creado) — ignorar.
      }
      db.executeSync('PRAGMA user_version = 16');
    }

    if (version < 17) {
      // v17: check-in facial contra SEDES reutilizando la tabla `proyectos` con
      // la columna discriminadora `tipo_lugar` ('proyecto' | 'sede') — no se crea
      // tabla nueva. Migración NO destructiva: NO toca personas, embeddings ni
      // registros existentes; solo agrega columnas, deduplica lugares remotos y
      // rellena el snapshot de los registros que siguen pendientes de envío.
      const addCols = [
        "ALTER TABLE proyectos ADD COLUMN tipo_lugar TEXT NOT NULL DEFAULT 'proyecto'",
        'ALTER TABLE registros_asistencia ADD COLUMN lugar_tipo_snapshot TEXT',
        'ALTER TABLE registros_asistencia ADD COLUMN lugar_remote_id_snapshot TEXT',
      ];
      for (const sql of addCols) {
        try {
          db.executeSync(sql);
        } catch {
          // Columna ya presente (esquema fresco re-creado) — ignorar.
        }
      }

      // Deduplicación: versiones previas no tenían índice único por
      // (tipo_lugar, remote_id). Si hay repetidos se conserva el id MÍNIMO (el
      // más antiguo), se repuntan sus registros y se borran los sobrantes. Los
      // lugares locales (remote_id NULL) NO se tocan: el UNIQUE de SQLite admite
      // múltiples NULL y agruparlos borraría proyectos locales legítimos.
      const duplicados = db.executeSync(
        `SELECT tipo_lugar, remote_id, MIN(id) AS keep_id
           FROM proyectos
          WHERE remote_id IS NOT NULL
          GROUP BY tipo_lugar, remote_id
         HAVING COUNT(*) > 1`
      );
      for (const row of duplicados.rows ?? []) {
        const grupo = row as { tipo_lugar: string; remote_id: string; keep_id: number };
        const sobrantes = db.executeSync(
          'SELECT id FROM proyectos WHERE tipo_lugar = ? AND remote_id = ? AND id != ?',
          [grupo.tipo_lugar, grupo.remote_id, grupo.keep_id]
        );
        const ids = (sobrantes.rows ?? []).map(r => (r as { id: number }).id);
        if (ids.length === 0) continue;
        const placeholders = ids.map(() => '?').join(', ');
        db.executeSync(
          `UPDATE registros_asistencia SET proyecto_id = ? WHERE proyecto_id IN (${placeholders})`,
          [grupo.keep_id, ...ids]
        );
        db.executeSync(`DELETE FROM proyectos WHERE id IN (${placeholders})`, ids);
      }

      db.executeSync(
        'CREATE UNIQUE INDEX IF NOT EXISTS idx_proyectos_tipo_remote ON proyectos(tipo_lugar, remote_id)'
      );

      // Backfill de registros offline capturados antes de la migración: quedaron
      // con snapshot NULL y sin él el publish no sabría contra qué lugar
      // publicarse. Los enviados no lo necesitan (viajan con las columnas ya
      // limpiadas). Pre-v17 todo apuntaba a proyectos: no hay sedes previas.
      db.executeSync(
        `UPDATE registros_asistencia
            SET lugar_tipo_snapshot = 'proyecto',
                lugar_remote_id_snapshot = (
                  SELECT remote_id FROM proyectos WHERE proyectos.id = registros_asistencia.proyecto_id
                )
          WHERE enviado = 0 AND lugar_tipo_snapshot IS NULL`
      );

      db.executeSync('PRAGMA user_version = 17');
    }
  }

  private seedInitialData(): void {
    try {
      const result = this.getDb().executeSync('SELECT COUNT(*) as count FROM proyectos');
      const count = (result.rows?.[0] as { count: number } | undefined)?.count ?? 0;
      if (count === 0) {
        this.getDb().executeSync(
          'INSERT INTO proyectos (nombre) VALUES (?)',
          ['Zentrack Colaboratec']
        );
      }
    } catch {
      // Seed data failure is non-fatal; user can create projects manually
    }
  }

  private getDb(): DB {
    if (!this.db) throw new Error('Base de datos no inicializada');
    return this.db;
  }

  getAllPersonas(): Persona[] {
    const result = this.getDb().executeSync('SELECT * FROM personas ORDER BY nombre ASC');
    return (result.rows ?? []).map(row => this.rowToPersona(row as Record<string, unknown>));
  }

  getPersonaById(id: number): Persona | null {
    const result = this.getDb().executeSync('SELECT * FROM personas WHERE id = ?', [id]);
    const row = result.rows?.[0] as Record<string, unknown> | undefined;
    return row ? this.rowToPersona(row) : null;
  }

  cedulaExists(cedula: string, excludeId?: number): boolean {
    const sql = excludeId
      ? 'SELECT 1 FROM personas WHERE cedula = ? AND id != ?'
      : 'SELECT 1 FROM personas WHERE cedula = ?';
    const params = excludeId ? [cedula, excludeId] : [cedula];
    const result = this.getDb().executeSync(sql, params);
    return (result.rows?.length ?? 0) > 0;
  }

  insertPersona(data: { nombre: string; cedula: string; rol: string | null }): number {
    const result = this.getDb().executeSync(
      'INSERT INTO personas (nombre, cedula, rol, embedding, embedding_norm) VALUES (?, ?, ?, ?, ?)',
      [data.nombre, data.cedula, data.rol ?? null, new ArrayBuffer(512 * 4), 0]
    );
    return result.insertId ?? 0;
  }

  /**
   * Corrige nombre/cédula de una persona. Los registros aún no publicados
   * (enviado = 0) reciben los datos nuevos: suelen estar atascados justo porque
   * el backend rechazó la cédula mal digitada. Los ya enviados no se tocan (su
   * snapshot ya se borró y el backend conserva lo que recibió).
   */
  updatePersonaIdentity(id: number, data: { nombre: string; cedula: string }): void {
    const db = this.getDb();
    db.executeSync('BEGIN');
    try {
      db.executeSync('UPDATE personas SET nombre = ?, cedula = ? WHERE id = ?', [data.nombre, data.cedula, id]);
      db.executeSync(
        'UPDATE registros_asistencia SET nombre_snapshot = ?, cedula_snapshot = ? WHERE persona_id = ? AND enviado = 0',
        [data.nombre, data.cedula, id]
      );
      db.executeSync('COMMIT');
    } catch (e) {
      db.executeSync('ROLLBACK');
      throw e;
    }
  }

  updatePersonaEmbedding(id: number, embedding: Float32Array, norm: number, fotoFrente: string): void {
    this.getDb().executeSync(
      'UPDATE personas SET embedding = ?, embedding_norm = ?, foto_frente = ? WHERE id = ?',
      [this.toArrayBuffer(embedding), norm, fotoFrente, id]
    );
  }

  deletePersona(id: number): void {
    // Drop attendance first — no ON DELETE CASCADE. Leaving these rows tied to a
    // dead persona_id made the new profile look like a "fresh" day while the
    // backend still had that cédula's in/out pair.
    this.getDb().executeSync('DELETE FROM registros_asistencia WHERE persona_id = ?', [id]);
    this.getDb().executeSync('DELETE FROM persona_embeddings WHERE persona_id = ?', [id]);
    this.getDb().executeSync('DELETE FROM personas WHERE id = ?', [id]);
  }

  deleteDemoData(cedula: string, remoteIds: string[]): void {
    const db = this.getDb();
    const personaRow = db.executeSync(
      'SELECT id FROM personas WHERE cedula = ? LIMIT 1',
      [cedula]
    ).rows?.[0] as { id: number } | undefined;
    if (personaRow) {
      db.executeSync('DELETE FROM registros_asistencia WHERE persona_id = ?', [personaRow.id]);
      db.executeSync('DELETE FROM persona_embeddings WHERE persona_id = ?', [personaRow.id]);
      db.executeSync('DELETE FROM personas WHERE id = ?', [personaRow.id]);
    }
    if (remoteIds.length > 0) {
      const placeholders = remoteIds.map(() => '?').join(', ');
      db.executeSync(`DELETE FROM proyectos WHERE remote_id IN (${placeholders})`, remoteIds);
    }
  }

  // Store one unit-normalized per-pose template for a persona.
  insertPersonaTemplate(personaId: number, embedding: Float32Array): void {
    this.getDb().executeSync(
      'INSERT INTO persona_embeddings (persona_id, embedding) VALUES (?, ?)',
      [personaId, this.toArrayBuffer(embedding)]
    );
  }

  // Count stored per-pose templates for one person (used to cap window learning).
  countPersonaTemplates(personaId: number): number {
    const r = this.getDb().executeSync(
      'SELECT COUNT(*) AS n FROM persona_embeddings WHERE persona_id = ?',
      [personaId]
    );
    return ((r.rows?.[0] as { n: number })?.n) ?? 0;
  }

  getAllPersonasWithEmbeddings(): Array<{ id: number; embedding: Float32Array; norm: number; templates: Float32Array[]; persona: Persona }> {
    const result = this.getDb().executeSync('SELECT * FROM personas WHERE embedding_norm > 0');

    // Fetch every template once and bucket by persona to avoid N+1 queries.
    const templateRows = this.getDb().executeSync('SELECT persona_id, embedding FROM persona_embeddings');
    const templatesByPersona = new Map<number, Float32Array[]>();
    for (const row of templateRows.rows ?? []) {
      const r = row as Record<string, unknown>;
      const pid = r.persona_id as number;
      const list = templatesByPersona.get(pid) ?? [];
      list.push(this.blobToFloat32Array(r.embedding));
      templatesByPersona.set(pid, list);
    }

    return (result.rows ?? []).map(row => {
      const r = row as Record<string, unknown>;
      const id = r.id as number;
      return {
        id,
        embedding: this.blobToFloat32Array(r.embedding),
        norm: r.embedding_norm as number,
        templates: templatesByPersona.get(id) ?? [],
        persona: this.rowToPersona(r),
      };
    });
  }

  updatePersonaConsent(id: number, acceptedAt: string, version: string): void {
    this.getDb().executeSync(
      'UPDATE personas SET consent_accepted_at = ?, consent_version = ? WHERE id = ?',
      [acceptedAt, version, id]
    );
  }

  private rowToPersona(row: Record<string, unknown>): Persona {
    return {
      id: row.id as number,
      nombre: row.nombre as string,
      cedula: row.cedula as string,
      rol: row.rol as string | null,
      embedding: this.blobToFloat32Array(row.embedding),
      embedding_norm: row.embedding_norm as number,
      foto_frente: row.foto_frente as string | null,
      created_at: row.created_at as string,
      consent_accepted_at: (row.consent_accepted_at as string | null) ?? null,
      consent_version: (row.consent_version as string | null) ?? null,
    };
  }

  getAllProyectos(): Proyecto[] {
    return this.getUbicaciones('proyecto');
  }

  getUbicaciones(tipo: 'proyecto' | 'sede'): Proyecto[] {
    const result = this.getDb().executeSync(
      'SELECT * FROM proyectos WHERE tipo_lugar = ? ORDER BY created_at ASC',
      [tipo]
    );
    return (result.rows ?? []).map(row => {
      const r = row as Record<string, unknown>;
      return this.rowToProyecto(r);
    });
  }

  // Sin scope a propósito: debe poder resolver tanto un proyecto como una sede
  // (el publish y las pantallas de check-in lo usan con el id seleccionado).
  getProyectoById(id: number): Proyecto | null {
    const result = this.getDb().executeSync('SELECT * FROM proyectos WHERE id = ?', [id]);
    const row = result.rows?.[0] as Record<string, unknown> | undefined;
    return row ? this.rowToProyecto(row) : null;
  }

  insertRegistro(data: {
    persona_id: number;
    proyecto_id: number;
    tipo: 'Entrada' | 'Salida';
    fecha: string;
    hora: string;
    elapsed_ms?: number | null;
    boot_count?: number | null;
    auto_time_off?: boolean;
    nombre_snapshot: string;
    cedula_snapshot: string;
    latitud?: number | null;
    longitud?: number | null;
    foto_path?: string | null;
    observacion?: string | null;
  }): number {
    const existing = this.getDb().executeSync(
      'SELECT id FROM registros_asistencia WHERE persona_id = ? AND fecha = ? AND tipo = ? LIMIT 1',
      [data.persona_id, data.fecha, data.tipo]
    );
    if (existing.rows && existing.rows.length > 0) {
      return (existing.rows[0] as { id: number }).id;
    }
    // El snapshot del lugar se congela A PROPÓSITO al capturar, no al publicar:
    // un registro capturado offline puede sincronizarse cuando el lugar ya cambió
    // o fue eliminado, y aun así debe saber si viaja como project_id o branch_id.
    // NO simplificar re-resolviéndolo en doPublishPendingRegistros.
    const lugar = this.getDb().executeSync(
      'SELECT tipo_lugar, remote_id FROM proyectos WHERE id = ?',
      [data.proyecto_id]
    ).rows?.[0] as { tipo_lugar: string | null; remote_id: string | null } | undefined;
    const lugarTipo: 'proyecto' | 'sede' = lugar?.tipo_lugar === 'sede' ? 'sede' : 'proyecto';
    const lugarRemoteId = lugar?.remote_id ?? null;
    const result = this.getDb().executeSync(
      `INSERT INTO registros_asistencia
        (persona_id, proyecto_id, tipo, fecha, hora, elapsed_ms, boot_count,
         auto_time_off,
         nombre_snapshot, cedula_snapshot, latitud, longitud, foto_path, observacion,
         lugar_tipo_snapshot, lugar_remote_id_snapshot)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        data.persona_id, data.proyecto_id, data.tipo,
        data.fecha, data.hora,
        data.elapsed_ms ?? null, data.boot_count ?? null,
        data.auto_time_off ? 1 : 0,
        data.nombre_snapshot, data.cedula_snapshot,
        data.latitud ?? null, data.longitud ?? null,
        data.foto_path ?? null,
        data.observacion ?? null,
        lugarTipo,
        lugarRemoteId,
      ]
    );
    return result.insertId ?? 0;
  }

  updateRegistroFotoPath(id: number, fotoPath: string): void {
    this.getDb().executeSync(
      'UPDATE registros_asistencia SET foto_path = ? WHERE id = ?',
      [fotoPath, id]
    );
  }

  deleteRegistro(id: number): void {
    this.getDb().executeSync('DELETE FROM registros_asistencia WHERE id = ?', [id]);
  }

  clearAllRegistros(): void {
    this.getDb().executeSync('DELETE FROM registros_asistencia');
  }

  getRegistros(filters: {
    persona_id?: number;
    proyecto_id?: number;
    fecha_inicio?: string;
    fecha_fin?: string;
    tipo?: 'Entrada' | 'Salida';
  }): RegistroAsistencia[] {
    const conditions: string[] = [];
    const params: Scalar[] = [];

    if (filters.persona_id !== undefined) {
      conditions.push('persona_id = ?');
      params.push(filters.persona_id);
    }
    if (filters.proyecto_id !== undefined) {
      conditions.push('proyecto_id = ?');
      params.push(filters.proyecto_id);
    }
    if (filters.fecha_inicio) {
      conditions.push('fecha >= ?');
      params.push(filters.fecha_inicio);
    }
    if (filters.fecha_fin) {
      conditions.push('fecha <= ?');
      params.push(filters.fecha_fin);
    }
    if (filters.tipo) {
      conditions.push('tipo = ?');
      params.push(filters.tipo);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const result = this.getDb().executeSync(
      `SELECT * FROM registros_asistencia ${where} ORDER BY fecha DESC, hora DESC`,
      params
    );

    return (result.rows ?? []).map(row => {
      const r = row as Record<string, unknown>;
      return {
        id: r.id as number,
        persona_id: r.persona_id as number,
        proyecto_id: r.proyecto_id as number,
        tipo: r.tipo as 'Entrada' | 'Salida',
        fecha: r.fecha as string,
        hora: r.hora as string,
        elapsed_ms: (r.elapsed_ms as number | null) ?? null,
        boot_count: (r.boot_count as number | null) ?? null,
        auto_time_off: (r.auto_time_off as number) === 1,
        nombre_snapshot: r.nombre_snapshot as string | null,
        cedula_snapshot: r.cedula_snapshot as string | null,
        latitud: r.latitud as number | null,
        longitud: r.longitud as number | null,
        enviado: (r.enviado as number) === 1,
        foto_path: (r.foto_path as string | null) ?? null,
        observacion: (r.observacion as string | null) ?? null,
        lugar_tipo_snapshot: (r.lugar_tipo_snapshot as 'proyecto' | 'sede' | null) ?? null,
        lugar_remote_id_snapshot: (r.lugar_remote_id_snapshot as string | null) ?? null,
      };
    });
  }

  private blobToFloat32Array(value: unknown): Float32Array {
    if (value instanceof Float32Array) {
      const copy = new Float32Array(value.length);
      copy.set(value);
      return copy;
    }
    if (ArrayBuffer.isView(value)) {
      const buf = value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength);
      return new Float32Array(buf);
    }
    if (value instanceof ArrayBuffer) {
      return new Float32Array(value.slice(0));
    }
    return new Float32Array(0);
  }

  private toArrayBuffer(value: ArrayBufferView): ArrayBuffer {
    const copy = new Uint8Array(value.byteLength);
    copy.set(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
    return copy.buffer;
  }

  deleteLocalOnlyUbicaciones(tipo: 'proyecto' | 'sede'): void {
    this.getDb().executeSync(
      'DELETE FROM proyectos WHERE tipo_lugar = ? AND remote_id IS NULL',
      [tipo]
    );
  }

  getUnpublishedRegistros(limit: number = 100): RegistroAsistencia[] {
    const result = this.getDb().executeSync(
      'SELECT * FROM registros_asistencia WHERE enviado = 0 ORDER BY fecha ASC, hora ASC LIMIT ?',
      [limit]
    );
    return (result.rows ?? []).map(row => {
      const r = row as Record<string, unknown>;
      return {
        id: r.id as number,
        persona_id: r.persona_id as number,
        proyecto_id: r.proyecto_id as number,
        tipo: r.tipo as 'Entrada' | 'Salida',
        fecha: r.fecha as string,
        hora: r.hora as string,
        elapsed_ms: (r.elapsed_ms as number | null) ?? null,
        boot_count: (r.boot_count as number | null) ?? null,
        auto_time_off: (r.auto_time_off as number) === 1,
        nombre_snapshot: r.nombre_snapshot as string | null,
        cedula_snapshot: r.cedula_snapshot as string | null,
        latitud: r.latitud as number | null,
        longitud: r.longitud as number | null,
        enviado: false,
        foto_path: (r.foto_path as string | null) ?? null,
        observacion: (r.observacion as string | null) ?? null,
        lugar_tipo_snapshot: (r.lugar_tipo_snapshot as 'proyecto' | 'sede' | null) ?? null,
        lugar_remote_id_snapshot: (r.lugar_remote_id_snapshot as string | null) ?? null,
      };
    });
  }

  markRegistroEnviado(id: number): void {
    this.getDb().executeSync(
      `UPDATE registros_asistencia
       SET enviado = 1, cedula_snapshot = NULL, nombre_snapshot = NULL,
           latitud = NULL, longitud = NULL, foto_path = NULL, observacion = NULL,
           lugar_tipo_snapshot = NULL, lugar_remote_id_snapshot = NULL
       WHERE id = ?`,
      [id]
    );
  }

  purgeOldSyncedRegistros(): void {
    const cutoff = new Date();
    cutoff.setMonth(cutoff.getMonth() - 1);
    const cutoffIso = cutoff.toISOString().slice(0, 10);
    this.getDb().executeSync(
      'DELETE FROM registros_asistencia WHERE enviado = 1 AND fecha < ?',
      [cutoffIso]
    );
  }

  upsertUbicacionFromBackend(
    tipo: 'proyecto' | 'sede',
    remoteId: string,
    nombre: string,
    latitud: number | null,
    longitud: number | null,
    radioMetros: number | null,
  ): void {
    const existing = this.getDb().executeSync(
      'SELECT id FROM proyectos WHERE tipo_lugar = ? AND remote_id = ?',
      [tipo, remoteId]
    );
    if ((existing.rows?.length ?? 0) > 0) {
      this.getDb().executeSync(
        'UPDATE proyectos SET nombre = ?, latitud = ?, longitud = ?, radio_metros = ? WHERE tipo_lugar = ? AND remote_id = ?',
        [nombre, latitud ?? null, longitud ?? null, radioMetros ?? null, tipo, remoteId]
      );
    } else {
      this.getDb().executeSync(
        'INSERT INTO proyectos (remote_id, nombre, latitud, longitud, radio_metros, tipo_lugar) VALUES (?, ?, ?, ?, ?, ?)',
        [remoteId, nombre, latitud ?? null, longitud ?? null, radioMetros ?? null, tipo]
      );
    }
  }

  private rowToProyecto(row: Record<string, unknown>): Proyecto {
    return {
      id: row.id as number,
      remote_id: (row.remote_id as string | null) ?? null,
      nombre: row.nombre as string,
      latitud: row.latitud as number | null,
      longitud: row.longitud as number | null,
      radio_metros: row.radio_metros as number | null,
      tipo_lugar: (row.tipo_lugar as 'proyecto' | 'sede' | null) ?? 'proyecto',
      created_at: row.created_at as string,
    };
  }
}

export const databaseService = new DatabaseService();
