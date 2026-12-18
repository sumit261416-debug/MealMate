import { useEffect, useState, useSyncExternalStore } from 'react';
import { StatusBar, StyleSheet, View, type ImageSourcePropType } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { colors } from './theme';

/** Same size as `imageWidth` in the expo-splash-screen plugin, so the hand-off from the native splash doesn't jump. */
const ICON_SIZE = 200;
const EASE_OUT = Easing.out(Easing.cubic);

// Timeline, in ms from mount.
const POP_AT = 150;
const BURST_AT = 520;
const TITLE_AT = 600;
const LETTER_GAP = 45;
const TAGLINE_AT = 1150;
const EXIT_AT = 2000;
const EXIT_FOR = 520;

// Whether the launch animation has started to reveal the app, so screens under it can hold their own
// entrance until it can be seen. True from the start when the app never shows the animated splash.
let revealed = false;
let splashMounted = false;
const listeners = new Set<() => void>();
function reveal() {
  if (revealed) return;
  revealed = true;
  listeners.forEach((listener) => listener());
}

/** True once the splash is revealing the app (or there is none): start entrance animations then. */
export function useSplashRevealed() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      // Nothing mounted a splash by the time this subscribed: there is none to wait for.
      const t = setTimeout(() => !splashMounted && reveal(), 100);
      return () => {
        clearTimeout(t);
        listeners.delete(listener);
      };
    },
    () => revealed,
  );
}

type Props = {
  icon: ImageSourcePropType;
  /** The native splash's backgroundColor. */
  background: string;
  /** Colour of "Mate" in the name. */
  accent?: string;
  /** Text after "MealMate", e.g. " Partner". */
  suffix?: string;
  tagline: string;
  /** Called once the native splash can hide: this overlay now covers the screen. */
  onShown?: () => void;
};

/**
 * Launch animation shown over the app as it starts: picks up where the native splash leaves off
 * (same icon, size and colour), then pops the icon, bursts sparkles, spells out the name and
 * zooms through to the app. Plays once, about 2.5 s; a short fade when the phone asks for reduced motion.
 */
export function AnimatedSplash({ icon, background, accent = colors.accentBright, suffix = '', tagline, onShown }: Props) {
  const reduceMotion = useReducedMotion();
  const [done, setDone] = useState(false);
  splashMounted = true;

  const pop = useSharedValue(1);
  const tilt = useSharedValue(0);
  const glow = useSharedValue(0);
  const rings = useSharedValue(0);
  const burst = useSharedValue(0);
  const tagline$ = useSharedValue(0);
  const exit = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) {
      exit.value = withDelay(400, withTiming(1, { duration: 250 }));
      const r = setTimeout(reveal, 400);
      const t = setTimeout(() => setDone(true), 700);
      return () => {
        clearTimeout(r);
        clearTimeout(t);
        reveal();
      };
    }
    // Squash, then spring up past full size and settle.
    pop.value = withDelay(
      POP_AT,
      withSequence(
        withTiming(0.82, { duration: 180, easing: Easing.in(Easing.quad) }),
        withSpring(1.12, { duration: 380, dampingRatio: 0.45 }),
        withSpring(1, { duration: 400, dampingRatio: 0.7 }),
      ),
    );
    tilt.value = withDelay(
      POP_AT + 180,
      withSequence(
        withTiming(-8, { duration: 110 }),
        withTiming(6, { duration: 130 }),
        withTiming(-3, { duration: 120 }),
        withTiming(0, { duration: 120 }),
      ),
    );
    glow.value = withDelay(POP_AT + 150, withTiming(1, { duration: 500, easing: EASE_OUT }));
    rings.value = withDelay(BURST_AT - 80, withTiming(2, { duration: 1700, easing: Easing.linear }));
    burst.value = withDelay(BURST_AT, withTiming(1, { duration: 800, easing: EASE_OUT }));
    tagline$.value = withDelay(TAGLINE_AT, withTiming(1, { duration: 450, easing: EASE_OUT }));
    exit.value = withDelay(EXIT_AT, withTiming(1, { duration: EXIT_FOR, easing: Easing.in(Easing.cubic) }));
    // The screen below starts its entrance as the zoom-through opens onto it.
    const r = setTimeout(reveal, EXIT_AT + EXIT_FOR * 0.4);
    const t = setTimeout(() => setDone(true), EXIT_AT + EXIT_FOR + 30);
    return () => {
      clearTimeout(r);
      clearTimeout(t);
      reveal();
    };
  }, [reduceMotion, pop, tilt, glow, rings, burst, tagline$, exit]);

  const screen = useAnimatedStyle(() => ({ opacity: 1 - exit.value }));
  const iconStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pop.value * (1 + exit.value * 2.2) }, { rotate: `${tilt.value}deg` }],
  }));
  const glowStyle = useAnimatedStyle(() => ({
    opacity: glow.value * 0.22 * (1 - exit.value),
    transform: [{ scale: 0.6 + glow.value * 0.55 }],
  }));
  const textBlock = useAnimatedStyle(() => ({
    opacity: 1 - exit.value * 1.6,
    transform: [{ translateY: exit.value * 30 }],
  }));
  const taglineStyle = useAnimatedStyle(() => ({
    opacity: tagline$.value * 0.85,
    transform: [{ translateY: (1 - tagline$.value) * 10 }],
  }));

  if (done) return null;

  const letters = [...'MealMate', ...suffix];
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.screen, { backgroundColor: background }, screen]}>
      <StatusBar barStyle="light-content" />
      <View style={styles.centre} onLayout={onShown}>
        <Animated.View style={[styles.glow, glowStyle]} />
        <Ring progress={rings} start={0} />
        <Ring progress={rings} start={0.4} />
        <Ring progress={rings} start={0.8} />
        {SPARKS.map((spark, i) => (
          <Spark key={i} progress={burst} {...spark} colour={i % 2 ? accent : '#fff'} />
        ))}
        <Animated.Image source={icon} style={[styles.icon, iconStyle]} />
      </View>
      <Animated.View style={[styles.text, textBlock]}>
        <View style={styles.name}>
          {letters.map((letter, i) => (
            <Letter
              key={i}
              letter={letter}
              delay={reduceMotion ? 0 : TITLE_AT + i * LETTER_GAP}
              colour={i >= 4 && i < 8 ? accent : '#fff'}
              still={reduceMotion}
            />
          ))}
        </View>
        <Animated.Text style={[styles.tagline, reduceMotion ? { opacity: 0.85 } : taglineStyle]}>{tagline}</Animated.Text>
      </Animated.View>
    </Animated.View>
  );
}

