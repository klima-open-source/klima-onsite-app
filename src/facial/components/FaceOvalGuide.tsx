import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Canvas, Path, Skia } from '@shopify/react-native-skia';
import { LIVENESS_THRESHOLD } from '../utils/cosineSimilarity';

// Module-level paints — allocated once
const bgPaint = Skia.Paint();
bgPaint.setColor(Skia.Color('rgba(255,255,255,0.15)'));
bgPaint.setStyle(1);
bgPaint.setStrokeWidth(3);
bgPaint.setAntiAlias(true);

const arcPaintOrange = Skia.Paint();
arcPaintOrange.setColor(Skia.Color('#F59E0B'));
arcPaintOrange.setStyle(1);
arcPaintOrange.setStrokeWidth(5);
arcPaintOrange.setAntiAlias(true);
arcPaintOrange.setStrokeCap(2);

const arcPaintGreen = Skia.Paint();
arcPaintGreen.setColor(Skia.Color('#ADDD05'));
arcPaintGreen.setStyle(1);
arcPaintGreen.setStrokeWidth(5);
arcPaintGreen.setAntiAlias(true);
arcPaintGreen.setStrokeCap(2);

const arcPaintRed = Skia.Paint();
arcPaintRed.setColor(Skia.Color('#F02450'));
arcPaintRed.setStyle(1);
arcPaintRed.setStrokeWidth(5);
arcPaintRed.setAntiAlias(true);
arcPaintRed.setStrokeCap(2);

function buildArcPath(cx: number, cy: number, rx: number, ry: number, score: number) {
  const path = Skia.Path.Make();
  path.addArc(
    { x: cx - rx, y: cy - ry, width: rx * 2, height: ry * 2 },
    -90,
    Math.max(0.01, score) * 360,
  );
  return path;
}

function buildFullOvalPath(cx: number, cy: number, rx: number, ry: number) {
  const path = Skia.Path.Make();
  path.addArc({ x: cx - rx, y: cy - ry, width: rx * 2, height: ry * 2 }, -90, 360);
  return path;
}

export type OvalStatus = 'idle' | 'scanning' | 'success' | 'spoof';

interface Props {
  width: number;
  height: number;
  livenessScore?: number; // 0.0–1.0, undefined = no face
  ovalStatus?: OvalStatus;
}

export default function FaceOvalGuide({ width, height, livenessScore, ovalStatus = 'idle' }: Props) {
  const ovalW = width * 0.65;
  const ovalH = height * 0.55;
  const ovalX = (width - ovalW) / 2;
  const ovalY = (height - ovalH) / 2 - height * 0.05;
  const cx = ovalX + ovalW / 2;
  const cy = ovalY + ovalH / 2;
  const rx = ovalW / 2;
  const ry = ovalH / 2;

  const score = livenessScore ?? 0;
  const pct = Math.round(score * 100);

  const fullOvalPath = useMemo(() => buildFullOvalPath(cx, cy, rx, ry), [cx, cy, rx, ry]);
  const arcPath = useMemo(() => {
    if (ovalStatus === 'success' || ovalStatus === 'spoof') return buildFullOvalPath(cx, cy, rx, ry);
    if (score > 0.01) return buildArcPath(cx, cy, rx, ry, score);
    return null;
  }, [cx, cy, rx, ry, score, ovalStatus]);

  const arcPaint =
    ovalStatus === 'success' ? arcPaintGreen :
    ovalStatus === 'spoof'   ? arcPaintRed :
    score >= LIVENESS_THRESHOLD ? arcPaintGreen : arcPaintOrange;

  const showArc = arcPath !== null;
  const showHint = ovalStatus === 'scanning' && score < LIVENESS_THRESHOLD && score > 0;
  const showPct = ovalStatus === 'scanning' || ovalStatus === 'success' || ovalStatus === 'spoof';

  const pctColor =
    ovalStatus === 'success' ? '#ADDD05' :
    ovalStatus === 'spoof'   ? '#F02450' :
    score >= LIVENESS_THRESHOLD ? '#ADDD05' : '#F59E0B';

  const pctTop = ovalY - 48;
  const hintTop = ovalY + ovalH + 16;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <View style={[StyleSheet.absoluteFill, styles.overlay]} />

      <Canvas style={StyleSheet.absoluteFill}>
        {/* Background ring */}
        <Path path={fullOvalPath} paint={bgPaint} />
        {/* Progress arc */}
        {showArc && <Path path={arcPath!} paint={arcPaint} />}
      </Canvas>

      {/* Percentage above oval */}
      {showPct && (
        <View style={[styles.pctBox, { top: pctTop }]}>
          <Text style={[styles.pctText, { color: pctColor }]}>
            {ovalStatus === 'success' ? '100%' : ovalStatus === 'spoof' ? '0%' : `${pct}%`}
          </Text>
        </View>
      )}

      {/* Movement hint below oval */}
      {showHint && (
        <View style={[styles.hintBox, { top: hintTop }]}>
          <Text style={styles.hintText}>Mueve ligeramente la cabeza</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { backgroundColor: 'rgba(0,0,0,0.4)' },
  pctBox: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  pctText: {
    fontSize: 28,
    fontWeight: '700',
    textShadowColor: 'rgba(0,0,0,0.8)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  hintBox: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  hintText: {
    color: '#F59E0B',
    fontSize: 15,
    fontWeight: '600',
    backgroundColor: 'rgba(0,0,0,0.55)',
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: 20,
    overflow: 'hidden',
  },
});
