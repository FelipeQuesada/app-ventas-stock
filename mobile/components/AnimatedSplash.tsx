import { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

export function AnimatedSplash({ onDone }: { onDone: () => void }) {
  const logoScale = useRef(new Animated.Value(0.72)).current;
  const logoOpacity = useRef(new Animated.Value(0)).current;
  const plusScale = useRef(new Animated.Value(0.2)).current;
  const textOpacity = useRef(new Animated.Value(0)).current;
  const textShift = useRef(new Animated.Value(16)).current;
  const screenOpacity = useRef(new Animated.Value(1)).current;
  const onDoneRef = useRef(onDone);
  const finishedRef = useRef(false);
  onDoneRef.current = onDone;

  useEffect(() => {
    const finish = () => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      onDoneRef.current();
    };

    const animation = Animated.sequence([
      Animated.parallel([
        Animated.spring(logoScale, { toValue: 1, friction: 6, tension: 70, useNativeDriver: true }),
        Animated.timing(logoOpacity, { toValue: 1, duration: 280, useNativeDriver: true }),
      ]),
      Animated.spring(plusScale, { toValue: 1, friction: 5, tension: 90, useNativeDriver: true }),
      Animated.parallel([
        Animated.timing(textOpacity, { toValue: 1, duration: 280, useNativeDriver: true }),
        Animated.timing(textShift, { toValue: 0, duration: 280, useNativeDriver: true }),
      ]),
      Animated.delay(520),
      Animated.timing(screenOpacity, { toValue: 0, duration: 280, useNativeDriver: true }),
    ]);

    animation.start(() => finish());
    const fallback = setTimeout(finish, 2800);

    return () => {
      animation.stop();
      clearTimeout(fallback);
    };
  }, [logoOpacity, logoScale, plusScale, screenOpacity, textOpacity, textShift]);

  return (
    <Animated.View style={[styles.screen, { opacity: screenOpacity }]}>
      <View style={styles.glow} />
      <Animated.View style={[styles.badge, { opacity: logoOpacity, transform: [{ scale: logoScale }] }]}>
        <Text style={styles.mark}>C</Text>
        <Animated.Text style={[styles.plus, { transform: [{ scale: plusScale }] }]}>+</Animated.Text>
      </Animated.View>
      <Animated.View style={{ opacity: textOpacity, transform: [{ translateY: textShift }] }}>
        <Text style={styles.title}>
          Control<Text style={styles.titlePlus}>+</Text>
        </Text>
        <Text style={styles.tagline}>Ventas y stock para tu negocio</Text>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#2563EB',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 18,
  },
  glow: {
    position: 'absolute',
    width: 260,
    height: 260,
    borderRadius: 130,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  badge: {
    width: 108,
    height: 108,
    borderRadius: 32,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },
  mark: {
    color: '#2563EB',
    fontSize: 46,
    fontWeight: '800',
    marginTop: -2,
  },
  plus: {
    color: '#2563EB',
    fontSize: 28,
    fontWeight: '800',
    marginTop: -16,
  },
  title: {
    color: '#fff',
    fontSize: 32,
    fontWeight: '800',
    textAlign: 'center',
    letterSpacing: -0.6,
  },
  titlePlus: {
    color: '#BFDBFE',
  },
  tagline: {
    marginTop: 6,
    color: '#DBEAFE',
    fontSize: 15,
    textAlign: 'center',
  },
});
