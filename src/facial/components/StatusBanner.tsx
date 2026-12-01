import React, { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

export type DetectionStatus = 'idle' | 'detecting' | 'spoof' | 'processing' | 'stable';

interface Props {
  status: DetectionStatus;
}

const MESSAGES: Record<DetectionStatus, { text: string; color: string }> = {
  idle:       { text: 'Busca tu rostro...', color: 'rgba(0,0,0,0.6)' },
  detecting:  { text: 'Rostro detectado...', color: 'rgba(27,94,32,0.85)' },
  stable:     { text: 'Mantenlo quieto...', color: 'rgba(27,94,32,0.95)' },
  spoof:      { text: 'Ubica tu rostro real, no una foto.', color: 'rgba(198,40,40,0.90)' },
  processing: { text: 'Verificando...', color: 'rgba(0,0,0,0.75)' },
};

function StatusBanner({ status }: Props) {
  const { text, color } = MESSAGES[status];
  return (
    <View style={[styles.container, { backgroundColor: color }]}>
      <Text style={styles.text} numberOfLines={1} adjustsFontSizeToFit>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    bottom: 160,
    left: 16,
    right: 16,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
    alignItems: 'center',
  },
  text: { color: '#fff', fontSize: 16, fontWeight: '600' },
});

export default memo(StatusBanner);
