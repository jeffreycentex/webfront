import { FinanceGate } from './lock/FinanceGate';
import { ExpensesPage } from './expenses/ExpensesPage';

/** /finance: the expenses page, behind the Finance screen lock. */
export function FinancePage() {
  return (
    <FinanceGate>
      <ExpensesPage />
    </FinanceGate>
  );
}
