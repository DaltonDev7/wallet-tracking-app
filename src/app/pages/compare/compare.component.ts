import { CurrencyPipe, NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ChartData } from 'chart.js';
import { catchError, combineLatest, map, of, startWith, switchMap } from 'rxjs';
import { ChartModule } from 'primeng/chart';
import { DatePickerModule } from 'primeng/datepicker';
import { SelectModule } from 'primeng/select';
import { SkeletonModule } from 'primeng/skeleton';

import { Combobox } from '../../core/interfaces/combobox';
import { Category, FixedExpense, FixedIncome, Movement } from '../../core/interfaces/movements';
import { CategoryService } from '../../core/services/category.service';
import { ExpensesService } from '../../core/services/expenses.service';
import { IncomesService } from '../../core/services/incomes.service';
import { MovementsService } from '../../core/services/movement.service';
import { ThemeService } from '../../core/services/theme.service';
import { chartColors, moneyChartOptions } from '../../core/utils/charts';
import { expensesByCategory, periodTotals, toMonthKey } from '../../core/utils/finance';

interface MonthData {
  monthKey: string;
  incomes: FixedIncome[];
  expenses: FixedExpense[];
  movements: Movement[];
}

interface CompareData {
  current: MonthData;
  base: MonthData;
  categories: Category[];
}

const dayOf = (movement: Movement) => Number(movement.date.slice(8, 10));

function longMonth(monthKey: string): string {
  const [year, month] = monthKey.split('-').map(Number);
  const name = new Intl.DateTimeFormat('es-DO', { month: 'long' }).format(new Date(year, month - 1, 1));
  return year === new Date().getFullYear() ? name : `${name} ${year}`;
}

/** Cambio de un monto contra el mes base. percent es null si antes no había nada. */
function compare(current: number, base: number) {
  const diff = current - base;
  return { current, base, diff, percent: base > 0 ? Math.round((diff / base) * 100) : null };
}

@Component({
  selector: 'app-compare',
  standalone: true,
  imports: [
    CurrencyPipe,
    NgTemplateOutlet,
    FormsModule,
    ChartModule,
    DatePickerModule,
    SelectModule,
    SkeletonModule
  ],
  templateUrl: './compare.component.html'
})
export class CompareComponent {
  private readonly incomesService = inject(IncomesService);
  private readonly movementsService = inject(MovementsService);
  private readonly expensesService = inject(ExpensesService);
  private readonly categoriesService = inject(CategoryService);
  private readonly theme = inject(ThemeService);

  readonly today = new Date();
  readonly selectedMonth = signal(new Date());
  readonly monthsBack = signal(1);
  readonly baseOptions: Combobox<number>[] = [
    { label: 'Contra el mes anterior', value: 1 },
    { label: 'Contra el año pasado', value: 12 }
  ];

  /** null mientras carga */
  readonly data = signal<CompareData | null>(null);
  readonly loadError = signal(false);

  private readonly monthKeys = computed(() => {
    const month = this.selectedMonth();
    return {
      current: toMonthKey(month),
      base: toMonthKey(new Date(month.getFullYear(), month.getMonth() - this.monthsBack(), 1))
    };
  });

  readonly currentLabel = computed(() => longMonth(this.monthKeys().current));
  readonly baseLabel = computed(() => longMonth(this.monthKeys().base));

  /** Si el mes sigue en curso, solo se comparan los días ya transcurridos. */
  readonly cutDay = computed(() => (this.monthKeys().current === toMonthKey(this.today) ? this.today.getDate() : null));

  private readonly months = computed(() => {
    const data = this.data();
    if (!data) {
      return null;
    }

    const lastDay = this.cutDay() ?? 31;
    const cut = (month: MonthData) => ({
      ...month,
      movements: month.movements.filter((item) => dayOf(item) <= lastDay)
    });
    return { current: cut(data.current), base: cut(data.base), categories: data.categories };
  });

