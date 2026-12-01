import { loadTensorflowModel } from 'react-native-fast-tflite';
import type { TfliteModel } from 'react-native-fast-tflite';
import { InferenceSession, Tensor } from 'onnxruntime-react-native';
import RNFS from 'react-native-fs';
import { Platform } from 'react-native';
import type { BoundingBox, FaceDetection, Persona, RecognitionResult } from '../types';
import { databaseService } from './DatabaseService';
import {
  resizeRGB,
  normalizeBlazeFace,
  normalizeMobileFaceNet,
  generateBlazeFaceAnchors,
  decodeBlazeFaceDetection,
  cropFace,
  alignFace,
  flipHorizontalNHWC,
  equalizeLuminance,
} from '../utils/imageUtils';
import {
  dotProduct,
  normalizeVector,
  averageEmbeddings,
  RECOGNITION_THRESHOLD,
  LOGIN_THRESHOLD,
  RECOGNITION_MARGIN,
  shouldLearnTemplate,
} from '../utils/cosineSimilarity';

const BLAZEFACE_ANCHORS = generateBlazeFaceAnchors();
const ANTISPOOF_INPUT_SIZE = 256;
// ArcFace recognition model (ResNet50, InsightFace buffalo_l). Same 112×112 input
// and 512-d output as the old MobileFaceNet (w600k_mbf) — only the weights differ,
// so the surrounding pipeline is unchanged. Heavier + far more discriminative.
const ARCFACE_MODEL_FILE = 'w600k_r50.onnx';
const ARCFACE_MODEL_FILE_OLD = 'w600k_mbf.onnx'; // cleaned up on upgrade to reclaim space

