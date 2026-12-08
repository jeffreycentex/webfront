import type { Command } from '../../types';

/** Palette commands. Titles must not reveal data; they only navigate to /finance. */
export const expenseCommands: Command[] = [
  {
    id: 'finance.open',
    title: 'Open Finance',
    keywords: ['expenses', 'receipts', 'money'],
    run: ({ navigate }) => void navigate('/finance'),
  },
];
