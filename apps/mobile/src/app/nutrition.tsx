import { Redirect, useLocalSearchParams } from 'expo-router';

export default function NutritionLink() {
  const { date } = useLocalSearchParams<{ date?: string }>();
  return <Redirect href={date ? { pathname: '/food', params: { date } } : '/food'} />;
}
