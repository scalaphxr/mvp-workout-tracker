import type { ExerciseMedia } from '@mvp/schemas';
import { StyleSheet, View } from 'react-native';

import { Radius, Surface } from '@/constants/theme';

// The web build exists only for development: a plain iframe instead of the native player.
export function ExerciseVideo({ media }: { media: ExerciseMedia }) {
  return (
    <View style={styles.frame}>
      <iframe
        src={`https://www.youtube.com/embed/${media.video_id}?start=${media.start_sec}&rel=0`}
        title="YouTube"
        allowFullScreen
        style={iframeStyle}
      />
    </View>
  );
}

const iframeStyle = { border: 0, width: '100%', height: '100%' };

const styles = StyleSheet.create({
  frame: {
    aspectRatio: 16 / 9,
    borderRadius: Radius.card,
    overflow: 'hidden',
    backgroundColor: Surface.video,
  },
});
