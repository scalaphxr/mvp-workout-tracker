import { Stack, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { NutritionSetupForm } from '@/components/nutrition-setup-form';

export default function NutritionSetupScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  return (
    <>
      <Stack.Screen options={{ title: t('nutritionSetup.title') }} />
      <NutritionSetupForm onSave={() => {
        if (router.canGoBack()) router.back();
        else router.replace('/food');
      }} />
    </>
  );
}
