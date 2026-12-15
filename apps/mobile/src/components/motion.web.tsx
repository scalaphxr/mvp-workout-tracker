import { useIsFocused } from 'expo-router';
import { AnimatePresence, LayoutGroup, motion, MotionConfig, type Transition, useReducedMotion } from 'motion/react';
import { type CSSProperties, type PropsWithChildren, useId } from 'react';
import { Pressable, type PressableProps } from 'react-native';

import { Radius, Spacing } from '@/constants/theme';
import { motionTokens, revealDelay } from '@/lib/motion';

import { ScrollMotionProvider } from './scroll-motion';
import { ThemedText, type ThemedTextProps } from './themed-text';

const transition: Transition = { ...motionTokens.transition, ease: [...motionTokens.transition.ease] };
const progressTransition: Transition = { ...transition, type: 'tween', duration: motionTokens.progressDuration };

export function MotionProvider({ children }: PropsWithChildren) {
  return (
    <MotionConfig reducedMotion="user" transition={transition}>
      <ScrollMotionProvider>{children}</ScrollMotionProvider>
    </MotionConfig>
  );
}

export function PageTransition({ children, transitionKey, direction = 1, fill = true }:
  PropsWithChildren<{ transitionKey?: string; direction?: 1 | -1; fill?: boolean }>) {
  const focused = useIsFocused();
  const reduced = useReducedMotion();

  return (
    <AnimatePresence mode="popLayout">
      <motion.div
        key={transitionKey}
        style={fill ? styles.page : styles.content}
        inert={!focused}
        initial={reduced ? false : { opacity: 0, x: direction * motionTokens.distance }}
        animate={reduced || focused ? { opacity: 1, x: 0 } : { opacity: 0, x: -motionTokens.distance }}
        exit={reduced ? undefined : { opacity: 0, x: -direction * motionTokens.distance }}>
        {children}
      </motion.div>
    </AnimatePresence>
  );
}

export function ScrollReveal({ children, index = 0 }: PropsWithChildren<{ index?: number }>) {
  const reduced = useReducedMotion();
  if (reduced) return <>{children}</>;

  return (
    <motion.div
      style={styles.reveal}
      initial={{ opacity: 0, y: motionTokens.distance }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      transition={{ ...transition, delay: revealDelay(index) }}>
      {children}
    </motion.div>
  );
}

export function AnimatedNumber({ value, children, ...props }: ThemedTextProps & { value: string }) {
  const reduced = useReducedMotion();
  return (
    <motion.div key={value} style={styles.reveal} initial={reduced ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}>
      <ThemedText type="metric" numberOfLines={1} {...props}>{value}{children}</ThemedText>
    </motion.div>
  );
}

export function AnimatedProgressBar({ progress, color }: { progress: number; color: string }) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      style={{ ...styles.fill, backgroundColor: color }}
      initial={reduced ? false : { scaleX: 0 }}
      animate={{ scaleX: progress }}
      transition={reduced ? { type: false } : progressTransition}
    />
  );
}

export function AnimatedProgressPath({ path, progress, color, width }: Readonly<{
  path: string; length: number; progress: number; color: string; width: number;
}>) {
  const reduced = useReducedMotion();
  return (
    <motion.path
      d={path} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round"
      initial={reduced ? false : { pathLength: 0 }}
      animate={{ pathLength: progress }}
      transition={reduced ? { type: false } : progressTransition}
    />
  );
}

export function MotionPressable({ stretch, ...props }: PressableProps & { stretch?: boolean }) {
  const reduced = useReducedMotion();
  return (
    <motion.div style={stretch ? { ...styles.pressable, flex: 1 } : styles.pressable} tabIndex={-1}
      whileTap={reduced || props.disabled ? undefined : { scale: motionTokens.pressScale, transition: { duration: 0 } }}
      transition={motionTokens.spring}>
      <Pressable {...props} />
    </motion.div>
  );
}

export function ActiveIndicatorGroup({ children }: PropsWithChildren) {
  const id = useId();
  return <LayoutGroup id={id}>{children}</LayoutGroup>;
}

export function ActiveIndicator({ color, layoutId }: { layoutId: string; color: string }) {
  const reduced = useReducedMotion();
  return <motion.div aria-hidden style={{ ...styles.indicator, backgroundColor: color }}
    layoutId={reduced ? undefined : layoutId} transition={motionTokens.spring} />;
}

const styles = {
  page: { display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0, minHeight: 0, overflowX: 'clip' },
  content: { display: 'flex', flexDirection: 'column', minWidth: 0, position: 'relative' },
  reveal: { display: 'flex', flexDirection: 'column', minWidth: 0 },
  fill: { height: '100%', width: '100%', transformOrigin: 'left center', borderRadius: Radius.control },
  pressable: { display: 'flex', flexDirection: 'column', minWidth: 0, maxWidth: '100%' },
  indicator: { position: 'absolute', bottom: 0, left: Spacing.sm, right: Spacing.sm, height: Spacing.xs,
    borderRadius: Radius.control, pointerEvents: 'none' },
} satisfies Record<string, CSSProperties>;
