import { useCallback, useEffect, type PropsWithChildren } from 'react';
import { Pressable, StyleSheet, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  FadeInDown,
  LayoutAnimationConfig,
  LinearTransition,
  SlideInLeft,
  SlideInRight,
  SlideOutLeft,
  SlideOutRight,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

// Eased timing rather than springs: springs overshoot, which reads as content jumping.
const EASE_OUT = Easing.out(Easing.cubic);

/** Staggered rise-in for list items; only the first screenful waits its turn. */
export const enter = (index = 0) =>
  FadeInDown.duration(320)
    .delay(index < 6 ? index * 40 : 0)
    .easing(EASE_OUT)
    .withInitialValues({ transform: [{ translateY: 12 }] });

/** Slides siblings into place when an item grows, shrinks or leaves. */
export const layout = LinearTransition.duration(260).easing(EASE_OUT);

const slide = { duration: 340, easing: EASE_OUT };
const SLIDES = {
  left: {
    entering: SlideInLeft.duration(slide.duration).easing(slide.easing),
    exiting: SlideOutLeft.duration(slide.duration).easing(slide.easing),
  },
  right: {
    entering: SlideInRight.duration(slide.duration).easing(slide.easing),
    exiting: SlideOutRight.duration(slide.duration).easing(slide.easing),
  },
};

/** Two pages side by side in one place: changing `side` slides one out and the other in. */
export function SwapView({ side, style, children }: PropsWithChildren<{ side: 'left' | 'right'; style?: StyleProp<ViewStyle> }>) {
  return (
    <Animated.View entering={enter(4)} layout={layout}>
      <LayoutAnimationConfig skipEntering>
        <Animated.View key={side} {...SLIDES[side]} style={style}>
          {children}
        </Animated.View>
      </LayoutAnimationConfig>
    </Animated.View>
  );
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);
const PRESS_SPRING = { duration: 180, dampingRatio: 0.9 };

/** Pressable that springs down while held. */
export function Tap({ style, ...props }: Omit<PressableProps, 'style'> & { style?: StyleProp<ViewStyle> }) {
  const scale = useSharedValue(1);
  const pressStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <AnimatedPressable
      {...props}
      onPressIn={() => {
        scale.value = withSpring(0.95, PRESS_SPRING);
      }}
      onPressOut={() => {
        scale.value = withSpring(1, PRESS_SPRING);
      }}
      style={[style, pressStyle]}
    />
  );
}

/** Status dot with a radiating ring, for things that are live right now. */
export function PulseDot({ color, size = 8 }: { color: string; size?: number }) {
  const ring = useSharedValue(0);
  useEffect(() => {
    ring.value = withRepeat(withTiming(1, { duration: 1400, easing: Easing.out(Easing.quad) }), -1);
  }, [ring]);
  const ringStyle = useAnimatedStyle(() => ({ opacity: 1 - ring.value, transform: [{ scale: 1 + ring.value * 1.8 }] }));
  const dot = { width: size, height: size, borderRadius: size / 2, backgroundColor: color };
  return (
    <View style={dot}>
      <Animated.View style={[StyleSheet.absoluteFill, dot, ringStyle]} />
    </View>
  );
}

/** Side-to-side shake for rejected input: spread the style on the view, call `shake()` on failure. */
export function useShake() {
  const x = useSharedValue(0);
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  const shake = useCallback(() => {
    x.value = withSequence(
      withTiming(-10, { duration: 50 }),
      withRepeat(withTiming(10, { duration: 100 }), 3, true),
      withTiming(0, { duration: 50 }),
    );
  }, [x]);
  return [style, shake] as const;
}
