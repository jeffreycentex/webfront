import type { Command } from '../types';

export const mileageCommands: Command[] = [
  {
    id: 'mileage.open',
    title: 'Log a trip',
    keywords: ['mileage', 'miles', 'drive', 'trip'],
    run: ({ navigate }) => void navigate('/mileage'),
  },
];
