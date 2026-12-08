import type { Command } from '../../types';

/**
 * Palette commands. Titles never contain data; they only navigate to /finance (the gate asks to
 * unlock first when Finance is locked).
 */
export const expenseCommands: Command[] = [
  {
    id: 'finance.open',
    title: 'Open Finance',
    keywords: ['expenses', 'receipts', 'money'],
    run: ({ navigate }) => void navigate('/finance'),
  },
  {
    id: 'finance.addExpense',
    title: 'Add expense',
    keywords: ['finance', 'receipt', 'new', 'spend', 'refund'],
    // ExpensesPage reads ?add=1 once, focuses "What" and clears the parameter.
    run: ({ navigate }) => void navigate('/finance?add=1'),
  },
];