function toArrayBuffer(value: ArrayBufferView): ArrayBuffer {
  const copy = new Uint8Array(value.byteLength);
  copy.set(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
  return copy.buffer;
}

class MLService {
  private blazeFaceModel: TfliteModel | null = null;
  private antiSpoofModel: TfliteModel | null = null;
  private arcFaceSession: InferenceSession | null = null;
  private arcFaceInputName = 'input.1';
  private modelsLoaded = false;
  private lastDetectionScore = 0;

  // Copy an APK asset to the filesystem exactly once, atomically. A plain
  // exists()-then-copy leaves a TRUNCATED file behind if the process dies
  // mid-copy (e.g. first-launch crash), and that partial is never repaired —
  // ONNX then fails with "Protobuf parsing failed". So: copy to a .tmp path,
  // rename into place (atomic on the same fs), then write a .ok sentinel. A
  // copy is only trusted when BOTH the file and its sentinel exist; otherwise
  // any leftover partial is cleared and the copy is redone. Size/version-agnostic.
  private async ensureModelAsset(assetName: string, destPath: string): Promise<void> {
    const okPath = `${destPath}.ok`;
    const [destExists, okExists] = await Promise.all([
      RNFS.exists(destPath),
      RNFS.exists(okPath),
    ]);
    if (destExists && okExists) return;

    const tmpPath = `${destPath}.tmp`;
    await Promise.all([
      RNFS.unlink(tmpPath).catch(() => {}),
      RNFS.unlink(destPath).catch(() => {}),
      RNFS.unlink(okPath).catch(() => {}),
    ]);
    await RNFS.copyFileAssets(assetName, tmpPath);
    await RNFS.moveFile(tmpPath, destPath);
    await RNFS.writeFile(okPath, '1', 'utf8');
  }

  async loadModels(): Promise<void> {
    if (this.modelsLoaded) return;

    const docDir = RNFS.DocumentDirectoryPath;

    if (Platform.OS === 'android') {
      // Copy models from APK assets to filesystem on first run — java.net.URL can't read android_asset
      const blazePath = `${docDir}/blazeface.tflite`;
      const onnxPath = `${docDir}/${ARCFACE_MODEL_FILE}`;

      await Promise.all([
        this.ensureModelAsset('blazeface.tflite', blazePath),
        this.ensureModelAsset(ARCFACE_MODEL_FILE, onnxPath),
        // antispoofing disabled — skip copy
        // Reclaim space: the old MobileFaceNet model is no longer used.
        RNFS.unlink(`${docDir}/${ARCFACE_MODEL_FILE_OLD}`).catch(() => {}),
      ]);

      this.blazeFaceModel = await loadTensorflowModel({ url: `file://${blazePath}` }, []);
      // antispoofing model disabled (skin tone bias) — not loaded
      this.antiSpoofModel = null;

      this.arcFaceSession = await InferenceSession.create(onnxPath, {
        executionProviders: ['cpu'],
      });
    } else {
      const bundlePath = RNFS.MainBundlePath;
      this.blazeFaceModel = await loadTensorflowModel({ url: `file://${bundlePath}/blazeface.tflite` }, []);
      this.antiSpoofModel = null; // disabled
      this.arcFaceSession = await InferenceSession.create(`${bundlePath}/${ARCFACE_MODEL_FILE}`, {
        executionProviders: ['cpu'],
      });
    }

    // Input node name varies by export (mbf used 'input.1'); read it from the model.
    this.arcFaceInputName = this.arcFaceSession.inputNames?.[0] ?? 'input.1';
    this.modelsLoaded = true;
  }

  isReady(): boolean {
    return this.modelsLoaded;
  }

  detectFace(
    rgbData: Uint8Array,
    frameWidth: number,
    frameHeight: number
  ): FaceDetection | null {
    if (!this.blazeFaceModel) throw new Error('Modelos no cargados');

    const resized = resizeRGB(rgbData, frameWidth, frameHeight, 128, 128);
    const normalized = normalizeBlazeFace(resized);

    const outputs = this.blazeFaceModel.runSync([toArrayBuffer(normalized)]);
    let scores: Float32Array;
    let boxes: Float32Array;

    const out0 = new Float32Array(outputs[0]);
    const out1 = new Float32Array(outputs[1]);

    if (out0.length === 896 && out1.length === 896 * 16) {
      scores = out0; boxes = out1;
    } else if (out1.length === 896 && out0.length === 896 * 16) {
      scores = out1; boxes = out0;
    } else {
      scores = out0; boxes = out1;
    }

    // Track top detection score for external logging
    let topScore = 0;
    for (let i = 0; i < 896; i++) {
      const s = 1 / (1 + Math.exp(-scores[i]));
      if (s > topScore) topScore = s;
    }
    this.lastDetectionScore = topScore;

    const detection = decodeBlazeFaceDetection(scores, boxes, BLAZEFACE_ANCHORS);
    if (detection) {
      const { bbox } = detection;
      const faceAreaPct = (bbox.width * bbox.height * 100).toFixed(1);
      const hasLandmarks = detection.landmarks !== null;
    } else {
    }
    return detection;
  }

  checkLiveness(
    croppedData: Uint8Array,
    cropWidth: number,
    cropHeight: number
  ): number {
    if (!this.antiSpoofModel) throw new Error('Modelos no cargados');

    const resized = resizeRGB(
      croppedData,
      cropWidth,
      cropHeight,
      ANTISPOOF_INPUT_SIZE,
      ANTISPOOF_INPUT_SIZE
    );
    const normalized = normalizeBlazeFace(resized);
    const outputs = this.antiSpoofModel.runSync([toArrayBuffer(normalized)]);
    const tensorsByName = new Map<string, Float32Array>();

    this.antiSpoofModel.outputs.forEach((tensor, index) => {
      tensorsByName.set(tensor.name, new Float32Array(outputs[index]));
    });

    const classPred =
      tensorsByName.get('Identity') ??
      tensorsByName.get(this.antiSpoofModel.outputs[0]?.name ?? '') ??
      new Float32Array(outputs[0]);
    const leafMask =
      tensorsByName.get('Identity_1') ??
      tensorsByName.get(this.antiSpoofModel.outputs[1]?.name ?? '') ??
      new Float32Array(outputs[1] ?? outputs[0]);

    let attackScore = 0;
    const len = Math.min(8, classPred.length, leafMask.length);
    for (let i = 0; i < len; i++) {
      attackScore += Math.abs(classPred[i]) * leafMask[i];
    }

    const livenessScore = Math.max(0, Math.min(1, 1 - attackScore));

    return livenessScore;
  }

  checkFrameLiveness(
    rgbData: Uint8Array,
    frameWidth: number,
    frameHeight: number
  ): number | null {
    const detection = this.detectFace(rgbData, frameWidth, frameHeight);
    if (!detection) return null;

    const { data: cropped, width: cw, height: ch } = cropFace(
      rgbData,
      frameWidth,
      frameHeight,
      detection.bbox
    );
    return this.checkLiveness(cropped, cw, ch);
  }

  private async runArcFace(nchw: Float32Array): Promise<Float32Array | null> {
    if (!this.arcFaceSession) throw new Error('Modelos no cargados');
    const inputTensor = new Tensor('float32', nchw, [1, 3, 112, 112]);
    const results = await this.arcFaceSession.run({ [this.arcFaceInputName]: inputTensor });
    const outputKey = Object.keys(results)[0];
    if (!outputKey || !results[outputKey]) {
      return null;
    }
    return Float32Array.from(results[outputKey].data as Float32Array);
  }

  // Test-time flip augmentation: embed the crop and its mirror, return the
  // unit-normalized average. Cancels left/right pose asymmetry → steadier score.
  private async embedWithFlip(normalized: Float32Array): Promise<Float32Array | null> {
    const [a, b] = await Promise.all([
      this.runArcFace(this.toNCHW(normalized)),
      this.runArcFace(this.toNCHW(flipHorizontalNHWC(normalized))),
    ]);
    if (!a && !b) return null;
    if (!a) return normalizeVector(b!);
    if (!b) return normalizeVector(a);
    const ua = normalizeVector(a);
    const ub = normalizeVector(b);
    const sum = new Float32Array(ua.length);
    for (let i = 0; i < ua.length; i++) sum[i] = ua[i] + ub[i];
    return normalizeVector(sum);
  }

  // Max cosine similarity of a unit query against a persona's templates
  // (per-pose embeddings) plus the averaged centroid — whichever fits best wins.
  private maxSimOverTemplates(
    queryUnit: Float32Array,
    entry: { embedding: Float32Array; templates: Float32Array[] }
  ): number {
    let best = dotProduct(queryUnit, normalizeVector(entry.embedding));
    for (const t of entry.templates) {
      const sim = dotProduct(queryUnit, normalizeVector(t));
      if (sim > best) best = sim;
    }
    return best;
  }

  private toNCHW(normalized: Float32Array): Float32Array {
    const nchw = new Float32Array(3 * 112 * 112);
    for (let h = 0; h < 112; h++) {
      for (let w = 0; w < 112; w++) {
        for (let c = 0; c < 3; c++) {
          nchw[c * 112 * 112 + h * 112 + w] = normalized[(h * 112 + w) * 3 + c];
        }
      }
    }
    return nchw;
  }

  async extractEmbedding(
    croppedData: Uint8Array,
    cropWidth: number,
    cropHeight: number
  ): Promise<Float32Array | null> {
    const resized = resizeRGB(croppedData, cropWidth, cropHeight, 112, 112);
    const normalized = normalizeMobileFaceNet(resized);
    return this.runArcFace(this.toNCHW(normalized));
  }

  // Darkens rows from `startFraction` to `endFraction` to `shadowFactor` brightness.
  private applyShadow(
    normalized: Float32Array,
    startFraction: number,
    endFraction: number,
    shadowFactor: number
  ): Float32Array {
    const out = new Float32Array(normalized);
    const rowStart = Math.floor(112 * startFraction);
    const rowEnd = Math.floor(112 * endFraction);
    for (let h = rowStart; h < rowEnd; h++) {
      for (let w = 0; w < 112; w++) {
        const i = (h * 112 + w) * 3;
        out[i]     *= shadowFactor;
        out[i + 1] *= shadowFactor;
        out[i + 2] *= shadowFactor;
      }
    }
    return out;
  }

  // Run shadow augmentation queries: normal + 2 shadow variants in parallel
  private async runShadowQueries(normalized: Float32Array): Promise<(Float32Array | null)[]> {
    return Promise.all([
      this.runArcFace(this.toNCHW(normalized)),
      this.runArcFace(this.toNCHW(this.applyShadow(normalized, 0.20, 0.45, 0.10))),
      this.runArcFace(this.toNCHW(this.applyShadow(normalized, 0.20, 0.55, 0.05))),
    ]);
  }

  // Registration: 1 embedding per photo (normal only).
  // Stored centroid stays close to bare face → reliable for helmets, normal conditions.
  async extractEmbeddingWithCapAugment(
    croppedData: Uint8Array,
    cropWidth: number,
    cropHeight: number
  ): Promise<Float32Array[]> {
    const embedding = await this.extractEmbedding(croppedData, cropWidth, cropHeight);
    return embedding ? [embedding] : [];
  }

  // Returns the query face crop as normalized NHWC for multi-query matching.
  private async getCropNormalized(
    rgbData: Uint8Array,
    frameWidth: number,
    frameHeight: number
  ): Promise<{ normalized: Float32Array; cropped: Uint8Array; cw: number; ch: number } | null> {
    const detection = this.detectFace(rgbData, frameWidth, frameHeight);
    if (!detection) return null;
    // alignFace outputs exactly 112×112 when landmarks present; falls back to cropFace otherwise
    const { data: cropped, width: cw, height: ch } = alignFace(rgbData, frameWidth, frameHeight, detection);
    const resized = cw === 112 && ch === 112
      ? new Float32Array(cropped)  // already 112×112 from alignFace — just convert type
      : resizeRGB(cropped, cw, ch, 112, 112);
    // Photometric normalization (CLAHE on luminance) before [-1,1] scaling, so an
    // office crop and a home/backlit crop land in the same lighting range → closer
    // embeddings. Same path serves enrollment + query → symmetric, no template drift.
    const equalized = equalizeLuminance(resized);
    const normalized = normalizeMobileFaceNet(equalized);
    return { normalized, cropped, cw, ch };
  }

  // Crop + align + flip-augmented unit embedding for one frame. Used both to
  // build enrollment templates and to produce a per-frame check-in query.
  async processFaceForEmbedding(
    rgbData: Uint8Array,
    frameWidth: number,
    frameHeight: number
  ): Promise<Float32Array | null> {
    const crop = await this.getCropNormalized(rgbData, frameWidth, frameHeight);
    if (!crop) return null;
    return this.embedWithFlip(crop.normalized);
  }

  // Match a unit query embedding against the gallery. Each persona's score is the
  // MAX similarity over its templates + centroid, so an off-angle pose still hits.
  matchQueryEmbedding(queryUnit: Float32Array): RecognitionResult {
    const stored = databaseService.getAllPersonasWithEmbeddings();
    const allScores = stored
      .map(entry => ({ persona: entry.persona, sim: this.maxSimOverTemplates(queryUnit, entry) }))
      .sort((a, b) => b.sim - a.sim);

    const bestSimilarity = allScores[0]?.sim ?? -1;
    const secondBest = allScores[1]?.sim ?? -1;
    const bestPersona = allScores[0]?.persona ?? null;
    const margin = bestSimilarity - secondBest;
    const matched = bestSimilarity >= RECOGNITION_THRESHOLD && (stored.length < 2 || margin >= RECOGNITION_MARGIN);

    console.log(
      `[findMatch] best=${bestSimilarity.toFixed(3)} second=${secondBest.toFixed(3)} ` +
      `margin=${margin.toFixed(3)} matched=${matched} ` +
      `detScore=${this.lastDetectionScore.toFixed(3)} ` +
      `candidates=[${allScores.slice(0, 3).map(c => `${c.persona.id}:${c.sim.toFixed(3)}`).join(' ')}]`
    );

    return { persona: matched ? bestPersona : null, similarity: bestSimilarity, matched };
  }

  // Window-only template learning. Called after a successful, identity-guarded
  // check-in: if the persona is still inside their onboarding window and this
  // frame is confident + novel + under the cap, add it as a new template so the
  // gallery grows to cover their real camera/lighting/poses. Caller has already
  // verified the scanned face == the logged-in user (the real anti-poison gate).
  // Best-effort: any failure is swallowed so it never blocks a check-in.
  learnIfEligible(personaId: number, queryUnit: Float32Array): boolean {
    try {
      const persona = databaseService.getPersonaById(personaId);
      if (!persona) return false;
      const entry = databaseService
        .getAllPersonasWithEmbeddings()
        .find(e => e.persona.id === personaId);
      if (!entry) return false;

      // This frame's own similarity to the existing gallery — drives both the
      // confidence floor and the novelty gate (single source of truth).
      const sim = this.maxSimOverTemplates(queryUnit, entry);
      const eligible = shouldLearnTemplate({
        sim,
        personaCreatedAt: persona.created_at,
        nowMs: Date.now(),
        templateCount: databaseService.countPersonaTemplates(personaId),
        maxSimToExisting: sim,
      });
      if (!eligible) return false;

      databaseService.insertPersonaTemplate(personaId, queryUnit);
      console.log(`[learn] persona=${personaId} +template sim=${sim.toFixed(3)} (window-only)`);
      return true;
    } catch (e) {
      console.log(`[learn] persona=${personaId} skipped (error): ${String(e)}`);
      return false;
    }
  }

  // Single-frame convenience matcher (no cross-frame fusion). The check-in screen
  // fuses several frames itself via processFaceForEmbedding + matchQueryEmbedding.
  async findMatchWithShadowQueries(
    rgbData: Uint8Array,
    frameWidth: number,
    frameHeight: number
  ): Promise<RecognitionResult | null> {
    const queryUnit = await this.processFaceForEmbedding(rgbData, frameWidth, frameHeight);
    if (!queryUnit) return null;
    return this.matchQueryEmbedding(queryUnit);
  }

  // Verify-mode match: runs all 3 shadow variants against ONE specific persona only.
  async verifyPersona(
    rgbData: Uint8Array,
    frameWidth: number,
    frameHeight: number,
    personaId: number
  ): Promise<RecognitionResult | null> {
    const crop = await this.getCropNormalized(rgbData, frameWidth, frameHeight);
    if (!crop) {
      console.log(`[verifyPersona] persona=${personaId} no face detected (detScore=${this.lastDetectionScore.toFixed(3)})`);
      return null;
    }
    const { normalized } = crop;

    const stored = databaseService.getAllPersonasWithEmbeddings();
    const entry = stored.find(e => e.persona.id === personaId);
    if (!entry) {
      console.log(`[verifyPersona] persona=${personaId} has no stored embedding (${stored.length} personas with embeddings)`);
      return null;
    }

    // Query set: 3 shadow variants + a flip-augmented normal. Each is scored
    // against the persona's full template set (per-pose + centroid), best wins.
    const [shadowResults, flipQuery] = await Promise.all([
      this.runShadowQueries(normalized),
      this.embedWithFlip(normalized),
    ]);
    const queryUnits: { label: string; unit: Float32Array }[] = [];
    shadowResults.forEach((q, i) => { if (q) queryUnits.push({ label: `q${i}`, unit: normalizeVector(q) }); });
    if (flipQuery) queryUnits.push({ label: 'qflip', unit: flipQuery });

    if (queryUnits.length === 0) {
      return null;
    }

    let bestSim = -1;
    const simsPerQuery: string[] = [];
    for (const { label, unit } of queryUnits) {
      const similarity = this.maxSimOverTemplates(unit, entry);
      simsPerQuery.push(`${label}=${similarity.toFixed(3)}`);
      if (similarity > bestSim) bestSim = similarity;
    }

    const matched = bestSim >= LOGIN_THRESHOLD;
    console.log(
      `[verifyPersona] persona=${personaId} best=${bestSim.toFixed(3)} ` +
      `threshold=${LOGIN_THRESHOLD} matched=${matched} ` +
      `detScore=${this.lastDetectionScore.toFixed(3)} [${simsPerQuery.join(' ')}]`
    );
    return { persona: matched ? entry.persona : null, similarity: bestSim, matched };
  }

  checkDuplicateFace(candidateEmbedding: Float32Array): { isDuplicate: boolean; persona: Persona | null; similarity: number } {
    const stored = databaseService.getAllPersonasWithEmbeddings();
    if (stored.length === 0) {
      return { isDuplicate: false, persona: null, similarity: 0 };
    }
    const candidateUnit = normalizeVector(candidateEmbedding);
    let bestSim = -1;
    let bestPersona: Persona | null = null;
    for (const entry of stored) {
      const storedUnit = normalizeVector(entry.embedding);
      const similarity = dotProduct(candidateUnit, storedUnit);
      if (similarity > bestSim) {
        bestSim = similarity;
        bestPersona = entry.persona;
      }
    }
    return { isDuplicate: bestSim >= RECOGNITION_THRESHOLD, persona: bestPersona, similarity: bestSim };
  }

  findMatch(queryEmbedding: Float32Array): RecognitionResult {
    const stored = databaseService.getAllPersonasWithEmbeddings();
    const queryUnit = normalizeVector(queryEmbedding);

    let bestSimilarity = -1;
    let bestPersona: Persona | null = null;

    for (const entry of stored) {
      const storedUnit = normalizeVector(entry.embedding);
      const similarity = dotProduct(queryUnit, storedUnit);
      if (similarity > bestSimilarity) {
        bestSimilarity = similarity;
        bestPersona = entry.persona;
      }
    }

    const matched = bestSimilarity >= RECOGNITION_THRESHOLD;
    return {
      persona: matched ? bestPersona : null,
      similarity: bestSimilarity,
      matched,
    };
  }

  averageEmbeddings(embeddings: Float32Array[]): Float32Array {
    return averageEmbeddings(embeddings);
  }

  normalizeForStorage(embedding: Float32Array): { float32: Float32Array; norm: number } {
    let norm = 0;
    for (let i = 0; i < embedding.length; i++) norm += embedding[i] * embedding[i];
    norm = Math.sqrt(norm);
    const float32 = new Float32Array(embedding.length);
    for (let i = 0; i < embedding.length; i++) float32[i] = norm > 0 ? embedding[i] / norm : 0;
    return { float32, norm };
  }
}

export const mlService = new MLService();
