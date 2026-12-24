import { CurrencyPipe, DatePipe, DecimalPipe } from '@angular/common';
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
import {
  categoryNamer,
  expensesByCategory,
  groupSmallCategories,
  monthLabel,
  periodTotals,
  toMonthKey
} from '../../core/utils/finance';

type Period = 'month' | 'last3' | 'last6' | 'last12' | 'year' | 'lastYear' | 'custom';

const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

interface AnalyticsData {
  monthKeys: string[];
  incomes: FixedIncome[];
  movements: Movement[];
  expenses: FixedExpense[];
  categories: Category[];
}

@Component({
  selector: 'app-analytics',
  standalone: true,
  imports: [
    FormsModule,
    CurrencyPipe,
    DatePipe,
    DecimalPipe,
    ChartModule,
    DatePickerModule,
    SelectModule,
    SkeletonModule
  ],
  templateUrl: './analytics.component.html',
  styleUrl: './analytics.component.scss'
})
export class AnalyticsComponent {
  private readonly incomesService = inject(IncomesService);
  private readonly movementsService = inject(MovementsService);
  private readonly expensesService = inject(ExpensesService);
  private readonly categoriesService = inject(CategoryService);
  private readonly theme = inject(ThemeService);

  readonly today = new Date();
  readonly period = signal<Period>('last6');
  readonly periodOptions: Combobox<Period>[] = [
    { label: 'Este mes', value: 'month' },
    { label: 'Últimos 3 meses', value: 'last3' },
    { label: 'Últimos 6 meses', value: 'last6' },
    { label: 'Últimos 12 meses', value: 'last12' },
    { label: 'Este año', value: 'year' },
    { label: 'Año pasado', value: 'lastYear' },
    { label: 'Elegir meses…', value: 'custom' }
  ];

  /** Primer y último mes consultados. */
  private readonly range = signal(this.presetRange('last6'));
  /** Lo que se está marcando en el calendario; el segundo mes es null hasta elegirlo. */
  readonly customRange = signal<(Date | null)[]>([]);

  /** null mientras carga */
  readonly data = signal<AnalyticsData | null>(null);
  readonly loadError = signal(false);

  private readonly monthKeys = computed(() => {
    const [start, end] = this.range();
    const size = (end.getFullYear() - start.getFullYear()) * 12 + end.getMonth() - start.getMonth() + 1;
    return Array.from({ length: size }, (_, index) =>
      toMonthKey(new Date(start.getFullYear(), start.getMonth() + index, 1))
    );
  });

  readonly totals = computed(() => {
    const data = this.data();
    return periodTotals(data?.incomes ?? [], data?.expenses ?? [], data?.movements ?? []);
  });
  readonly savingRate = computed(() => {
    const { income, net } = this.totals();
    return income > 0 ? (net / income) * 100 : 0;
  });

  private readonly colors = computed(() => chartColors(this.theme.isDark()));

  /** Los mismos datos separados por mes. */
  private readonly months = computed(() => {
    const data = this.data();
    return (data?.monthKeys ?? []).map((key) => {
      const incomes = data!.incomes.filter((item) => item.startDate.startsWith(key));
      const expenses = data!.expenses.filter((item) => item.startDate.startsWith(key));
      const movements = data!.movements.filter((item) => item.date.startsWith(key));
      return {
        label: monthLabel(key),
        totals: periodTotals(incomes, expenses, movements),
        categories: new Map(
          expensesByCategory(expenses, movements, data!.categories).map((item) => [item.name, item.amount])
        )
      };
    });
  });

  /** Los meses vacíos no cuentan, para que el promedio no salga más bajo de lo real. */
  readonly monthsWithData = computed(
    () => this.months().filter(({ totals }) => totals.income > 0 || totals.expense > 0).length
  );

  readonly trendData = computed<ChartData<'bar' | 'line'>>(() => {
    const months = this.months();
    const colors = this.colors();
    const bar = (label: string, data: number[], color: string) => ({
      type: 'bar' as const,
      label,
      data,
      backgroundColor: color,
      borderRadius: 4,
      maxBarThickness: 36,
      order: 1
    });

    return {
      labels: months.map((month) => month.label),
      datasets: [
        bar('Ingresos', months.map(({ totals }) => totals.income), colors.income),
        bar('Gastos', months.map(({ totals }) => totals.expense), colors.expense),
        {
          type: 'line' as const,
          label: 'Balance',
          data: months.map(({ totals }) => totals.net),
          borderColor: colors.balance,
          backgroundColor: colors.balance,
          borderWidth: 2,
          pointRadius: 4,
          order: 0
        }
      ]
    };
  });

