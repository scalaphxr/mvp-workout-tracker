import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/button';
import { LinkRow, Panel, Screen } from '@/components/ui';
import { createGymProfile, getGymEquipment, listGymProfiles } from '@/data/gym';
import { useCatalog } from '@/lib/catalog';
import { presetSelection } from '@/lib/gym';
import { mutate, useLocal } from '@/lib/local';

export default function GymProfilesScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { catalog } = useCatalog();
  const profiles = useLocal((ctx) =>
    listGymProfiles(ctx).map((profile) => ({
      profile,
      equipment: getGymEquipment(ctx, profile.id).length,
    })),
  );

  const open = (id: string) => router.push({ pathname: '/gym/[id]', params: { id } });

  const add = () => {
    const profile = mutate((ctx) =>
      createGymProfile(ctx, {
        name: t('gym.newName'),
        location_type: 'home',
        equipment: presetSelection(catalog, 'home'),
      }),
    );
    open(profile.id);
  };

  const primary = profiles.find(({ profile }) => profile.is_default);
  const others = profiles.filter((entry) => entry !== primary);
  const renderPlace = ({ profile, equipment }: (typeof profiles)[number]) => (
    <LinkRow
      key={profile.id}
      icon={profile.location_type === 'gym' ? 'business-outline' :
        profile.location_type === 'outdoor' ? 'leaf-outline' : 'home-outline'}
      title={profile.name}
      subtitle={`${t(`gym.location.${profile.location_type}`)} · ${t('gym.equipment', { count: equipment })}`}
      onPress={() => open(profile.id)}
    />
  );

  return (
    <Screen>
      {primary && (
        <Panel title={t('gym.primaryPlace')}>{renderPlace(primary)}</Panel>
      )}
      {others.length > 0 && (
        <Panel title={t('gym.otherPlaces')}>{others.map(renderPlace)}</Panel>
      )}
      <Button title={t('gym.add')} onPress={add} />
    </Screen>
  );
}
