import { Category, FixedExpense, FixedIncome, MonthlyLedger, Movement } from '../interfaces/movements';

export interface CategoryTotal {
  name: string;
  amount: number;
}

export const NO_CATEGORY = 'Sin categoría';

export function sumAmounts(items: { amount: number }[]): number {
  return items.reduce((total, item) => total + Number(item.amount ?? 0), 0);
}

export function periodTotals(incomes: FixedIncome[], expenses: FixedExpense[], movements: Movement[]) {
  const fixedIncome = sumAmounts(incomes.filter((item) => item.active));
  const fixedExpense = sumAmounts(expenses.filter((item) => item.active));
  const variableIncome = sumAmounts(movements.filter((item) => item.type === 'income'));
  const variableExpense = sumAmounts(movements.filter((item) => item.type === 'expense'));

  return {
    fixedIncome,
    fixedExpense,
    variableIncome,
    variableExpense,
    income: fixedIncome + variableIncome,
    expense: fixedExpense + variableExpense,
    net: fixedIncome + variableIncome - fixedExpense - variableExpense
  };
}

/** Devuelve una función que traduce el id de una categoría a su nombre. */
export function categoryNamer(categories: Category[]): (categoryRef: string) => string {
  const names = new Map(categories.map((category) => [category.id, category.name]));
  // Algunos gastos fijos editados quedaron guardados con el nombre en vez del id.
  for (const category of categories) {
    if (!names.has(category.name)) {
      names.set(category.name, category.name);
    }
  }

  return (categoryRef) => names.get(categoryRef) ?? NO_CATEGORY;
}

/** Total gastado por categoría (fijos activos + movimientos), de mayor a menor. */
export function expensesByCategory(
  expenses: FixedExpense[],
  movements: Movement[],
  categories: Category[]
): CategoryTotal[] {
  const nameOf = categoryNamer(categories);
  const totals = new Map<string, number>();
  const add = (categoryRef: string, amount: number) => {
    const name = nameOf(categoryRef);
    totals.set(name, (totals.get(name) ?? 0) + Number(amount ?? 0));
  };

  movements.filter((item) => item.type === 'expense').forEach((item) => add(item.categoryId, item.amount));
  expenses.filter((item) => item.active).forEach((item) => add(item.category, item.amount));

  return Array.from(totals, ([name, amount]) => ({ name, amount }))
    .filter((item) => item.amount > 0)
    .sort((a, b) => b.amount - a.amount);
}

/** Deja las categorías principales y agrupa el resto en "Otras". */
export function groupSmallCategories(totals: CategoryTotal[], max = 6): CategoryTotal[] {
  if (totals.length <= max) {
    return totals;
  }

  return [...totals.slice(0, max), { name: 'Otras', amount: sumAmounts(totals.slice(max)) }];
}

export function toMonthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export function monthLabel(monthKey: string): string {
  const [year, month] = monthKey.split('-').map(Number);
  return new Intl.DateTimeFormat('es-DO', { month: 'short', year: '2-digit' }).format(new Date(year, month - 1, 1));
}

/** Resumen mes a mes, desde el primer mes con datos hasta el actual. */
export function buildMonthlyLedger(
  incomes: FixedIncome[],
  expenses: FixedExpense[],
  movements: Movement[]
): MonthlyLedger[] {
  const months = new Map<string, MonthlyLedger>();
  const add = (date: string | undefined, income: number, expense: number) => {
    const monthKey = date?.slice(0, 7) ?? '';
    if (!/^\d{4}-\d{2}$/.test(monthKey)) {
      return;
    }

    const month = months.get(monthKey) ?? { monthKey, income: 0, expense: 0 };
    month.income += income;
    month.expense += expense;
    months.set(monthKey, month);
  };

  incomes.forEach((item) => add(item.startDate, item.active ? Number(item.amount ?? 0) : 0, 0));
  expenses.forEach((item) => add(item.startDate, 0, item.active ? Number(item.amount ?? 0) : 0));
  movements.forEach((item) => {
    const amount = Number(item.amount ?? 0);
    add(item.date, item.type === 'income' ? amount : 0, item.type === 'expense' ? amount : 0);
  });

  const currentMonth = toMonthKey(new Date());
  const firstMonth = [...months.keys(), currentMonth].sort()[0];
  const ledger: MonthlyLedger[] = [];
  const [year, month] = firstMonth.split('-').map(Number);

  for (const cursor = new Date(year, month - 1, 1); toMonthKey(cursor) <= currentMonth; cursor.setMonth(cursor.getMonth() + 1)) {
    const monthKey = toMonthKey(cursor);
    ledger.push(months.get(monthKey) ?? { monthKey, income: 0, expense: 0 });
  }

  return ledger;
}