  readonly categoryTrendData = computed<ChartData<'bar'>>(() => {
    const months = this.months();
    const { categories, other, surface } = this.colors();
    const top = groupSmallCategories(this.categoryBreakdown(), 5);
    const topNames = top.slice(0, 5).map((item) => item.name);
    const style = { borderColor: surface, borderWidth: 1, borderRadius: 4, maxBarThickness: 56 };

    const datasets = topNames.map((name, index) => ({
      label: name,
      data: months.map((month) => month.categories.get(name) ?? 0),
      backgroundColor: categories[index],
      ...style
    }));
    if (top.length > 5) {
      datasets.push({
        label: 'Otras',
        data: months.map(
          (month) => month.totals.expense - topNames.reduce((sum, name) => sum + (month.categories.get(name) ?? 0), 0)
        ),
        backgroundColor: other,
        ...style
      });
    }

    return { labels: months.map((month) => month.label), datasets };
  });

  private readonly expenseMovements = computed(() =>
    (this.data()?.movements ?? []).filter((item) => item.type === 'expense')
  );

  readonly weekdayData = computed<ChartData<'bar'>>(() => {
    const totals = new Array<number>(7).fill(0);
    for (const item of this.expenseMovements()) {
      const [year, month, day] = item.date.slice(0, 10).split('-').map(Number);
      totals[(new Date(year, month - 1, day).getDay() + 6) % 7] += Number(item.amount ?? 0);
    }

    return {
      labels: WEEKDAYS,
      datasets: [{ data: totals, backgroundColor: this.colors().balance, borderRadius: 4, maxBarThickness: 48 }]
    };
  });

  readonly largestExpenses = computed(() => {
    const nameOf = categoryNamer(this.data()?.categories ?? []);
    return [...this.expenseMovements()]
      .sort((a, b) => Number(b.amount) - Number(a.amount))
      .slice(0, 6)
      .map((item) => ({ ...item, categoryName: nameOf(item.categoryId) }));
  });

  readonly fixedVsVariableData = computed<ChartData<'bar'>>(() => {
    const totals = this.totals();
    const { categories, surface } = this.colors();
    const style = { borderColor: surface, borderWidth: 1, borderRadius: 4, maxBarThickness: 64 };

    return {
      labels: ['Ingresos', 'Gastos'],
      datasets: [
        { label: 'Fijos', data: [totals.fixedIncome, totals.fixedExpense], backgroundColor: categories[0], ...style },
        { label: 'Variables', data: [totals.variableIncome, totals.variableExpense], backgroundColor: categories[1], ...style }
      ]
    };
  });

  readonly categoryBreakdown = computed(() => {
    const data = this.data();
    const totals = data ? expensesByCategory(data.expenses, data.movements, data.categories) : [];
    const total = this.totals().expense;
    return totals.map((item) => ({ ...item, percent: (item.amount / total) * 100 }));
  });

  readonly trendOptions = computed(() => moneyChartOptions(this.theme.isDark(), { legend: true }));
  readonly weekdayOptions = computed(() => moneyChartOptions(this.theme.isDark()));
  readonly stackedOptions = computed(() => moneyChartOptions(this.theme.isDark(), { legend: true, stacked: true }));

  constructor() {
    // Una consulta por colección para todo el rango, sin importar cuántos meses abarque.
    const period$ = toObservable(this.monthKeys).pipe(
      switchMap((monthKeys) => {
        const start = monthKeys[0];
        const end = monthKeys[monthKeys.length - 1];

        return combineLatest([
          this.incomesService.getUserFixedIncomesByRange$(start, end),
          this.movementsService.getUserMovementsByRange$(start, end),
          this.expensesService.getUserFixedExpensesByRange$(start, end)
        ]).pipe(
          map(([incomes, movements, expenses]) => ({ monthKeys, incomes, movements, expenses })),
          startWith(null)
        );
      })
    );

    combineLatest([this.categoriesService.getUserCategories$(), period$])
      .pipe(
        map(([categories, period]) => (period ? { ...period, categories } : null)),
        catchError((error) => {
          console.error('Error cargando analítica', error);
          this.loadError.set(true);
          return of(null);
        }),
        takeUntilDestroyed()
      )
      .subscribe((data) => this.data.set(data));
  }

  onPeriodChange(period: Period): void {
    this.period.set(period);
    if (period === 'custom') {
      this.customRange.set([...this.range()]);
    } else {
      this.range.set(this.presetRange(period));
    }
  }

  onCustomRangeChange(range: (Date | null)[] | null): void {
    this.customRange.set(range ?? []);
    const [start, end] = range ?? [];
    if (start && end) {
      this.range.set([start, end]);
    }
  }

  private presetRange(period: Exclude<Period, 'custom'>): [Date, Date] {
    const year = this.today.getFullYear();
    const month = this.today.getMonth();
    const current = new Date(year, month, 1);

    switch (period) {
      case 'month':
        return [current, current];
      case 'last3':
        return [new Date(year, month - 2, 1), current];
      case 'last6':
        return [new Date(year, month - 5, 1), current];
      case 'last12':
        return [new Date(year, month - 11, 1), current];
      case 'year':
        return [new Date(year, 0, 1), current];
      case 'lastYear':
        return [new Date(year - 1, 0, 1), new Date(year - 1, 11, 1)];
    }
  }
}
