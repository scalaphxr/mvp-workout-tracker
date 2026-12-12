import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, type NativeStackHeaderProps, Stack, ThemeProvider, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState, Platform } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import { EmptyState } from '@/components/empty-state';
import { MotionProvider } from '@/components/motion';
import { ScreenHeader } from '@/components/screen-header';
import { Colors, Spacing, Typeface } from '@/constants/theme';
import { listCustomExercises } from '@/data/custom-exercises';
import { WorkoutImportDriver } from '@/dev/workout-import-driver';
import { useColorScheme } from '@/hooks/use-color-scheme';
import i18n from '@/i18n';
import { useAuthStore } from '@/lib/auth-store';
import { setCustomExercises, syncCatalog, useCatalog } from '@/lib/catalog';
import { dataReady } from '@/lib/db';
import { ensureDefaultGym } from '@/lib/gym';
import { useReminderDriver, useWeightReminderNavigation } from '@/lib/reminders';
import { loadSyncInfo, syncNow } from '@/lib/sync';
import { FoodAccountDriver } from '@/hooks/use-food-account';

const queryClient = new QueryClient();

export const unstable_settings = { anchor: '(tabs)' };

/** Once per launch: picks up a newer exercise catalog when the server is reachable. */
function CatalogSync() {
  useQuery({ queryKey: ['catalog-sync'], queryFn: syncCatalog, staleTime: Infinity, retry: false });
  return null;
}

/** The faces of the navigation: header titles and back labels in the body face. */
const navigationFonts = {
  regular: { fontFamily: Typeface.regular, fontWeight: 'normal' as const },
  medium: { fontFamily: Typeface.medium, fontWeight: 'normal' as const },
  bold: { fontFamily: Typeface.semibold, fontWeight: 'normal' as const },
  heavy: { fontFamily: Typeface.bold, fontWeight: 'normal' as const },
};

/** The headers and backgrounds of the navigation take the app's colours: a header melts into its screen. */
const navigationThemes = {
  light: {
    ...DefaultTheme,
    fonts: navigationFonts,
    colors: {
      ...DefaultTheme.colors,
      primary: Colors.light.accent,
      background: Colors.light.background,
      card: Colors.light.background,
      text: Colors.light.text,
      border: Colors.light.separator,
    },
  },
  dark: {
    ...DarkTheme,
    fonts: navigationFonts,
    colors: {
      ...DarkTheme.colors,
      primary: Colors.dark.accent,
      background: Colors.dark.background,
      card: Colors.dark.background,
      text: Colors.dark.text,
      border: Colors.dark.separator,
    },
  },
};

function StackHeader({ navigation, options, route, back }: NativeStackHeaderProps) {
  const router = useRouter();
  const showHelp = ['sign-in', 'questionnaire', 'import-text', 'code', 'support'].includes(route.name);
  const isModal = options.presentation === 'modal';
  return (
    <ScreenHeader
      title={options.title ?? ''}
      onBack={back ? () => navigation.goBack() : () => router.replace('/')}
      safeTop={Platform.OS !== 'ios' || !isModal}
      topSpacing={isModal ? Spacing.lg : 0}
      backInTitle={isModal}
      showHelp={showHelp}
    />
  );
}

/**
 * Sync runs in the background and never blocks a screen: at launch, after signing in, and
 * whenever the app comes back to the foreground.
 */
function SyncDriver() {
  const signedIn = useAuthStore((state) => state.session !== null);

  useEffect(() => {
    if (!signedIn) return;
    void syncNow();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void syncNow();
    });
    return () => subscription.remove();
  }, [signedIn]);

  return null;
}

/** Reminders follow the data; rendered once the database is open. */
function ReminderDriver() {
  useReminderDriver();
  useWeightReminderNavigation();
  return null;
}

