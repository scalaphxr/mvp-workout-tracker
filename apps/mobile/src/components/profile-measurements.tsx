import { parseNumber } from '@mvp/domain';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { latestWeight } from '@/data/body';
import { useLocale } from '@/hooks/use-locale';
import { formatNumber } from '@/lib/format';
import { useLocal } from '@/lib/local';
import { heightLimits, inRange } from '@/lib/nutrition-targets';
import { usePreferences } from '@/lib/preferences';
import { useHeightFormat, useWeightFormat } from '@/lib/units';

import { Button } from './button';
import { ProfileRow } from './profile-layout';
import { ThemedText } from './themed-text';
import { Panel, TextField } from './ui';
import { WeightCard } from './weight-card';

export function ProfileMeasurements() {
  const { t } = useTranslation();
  const locale = useLocale();
  const savedHeight = usePreferences((state) => state.heightCm);
  const bodyFatPercent = usePreferences((state) => state.nutritionProfile?.bodyFatPercent);
  const setPreferences = usePreferences((state) => state.set);
  const weight = useLocal(latestWeight);
  const formatWeight = useWeightFormat();
  const formatHeight = useHeightFormat();
  const [height, setHeight] = useState<string | null>(null);
  const subtitle = [
    savedHeight !== null && formatHeight(savedHeight),
    weight !== null && t('profile.weightSummary', { weight: formatWeight(weight) }),
    bodyFatPercent !== undefined && t('nutritionSetup.bodyFatValue', { value: formatNumber(bodyFatPercent, locale) }),
  ].filter(Boolean).join(' · ');
  const value = parseNumber(height ?? '');
  const valid = inRange(value, heightLimits);
  const canSave = height !== null && (height.trim() === '' || valid);

  return (
    <>
      <ProfileRow icon="body-outline" title={t('stitch.measurements')} subtitle={subtitle || undefined}
        expanded={height !== null}
        onPress={() => setHeight(height === null ? (savedHeight === null ? '' : formatNumber(savedHeight, locale)) : null)} />
      {height !== null && (
        <>
          <Panel>
            <TextField label={t('stitch.height')} placeholder={t('stitch.height')} value={height}
              inputMode="decimal" maxLength={6} onChangeText={setHeight} />
            {height.trim() !== '' && !valid && <ThemedText type="small" themeColor="danger">
              {t('stitch.heightError', heightLimits)}
            </ThemedText>}
            <Button title={t('stitch.saveMeasurements')} disabled={!canSave} onPress={() => {
              setPreferences({ heightCm: valid ? value : null });
              setHeight(null);
            }} />
          </Panel>
          <WeightCard />
        </>
      )}
    </>
  );
}
