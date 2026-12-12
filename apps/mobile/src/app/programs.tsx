import { Redirect } from 'expo-router';

export default function ProgramsLink() {
  return <Redirect href={{ pathname: '/exercises', params: { section: 'programs' } }} />;
}
