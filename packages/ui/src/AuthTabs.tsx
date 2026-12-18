import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { colors, radius } from './theme';

/** Two tabs, e.g. "Sign in" and "Create account", with a pill that slides to the chosen one. */
export function AuthTabs({
  options,
  selected,
  onSelect,
}: {
  options: [string, string];
  selected: 0 | 1;
  onSelect: (index: 0 | 1) => void;
}) {
  const [width, setWidth] = useState(0);
  const x = useSharedValue(selected);
  useEffect(() => {
    x.value = withSpring(selected, { duration: 420, dampingRatio: 0.75 });
  }, [selected, x]);
  const pill = useAnimatedStyle(() => ({ transform: [{ translateX: x.value * (width / 2) }] }));
  return (
    <View
      accessibilityRole="tablist"
      style={styles.track}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width - TRACK_PADDING * 2)}>
      {width > 0 && <Animated.View style={[styles.pill, { width: width / 2 }, pill]} />}
      {options.map((label, i) => (
        <Pressable
          key={label}
          accessibilityRole="tab"
          accessibilityState={{ selected: selected === i }}
          style={styles.tab}
          onPress={() => selected !== i && onSelect(i as 0 | 1)}>
          <Text style={[styles.label, selected === i && styles.labelOn]}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const TRACK_PADDING = 4;

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    padding: TRACK_PADDING,
    borderRadius: radius.md + 4,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.line,
  },
  pill: {
    position: 'absolute',
    top: TRACK_PADDING,
    bottom: TRACK_PADDING,
    left: TRACK_PADDING,
    borderRadius: radius.md,
    backgroundColor: colors.brand,
  },
  tab: { flex: 1, paddingVertical: 10, alignItems: 'center' },
  label: { fontSize: 14, fontWeight: '800', color: colors.muted },
  labelOn: { color: colors.onDark },
});