/** A ring that grows out of the icon and fades. `progress` runs 0 to 2; each ring takes 1 of it from `start`. */
function Ring({ progress, start }: { progress: SharedValue<number>; start: number }) {
  const style = useAnimatedStyle(() => {
    const p = progress.value - start;
    const shown = p > 0 && p < 1;
    const eased = 1 - (1 - p) * (1 - p);
    return {
      opacity: shown ? (1 - p) * 0.4 : 0,
      transform: [{ scale: 0.75 + (shown ? eased : 0) * 1.4 }],
    };
  });
  return <Animated.View style={[styles.ring, style]} />;
}

// Sparks fly out at even angles with a little variation, so the burst doesn't look mechanical.
const SPARKS = Array.from({ length: 10 }, (_, i) => ({
  angle: (i / 10) * Math.PI * 2 + (i % 3) * 0.12,
  distance: 130 + (i % 3) * 28,
  size: 6 + (i % 3) * 3,
}));

function Spark({
  progress,
  angle,
  distance,
  size,
  colour,
}: {
  progress: SharedValue<number>;
  angle: number;
  distance: number;
  size: number;
  colour: string;
}) {
  const style = useAnimatedStyle(() => {
    const p = progress.value;
    return {
      opacity: p === 0 ? 0 : p < 0.2 ? p * 5 : 1 - (p - 0.2) / 0.8,
      transform: [
        { translateX: Math.cos(angle) * distance * p },
        { translateY: Math.sin(angle) * distance * p },
        { scale: 1 - p * 0.6 },
      ],
    };
  });
  return <Animated.View style={[styles.spark, { width: size, height: size, borderRadius: size / 2, backgroundColor: colour }, style]} />;
}

/** One letter of the name: drops in from below with a little bounce. */
function Letter({ letter, delay, colour, still }: { letter: string; delay: number; colour: string; still: boolean }) {
  const p = useSharedValue(still ? 1 : 0);
  useEffect(() => {
    if (!still) p.value = withDelay(delay, withSpring(1, { duration: 550, dampingRatio: 0.55 }));
  }, [p, delay, still]);
  const style = useAnimatedStyle(() => ({
    opacity: Math.min(1, p.value * 1.5),
    transform: [{ translateY: (1 - p.value) * 26 }, { scale: 0.6 + p.value * 0.4 }],
  }));
  return <Animated.Text style={[styles.letter, { color: colour }, style]}>{letter === ' ' ? ' ' : letter}</Animated.Text>;
}

const styles = StyleSheet.create({
  screen: { zIndex: 1000, elevation: 1000, alignItems: 'center', justifyContent: 'center' },
  centre: { width: ICON_SIZE, height: ICON_SIZE, alignItems: 'center', justifyContent: 'center' },
  icon: { width: ICON_SIZE, height: ICON_SIZE },
  glow: { position: 'absolute', width: ICON_SIZE * 1.3, height: ICON_SIZE * 1.3, borderRadius: ICON_SIZE, backgroundColor: '#fff' },
  ring: {
    position: 'absolute',
    width: ICON_SIZE,
    height: ICON_SIZE,
    borderRadius: ICON_SIZE / 2,
    borderWidth: 2,
    borderColor: '#fff',
  },
  spark: { position: 'absolute' },
  // Below the icon, so the icon stays exactly where the native splash put it.
  text: { position: 'absolute', top: '50%', marginTop: ICON_SIZE / 2 + 18, alignItems: 'center', paddingHorizontal: 24 },
  name: { flexDirection: 'row' },
  letter: { fontSize: 36, fontWeight: '900', letterSpacing: 0.5 },
  tagline: { marginTop: 8, fontSize: 15, fontWeight: '600', color: '#fff', textAlign: 'center' },
});