/** The phone database opens and migrates before the first screen is drawn. */
function useDatabase(): 'opening' | 'ready' | 'failed' {
  const [state, setState] = useState<'opening' | 'ready' | 'failed'>('opening');

  useEffect(() => {
    let mounted = true;
    void dataReady.then((ctx) => {
      if (!mounted) return;
      setCustomExercises(listCustomExercises(ctx));
      ensureDefaultGym(ctx, useCatalog.getState().catalog, i18n.t('gym.defaultName'));
      loadSyncInfo();
      setState('ready');
    }).catch((error: unknown) => {
      console.error(error);
      if (mounted) setState('failed');
    });
    return () => {
      mounted = false;
    };
  }, []);

  return state;
}

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const reduceMotion = useReducedMotion();
  const { t } = useTranslation();
  const database = useDatabase();
  // A face that failed to load falls back to the system one: the app still opens.
  const [fontsLoaded, fontsFailed] = useFonts({
    [Typeface.display]: require('@/assets/fonts/Unbounded-SemiBold.ttf'),
    [Typeface.regular]: require('@/assets/fonts/SourceSans3-Regular.ttf'),
    [Typeface.medium]: require('@/assets/fonts/SourceSans3-Medium.ttf'),
    [Typeface.semibold]: require('@/assets/fonts/SourceSans3-Semibold.ttf'),
    [Typeface.bold]: require('@/assets/fonts/SourceSans3-Bold.ttf'),
  });

  if (database === 'opening' || (!fontsLoaded && !fontsFailed)) return null;
  if (database === 'failed') {
    return <EmptyState title={t('errors.databaseTitle')} text={t('errors.databaseText')} />;
  }

  return (
    <QueryClientProvider client={queryClient}>
      <CatalogSync />
      <SyncDriver />
      <FoodAccountDriver />
      {__DEV__ && <WorkoutImportDriver />}
      <ReminderDriver />
      <MotionProvider>
        <ThemeProvider value={colorScheme === 'dark' ? navigationThemes.dark : navigationThemes.light}>
          <Stack
            screenOptions={{
              animation: reduceMotion || Platform.OS === 'web' ? 'none' : undefined,
              header: (props) => <StackHeader {...props} />,
            }}>
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="onboarding" options={{ headerShown: false, gestureEnabled: false }} />
            <Stack.Screen
              name="sign-in"
              options={{ presentation: 'modal', title: t('signIn.title') }}
            />
            <Stack.Screen
              name="exercise-filters"
              options={{ presentation: 'modal', title: t('filters.title') }}
            />
            {/* The name of the exercise is the heading of the screen itself. */}
            <Stack.Screen name="exercise/[id]" options={{ title: '' }} />
            <Stack.Screen name="exercise-picker" options={{ title: t('picker.title') }} />
            <Stack.Screen name="custom-exercise" options={{ title: t('customExercise.title') }} />
            <Stack.Screen name="gym/index" options={{ title: t('gym.title') }} />
            <Stack.Screen name="gym/[id]" options={{ title: t('screenHeader.gymSettings') }} />
            <Stack.Screen name="programs" options={{ headerShown: false }} />
            <Stack.Screen name="program/[id]" options={{ title: t('screenHeader.program') }} />
            <Stack.Screen name="program/item/[id]" options={{ title: t('screenHeader.exerciseSettings') }} />
            <Stack.Screen name="program/replace/[id]" options={{ title: t('replace.title') }} />
            <Stack.Screen name="program/share/[id]" options={{ title: t('share.title') }} />
            <Stack.Screen name="code" options={{ title: t('code.title') }} />
            <Stack.Screen name="workout/[id]" options={{ headerShown: false }} />
            <Stack.Screen
              name="workout/replace/[id]"
              options={{ title: t('workout.replaceAction') }}
            />
            <Stack.Screen name="workout/summary/[id]" options={{ title: t('summary.title') }} />
            <Stack.Screen name="report" options={{ title: t('report.title') }} />
            <Stack.Screen name="questionnaire" options={{ title: t('questionnaire.title') }} />
            <Stack.Screen name="focus/index" options={{ title: t('focus.title') }} />
            <Stack.Screen name="focus/workout" options={{ title: t('focus.workoutTitle') }} />
            <Stack.Screen name="import-text" options={{ title: t('importText.title') }} />
            <Stack.Screen name="activity" options={{ title: '' }} />
            <Stack.Screen name="calendar" options={{ presentation: 'modal', headerShown: false }} />
            <Stack.Screen name="food-offline" options={{ title: t('food.title') }} />
            <Stack.Screen name="week/[date]" options={{ title: t('week.title') }} />
            <Stack.Screen name="support" options={{ title: t('support.title') }} />
            <Stack.Screen name="help" options={{ title: t('stitch.help') }} />
            <Stack.Screen name="reminders" options={{ title: t('stitch.notifications') }} />
            <Stack.Screen name="log-weight" options={{ presentation: 'transparentModal', headerShown: false,
              gestureEnabled: false, animation: reduceMotion || Platform.OS === 'web' ? 'none' : 'fade' }} />
            <Stack.Screen name="dev-import" options={{ title: 'Импорт тренировок' }} />
            <Stack.Screen name="interval/index" options={{ title: t('interval.title') }} />
            <Stack.Screen name="interval/preset" options={{ title: '' }} />
            <Stack.Screen name="interval/run" options={{ title: t('screenHeader.timerRun') }} />
          </Stack>
          <StatusBar style={colorScheme === 'dark' ? 'light' : 'dark'} />
        </ThemeProvider>
      </MotionProvider>
    </QueryClientProvider>
  );
}
