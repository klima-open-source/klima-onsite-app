import React, { useEffect, useRef } from 'react';
import { Animated, Dimensions, Image, StyleSheet, Text, View } from 'react-native';

const { width: SW } = Dimensions.get('window');
const DURATION = 2000;

export const POSES = [
  'Mirando al frente',
  'Mirando a la izquierda',
  'Mirando a la derecha',
  'Teléfono abajo, cara al frente',
  'Teléfono arriba, cara al frente',
  'Sonriendo al frente',
];

const POSE_IMAGES = [
  require('../assets/poses/pose_0_frente.png'),
  require('../assets/poses/pose_1_izquierda.png'),
  require('../assets/poses/pose_2_derecha.png'),
  require('../assets/poses/pose_3_arriba.png'),
  require('../assets/poses/pose_4_abajo.png'),
  require('../assets/poses/pose_5_sonriendo.png'),
];

interface Props {
  poseIndex: number;
  total: number;
  onDismiss: () => void;
}

export default function PoseGuideOverlay({ poseIndex, total, onDismiss }: Props) {
  const barWidth = useRef(new Animated.Value(SW - 48)).current;
  const onDismissRef = useRef(onDismiss);
  useEffect(() => { onDismissRef.current = onDismiss; });

  useEffect(() => {
    barWidth.setValue(SW - 48);
    const anim = Animated.timing(barWidth, {
      toValue: 0,
      duration: DURATION,
      useNativeDriver: false,
    });
    anim.start();
    const timer = setTimeout(() => onDismissRef.current(), DURATION);
    return () => {
      anim.stop();
      clearTimeout(timer);
    };
  }, [poseIndex, barWidth]);

  return (
    <View style={styles.overlay}>
      <Text style={styles.caption}>
        Foto {poseIndex + 1} de {total}
      </Text>
      <View style={styles.dots}>
        {Array.from({ length: total }).map((_, i) => (
          <View
            key={i}
            style={[
              styles.dot,
              i < poseIndex && styles.dotDone,
              i === poseIndex && styles.dotCurrent,
            ]}
          />
        ))}
      </View>
      <Image source={POSE_IMAGES[poseIndex]} style={styles.poseImage} resizeMode="contain" />
      <Text style={styles.label}>{POSES[poseIndex]}</Text>
      <View style={styles.barTrack}>
        <Animated.View style={[styles.bar, { width: barWidth }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.88)',
    zIndex: 999,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 20,
  },
  caption: { color: '#aaa', fontSize: 14 },
  dots: { flexDirection: 'row', gap: 10 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#555' },
  dotDone: { backgroundColor: '#ADDD05' },
  dotCurrent: { backgroundColor: '#fff' },
  poseImage: { width: Math.min(220, SW * 0.6), height: Math.min(220, SW * 0.6) },
  label: {
    color: '#fff',
    fontSize: SW < 380 ? 18 : 22,
    fontWeight: '700',
    textAlign: 'center',
    paddingHorizontal: SW < 380 ? 16 : 24,
  },
  barTrack: {
    width: SW - 48,
    height: 4,
    backgroundColor: '#333',
    borderRadius: 2,
    overflow: 'hidden',
    marginTop: 8,
  },
  bar: { height: 4, backgroundColor: '#ADDD05', borderRadius: 2 },
});
