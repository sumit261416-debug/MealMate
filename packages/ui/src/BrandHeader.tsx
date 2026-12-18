import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  FadeInDown,
  FadeOutUp,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useSplashRevealed } from './AnimatedSplash';
import type { IconName } from './components';
import { layout } from './motion';
import { colors, radius } from './theme';

const logo = require('../assets/logo.png');
const EASE_OUT = Easing.out(Easing.cubic);
const TAGLINE_EVERY = 3200;

type Props = {
  /** Text after "MealMate", e.g. " Partner". */
  suffix?: string;
  /** Shown one at a time, each sliding up over the last. A single line just stays. */
  taglines: string[];
  /** Up to three short points shown as chips under the tagline. */
  highlights?: { icon: IconName; label: string }[];
};

/**
 * Sign-in header on a green band: food doodles drifting in the background, the logo popping in
 * with a pulsing halo, the name, a rotating tagline and highlight chips. The card below overlaps it.
 * Its entrance waits for the launch animation to reveal the screen.
 */
export function BrandHeader({ suffix = '', taglines, highlights = [] }: Props) {
  const insets = useSafeAreaInsets();
  const go = useSplashRevealed();
  return (
    <View style={[styles.header, { paddingTop: insets.top + 20 }]}>
      <Animated.View layout={layout} style={styles.band} />
      <Animated.View layout={layout} pointerEvents="none" style={styles.doodles}>
        {DOODLES.map((doodle, i) => (
          <Doodle key={i} index={i} go={go} {...doodle} />
        ))}
      </Animated.View>
      <Logo go={go} />
      <Rise go={go} delay={180}>
        <Text style={styles.title}>
          Meal<Text style={styles.titleAccent}>Mate</Text>
          {suffix}
        </Text>
      </Rise>
      <Rise go={go} delay={280} style={styles.taglineSlot}>
        <Taglines lines={taglines} />
      </Rise>
      {highlights.length > 0 && (
        <View style={styles.chips}>
          {highlights.slice(0, 3).map((item, i) => (
            <Rise key={item.label} go={go} delay={380 + i * 90}>
              <View style={styles.chip}>
                <Ionicons name={item.icon} size={13} color={colors.accentBright} />
                <Text style={styles.chipText}>{item.label}</Text>
              </View>
            </Rise>
          ))}
        </View>
      )}
    </View>
  );
}

/** For content below the header: fades and rises in with it, once the launch animation reveals the screen. */
export function RiseIn({ delay = 0, style, children }: { delay?: number; style?: object; children: React.ReactNode }) {
  return (
    <Rise go={useSplashRevealed()} delay={delay} style={style}>
      {children}
    </Rise>
  );
}

/** Fades and rises into place once `go` turns true. */
function Rise({ go, delay, style, children }: { go: boolean; delay: number; style?: object; children: React.ReactNode }) {
  const p = useSharedValue(0);
  useEffect(() => {
    if (go) p.value = withDelay(delay, withTiming(1, { duration: 450, easing: EASE_OUT }));
  }, [go, delay, p]);
  const anim = useAnimatedStyle(() => ({ opacity: p.value, transform: [{ translateY: (1 - p.value) * 14 }] }));
  return <Animated.View style={[style, anim]}>{children}</Animated.View>;
}

/** Pops in with a halo pulsing behind it, then keeps floating gently. */
function Logo({ go }: { go: boolean }) {
  const pop = useSharedValue(0);
  const float = useSharedValue(0);
  const halo = useSharedValue(0);
  const reduceMotion = useReducedMotion();
  useEffect(() => {
    if (!go) return;
    pop.value = withSpring(1, { duration: 700, dampingRatio: 0.55 });
    if (reduceMotion) return;
    float.value = withRepeat(withTiming(1, { duration: 1600, easing: Easing.inOut(Easing.quad) }), -1, true);
    halo.value = withDelay(400, withRepeat(withTiming(1, { duration: 2200, easing: EASE_OUT }), -1, false));
  }, [go, reduceMotion, pop, float, halo]);
  const logoStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, pop.value * 2),
    transform: [{ translateY: -7 * float.value }, { scale: pop.value }, { rotate: `${(1 - pop.value) * -12}deg` }],
  }));
  const haloStyle = useAnimatedStyle(() => ({
    opacity: halo.value === 0 ? 0 : (1 - halo.value) * 0.5,
    transform: [{ translateY: -7 * float.value }, { scale: 1 + halo.value * 0.7 }],
  }));
  return (
    <View style={styles.logoSlot}>
      <Animated.View style={[styles.halo, haloStyle]} />
      <Animated.Image source={logo} style={[styles.logo, logoStyle]} />
    </View>
  );
}