  readonly summary = computed(() => {
    const months = this.months();
    if (!months) {
      return null;
    }

    const totals = (month: MonthData) => periodTotals(month.incomes, month.expenses, month.movements);
    const current = totals(months.current);
    const base = totals(months.base);
    return {
      income: compare(current.income, base.income),
      expense: compare(current.expense, base.expense),
      net: compare(current.net, base.net)
    };
  });

  /** Todas las categorías con gasto en alguno de los dos meses, primero las que más cambiaron. */
  readonly categories = computed(() => {
    const months = this.months();
    if (!months) {
      return [];
    }

    const totals = (month: MonthData) =>
      new Map(expensesByCategory(month.expenses, month.movements, months.categories).map((item) => [item.name, item.amount]));
    const current = totals(months.current);
    const base = totals(months.base);
    const max = Math.max(...current.values(), ...base.values());

    return [...new Set([...current.keys(), ...base.keys()])]
      .map((name) => {
        const change = compare(current.get(name) ?? 0, base.get(name) ?? 0);
        return { name, ...change, currentWidth: (change.current / max) * 100, baseWidth: (change.base / max) * 100 };
      })
      .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
  });

  readonly increases = computed(() => this.categories().filter((item) => item.diff > 0).slice(0, 3));
  readonly decreases = computed(() => this.categories().filter((item) => item.diff < 0).slice(0, 3));

  readonly dailyData = computed<ChartData<'line'>>(() => {
    const data = this.data();
    const colors = chartColors(this.theme.isDark());
    const days = Array.from({ length: 31 }, (_, index) => index + 1);
    const accumulated = (movements: Movement[], lastDay: number) => {
      const perDay = new Array<number>(32).fill(0);
      movements
        .filter((item) => item.type === 'expense')
        .forEach((item) => (perDay[dayOf(item)] += Number(item.amount ?? 0)));

      let total = 0;
      return days.map((day) => (day <= lastDay ? (total += perDay[day]) : null));
    };
    const daysIn = (monthKey: string) => {
      const [year, month] = monthKey.split('-').map(Number);
      return new Date(year, month, 0).getDate();
    };
    const line = (label: string, values: (number | null)[], color: string) => ({
      label,
      data: values,
      borderColor: color,
      backgroundColor: color,
      borderWidth: 2,
      pointRadius: 0,
      pointHoverRadius: 5
    });

    return {
      labels: days,
      datasets: data
        ? [
            line(
              this.currentLabel(),
              accumulated(data.current.movements, this.cutDay() ?? daysIn(data.current.monthKey)),
              colors.balance
            ),
            line(this.baseLabel(), accumulated(data.base.movements, daysIn(data.base.monthKey)), colors.other)
          ]
        : []
    };
  });
  readonly dailyOptions = computed(() => moneyChartOptions(this.theme.isDark(), { legend: true }));

  constructor() {
    const months$ = toObservable(this.monthKeys).pipe(
      switchMap(({ current, base }) =>
        combineLatest([this.loadMonth(current), this.loadMonth(base)]).pipe(
          map(([currentMonth, baseMonth]) => ({ current: currentMonth, base: baseMonth })),
          startWith(null)
        )
      )
    );

    combineLatest([this.categoriesService.getUserCategories$(), months$])
      .pipe(
        map(([categories, months]) => (months ? { ...months, categories } : null)),
        catchError((error) => {
          console.error('Error cargando la comparación', error);
          this.loadError.set(true);
          return of(null);
        }),
        takeUntilDestroyed()
      )
      .subscribe((data) => this.data.set(data));
  }

  abs(value: number): number {
    return Math.abs(value);
  }

  private loadMonth(monthKey: string) {
    return combineLatest([
      this.incomesService.getUserFixedIncomesByMonth$(monthKey),
      this.expensesService.getUserFixedExpensesByMonth$(monthKey),
      this.movementsService.getUserMovementsByMonth$(monthKey)
    ]).pipe(map(([incomes, expenses, movements]): MonthData => ({ monthKey, incomes, expenses, movements })));
  }
}
