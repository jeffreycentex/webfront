import type { Command } from '../types';

export const marsCommands: Command[] = [
  {
    id: 'mars.open',
    title: 'MARS net log',
    keywords: ['mars', 'net', 'check in', 'radio', 'ncs'],
    run: ({ navigate }) => void navigate('/mars'),
  },
];