/** One tagline at a time: the next slides up in place of the last every few seconds. */
function Taglines({ lines }: { lines: string[] }) {
  const [index, setIndex] = useState(0);
  const reduceMotion = useReducedMotion();
  const key = lines.join('|');
  useEffect(() => {
    setIndex(0);
    if (lines.length < 2 || reduceMotion) return;
    const t = setInterval(() => setIndex((i) => (i + 1) % lines.length), TAGLINE_EVERY);
    return () => clearInterval(t);
  }, [key, lines.length, reduceMotion]);
  const line = lines[index % lines.length] ?? '';
  return (
    <Animated.Text
      key={`${key}#${index}`}
      entering={FadeInDown.duration(380).easing(EASE_OUT).withInitialValues({ transform: [{ translateY: 14 }] })}
      exiting={FadeOutUp.duration(260)}
      style={styles.tagline}
      numberOfLines={2}>
      {line}
    </Animated.Text>
  );
}

// Food doodles scattered over the band. Positions are fractions of the band, so they fit any phone.
const DOODLES: { icon: IconName; left: `${number}%`; top: `${number}%`; size: number }[] = [
  { icon: 'pizza-outline', left: '6%', top: '22%', size: 26 },
  { icon: 'cafe-outline', left: '84%', top: '18%', size: 28 },
  { icon: 'leaf-outline', left: '18%', top: '58%', size: 22 },
  { icon: 'nutrition-outline', left: '78%', top: '52%', size: 24 },
  { icon: 'restaurant-outline', left: '4%', top: '80%', size: 22 },
  { icon: 'ice-cream-outline', left: '90%', top: '78%', size: 22 },
  { icon: 'egg-outline', left: '30%', top: '12%', size: 18 },
  { icon: 'fast-food-outline', left: '64%', top: '10%', size: 20 },
];

/** A doodle that pops in, then bobs and sways on its own rhythm. */
function Doodle({ icon, left, top, size, index, go }: (typeof DOODLES)[number] & { index: number; go: boolean }) {
  const pop = useSharedValue(0);
  const drift = useSharedValue(0);
  const reduceMotion = useReducedMotion();
  useEffect(() => {
    if (!go) return;
    pop.value = withDelay(120 + index * 70, withSpring(1, { duration: 600, dampingRatio: 0.5 }));
    if (reduceMotion) return;
    const half = 1800 + (index % 4) * 450;
    drift.value = withDelay(
      index * 160,
      withRepeat(
        withSequence(
          withTiming(1, { duration: half, easing: Easing.inOut(Easing.sin) }),
          withTiming(-1, { duration: half * 2, easing: Easing.inOut(Easing.sin) }),
          withTiming(0, { duration: half, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
      ),
    );
  }, [go, index, reduceMotion, pop, drift]);
  const style = useAnimatedStyle(() => ({
    opacity: pop.value * 0.16,
    transform: [
      { translateY: drift.value * 9 },
      { translateX: drift.value * (index % 2 ? 5 : -5) },
      { rotate: `${drift.value * (index % 2 ? 14 : -14)}deg` },
      { scale: pop.value },
    ],
  }));
  return (
    <Animated.View style={[styles.doodle, { left, top }, style]}>
      <Ionicons name={icon} size={size} color={colors.onDark} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  header: { alignItems: 'center', paddingHorizontal: 20, paddingBottom: 60 },
  // Reaches far above the screen so pulling the page down never shows a gap.
  band: {
    position: 'absolute',
    top: -1000,
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: colors.brandDark,
    borderBottomLeftRadius: 36,
    borderBottomRightRadius: 36,
  },
  // The visible part of the band, where the doodles drift.
  doodles: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    borderBottomLeftRadius: 36,
    borderBottomRightRadius: 36,
    overflow: 'hidden',
  },
  doodle: { position: 'absolute' },
  logoSlot: { width: 88, height: 88, marginBottom: 14, alignItems: 'center', justifyContent: 'center' },
  halo: {
    position: 'absolute',
    width: 88,
    height: 88,
    borderRadius: radius.lg + 4,
    borderWidth: 2,
    borderColor: colors.accentBright,
  },
  logo: { width: 88, height: 88, borderRadius: radius.lg + 4 },
  title: { fontSize: 30, fontWeight: '900', color: colors.onDark, letterSpacing: 0.3 },
  titleAccent: { color: colors.accentBright },
  // Fixed height for two lines, so a longer tagline never pushes the card around.
  taglineSlot: { height: 44, marginTop: 6, justifyContent: 'center', alignSelf: 'stretch' },
  // Absolute, so the outgoing and incoming lines cross in the same spot instead of stacking.
  tagline: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, textAlignVertical: 'center', fontSize: 15, lineHeight: 21, color: colors.onDarkMuted, textAlign: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 12 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  chipText: { fontSize: 12, fontWeight: '700', color: colors.onDark },
});
