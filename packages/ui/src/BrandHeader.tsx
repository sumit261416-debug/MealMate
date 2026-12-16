import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeOut,
  LayoutAnimationConfig,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { layout } from './motion';
import { colors, radius } from './theme';

const logo = require('../assets/logo.png');

/** The app's loading screen is still fading out when this mounts; an earlier entrance plays unseen. */
const ENTRANCE_DELAY = 600;

/** Sign-in header: logo, name and tagline on a green band that grows with its text. The card below overlaps it. */
export function BrandHeader({ suffix = '', subtitle }: { suffix?: string; subtitle: string }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.header, { paddingTop: insets.top + 24 }]}>
      <Animated.View layout={layout} style={styles.band} />
      <Logo />
      <Animated.Text entering={FadeInDown.delay(ENTRANCE_DELAY + 120)} style={styles.title}>
        Meal<Text style={styles.titleAccent}>Mate</Text>
        {suffix}
      </Animated.Text>
      <Animated.View entering={FadeInDown.delay(ENTRANCE_DELAY + 200)}>
        <LayoutAnimationConfig skipEntering>
          <Animated.Text key={subtitle} entering={FadeIn.delay(150)} exiting={FadeOut.duration(150)} style={styles.subtitle}>
            {subtitle}
          </Animated.Text>
        </LayoutAnimationConfig>
      </Animated.View>
    </View>
  );
}

/** Pops in, then keeps floating gently. */
function Logo() {
  const pop = useSharedValue(0);
  const float = useSharedValue(0);
  useEffect(() => {
    pop.value = withDelay(ENTRANCE_DELAY, withSpring(1, { duration: 700, dampingRatio: 0.75 }));
    float.value = withRepeat(withTiming(1, { duration: 1500, easing: Easing.inOut(Easing.quad) }), -1, true);
  }, [pop, float]);
  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: -8 * float.value }, { scale: pop.value }],
  }));
  return <Animated.Image source={logo} style={[styles.logo, style]} />;
}

const styles = StyleSheet.create({
  header: { alignItems: 'center', paddingHorizontal: 20, paddingBottom: 64 },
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
  logo: { width: 88, height: 88, borderRadius: radius.lg + 4, marginBottom: 14 },
  title: { fontSize: 28, fontWeight: '800', color: colors.onDark },
  titleAccent: { color: colors.accentBright },
  subtitle: { fontSize: 15, lineHeight: 21, color: colors.onDarkMuted, marginTop: 6, textAlign: 'center' },
});
