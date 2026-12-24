import { CommonModule, CurrencyPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ChartData } from 'chart.js';
import { combineLatest } from 'rxjs';
import { ChartModule } from 'primeng/chart';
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
import { buildMonthlyLedger, monthLabel } from '../../core/utils/finance';

interface CapitalData {
  incomes: FixedIncome[];
  expenses: FixedExpense[];
  movements: Movement[];
  categories: Category[];
}

@Component({
  selector: 'app-capital-overview',
  standalone: true,
  imports: [CommonModule, FormsModule, CurrencyPipe, ChartModule, SelectModule, SkeletonModule],
  templateUrl: './capital-overview.component.html',
  styleUrl: './capital-overview.component.scss'
})
export class CapitalOverviewComponent {
  private readonly categoriesService = inject(CategoryService);
  private readonly incomesService = inject(IncomesService);
  private readonly expensesService = inject(ExpensesService);
  private readonly movementsService = inject(MovementsService);
  private readonly theme = inject(ThemeService);

  /** null mientras carga */
  readonly data = signal<CapitalData | null>(null);
  readonly loadError = signal(false);

  readonly selectedYear = signal<number | null>(null);
  readonly selectedCategory = signal<string | null>(null);

  // El resumen mensual se calcula aquí con los datos ya cargados, sin guardarlo en Firestore.
  private readonly ledger = computed(() => {
    const data = this.data();
    return data ? buildMonthlyLedger(data.incomes, data.expenses, data.movements) : [];
  });

  private readonly scopedLedger = computed(() => {
    const year = this.selectedYear();
    return year == null ? this.ledger() : this.ledger().filter((item) => item.monthKey.startsWith(`${year}-`));
  });

  readonly yearOptions = computed<Combobox<number | null>[]>(() => {
    const years = [...new Set(this.ledger().map((item) => Number(item.monthKey.slice(0, 4))))].reverse();
    return [{ label: 'Todos los años', value: null }, ...years.map((year) => ({ label: String(year), value: year }))];
  });

  readonly categoryOptions = computed<Combobox<string>[]>(() =>
    (this.data()?.categories ?? [])
      .filter((item) => item.type === 'expense')
      .map((item) => ({ label: item.name, value: item.id }))
  );

  readonly summary = computed(() => {
    const months = this.scopedLedger();
    const income = months.reduce((sum, item) => sum + item.income, 0);
    const expense = months.reduce((sum, item) => sum + item.expense, 0);
    const last = months[months.length - 1];

    return {
      income,
      expense,
      capital: income - expense,
      lastMonth: last ? last.income - last.expense : 0,
      average: months.length ? (income - expense) / months.length : 0
    };
  });

  /** El gráfico por categoría siempre muestra un solo año. */
  readonly chartYear = computed(() => this.selectedYear() ?? new Date().getFullYear());

  readonly trendData = computed<ChartData<'line'>>(() => {
    const colors = chartColors(this.theme.isDark());
    const months = this.scopedLedger();
    let capital = 0;
    let expense = 0;
    const line = (label: string, values: number[], color: string) => ({
      label,
      data: values,
      borderColor: color,
      backgroundColor: color,
      borderWidth: 2,
      pointRadius: months.length > 24 ? 0 : 4,
      tension: 0.25
    });

    return {
      labels: months.map((item) => monthLabel(item.monthKey)),
      datasets: [
        line('Capital acumulado', months.map((item) => (capital += item.income - item.expense)), colors.balance),
        line('Gastos acumulados', months.map((item) => (expense += item.expense)), colors.expense)
      ]
    };
  });

  readonly categoryBarsData = computed<ChartData<'bar'>>(() => {
    const data = this.data();
    const year = String(this.chartYear());
    const category = this.data()?.categories.find((item) => item.id === this.selectedCategory());
    const matches = (ref: string) => !category || ref === category.id || ref === category.name;
    const totals = new Array<number>(12).fill(0);
    const add = (date: string, amount: number) => {
      if (date.startsWith(`${year}-`)) {
        totals[Number(date.slice(5, 7)) - 1] += Number(amount ?? 0);
      }
    };

    for (const item of data?.movements ?? []) {
      if (item.type === 'expense' && matches(item.categoryId)) {
        add(item.date, item.amount);
      }
    }
    for (const item of data?.expenses ?? []) {
      if (item.active && matches(item.category)) {
        add(item.startDate, item.amount);
      }
    }

    return {
      labels: ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'],
      datasets: [
        {
          label: 'Gasto',
          data: totals,
          backgroundColor: chartColors(this.theme.isDark()).balance,
          borderRadius: 4,
          maxBarThickness: 40
        }
      ]
    };
  });

  readonly trendOptions = computed(() => moneyChartOptions(this.theme.isDark(), { legend: true }));
  readonly barOptions = computed(() => moneyChartOptions(this.theme.isDark()));

  constructor() {
    combineLatest([
      this.incomesService.getUserFixedIncomes$(),
      this.expensesService.getUserFixedExpenses$(),
      this.movementsService.getUserMovements$(),
      this.categoriesService.getUserCategories$()
    ])
      .pipe(takeUntilDestroyed())
      .subscribe({
        next: ([incomes, expenses, movements, categories]) =>
          this.data.set({ incomes, expenses, movements, categories }),
        error: (error) => {
          console.error('Error cargando capital acumulado', error);
          this.loadError.set(true);
        }
      });
  }
}
