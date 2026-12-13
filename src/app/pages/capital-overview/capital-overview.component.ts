import { CommonModule, CurrencyPipe } from '@angular/common';
import { Component, DestroyRef, inject, OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ChartData, ChartOptions } from 'chart.js';
import { combineLatest } from 'rxjs';
import { CardModule } from 'primeng/card';
import { ChartModule } from 'primeng/chart';
import { SelectModule } from 'primeng/select';
import { FixedExpense, MonthlyLedger, Movement } from '../../core/interfaces/movements';
import { Combobox } from '../../core/interfaces/combobox';
import { CategoryService } from '../../core/services/category.service';
import { ExpensesService } from '../../core/services/expenses.service';
import { MonthlyLedgerService } from '../../core/services/monthly-ledger.service';
import { MovementsService } from '../../core/services/movement.service';

@Component({
  selector: 'app-capital-overview',
  standalone: true,
  imports: [CommonModule, FormsModule, CurrencyPipe, CardModule, ChartModule, SelectModule],
  templateUrl: './capital-overview.component.html',
  styleUrl: './capital-overview.component.scss'
})
export class CapitalOverviewComponent implements OnInit {
  private readonly monthlyLedgerService = inject(MonthlyLedgerService);
  private readonly categoriesService = inject(CategoryService);
  private readonly expensesService = inject(ExpensesService);
  private readonly movementsService = inject(MovementsService);
  private readonly destroyRef = inject(DestroyRef);

  public totalAccumulatedCapital = 0;
  public totalAccumulatedExpense = 0;
  public totalAccumulatedIncome = 0;
  public currentMonthRemainder = 0;
  public averageMonthlyRemainder = 0;

  public categoryOptions: Combobox<string>[] = [{ label: 'Todas', value: '' }];
  public yearOptions: Combobox<number | null>[] = [{ label: 'Todos los anos', value: null }];
  public selectedCategory = '';
  public selectedYear: number | null = null;

  public capitalTrendData: ChartData<'line'> = { labels: [], datasets: [] };
  public categoryMonthlyBarsData: ChartData<'bar'> = { labels: [], datasets: [] };

  readonly lineOptions: ChartOptions<'line'> = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { position: 'bottom' } }
  };

  readonly barOptions: ChartOptions<'bar'> = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { display: false } },
    scales: {
      y: { beginAtZero: true }
    }
  };

  private allLedger: MonthlyLedger[] = [];
  private allMovements: Movement[] = [];
  private allFixedExpenses: FixedExpense[] = [];

  ngOnInit(): void {
    void this.monthlyLedgerService.syncMonthlyLedgerToCurrent();

    combineLatest([
      this.monthlyLedgerService.getMonthlyLedger$(),
      this.categoriesService.getUserCategories$(),
      this.movementsService.getUserMovements$(),
      this.expensesService.getUserFixedExpenses$()
    ])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(([ledger, categories, movements, fixedExpenses]) => {
        this.allLedger = [...ledger].sort((a, b) => a.monthKey.localeCompare(b.monthKey));
        this.categoryOptions = [
          { label: 'Todas', value: '' },
          ...categories.map((item) => ({ label: item.name, value: item.id }))
        ];
        this.allMovements = movements;
        this.allFixedExpenses = fixedExpenses;

        this.setupYearOptions(this.allLedger);
        this.rebuildView();
      });
  }

  public onFilterChange(): void {
    this.rebuildView();
  }

  private rebuildView(): void {
    const scopedLedger = this.filterLedgerBySelectedYear(this.allLedger);
    this.buildAccumulatedCards(scopedLedger);
    this.buildCapitalTrendChart(scopedLedger);
    this.buildCategoryMonthlyBars();
  }

  private setupYearOptions(ledger: MonthlyLedger[]): void {
    const years = Array.from(new Set(ledger.map((item) => Number(item.monthKey.slice(0, 4))))).sort((a, b) => a - b);
    this.yearOptions = [{ label: 'Todos los anos', value: null }, ...years.map((year) => ({ label: String(year), value: year }))];

    if (this.selectedYear !== null && !years.includes(this.selectedYear)) {
      this.selectedYear = null;
    }
  }

  private filterLedgerBySelectedYear(ledger: MonthlyLedger[]): MonthlyLedger[] {
    if (this.selectedYear == null) {
      return ledger;
    }

    return ledger.filter((item) => Number(item.monthKey.slice(0, 4)) === this.selectedYear);
  }

  private buildAccumulatedCards(scopedLedger: MonthlyLedger[]): void {
    if (!scopedLedger.length) {
      this.totalAccumulatedCapital = 0;
      this.totalAccumulatedExpense = 0;
      this.totalAccumulatedIncome = 0;
      this.currentMonthRemainder = 0;
      this.averageMonthlyRemainder = 0;
      return;
    }

    this.totalAccumulatedCapital = scopedLedger.reduce((sum, item) => sum + item.monthRemainder, 0);
    this.totalAccumulatedExpense = scopedLedger.reduce((sum, item) => sum + item.monthExpense, 0);
    this.totalAccumulatedIncome = scopedLedger.reduce((sum, item) => sum + item.monthIncome, 0);

    const latestMonth = scopedLedger[scopedLedger.length - 1];
    this.currentMonthRemainder = latestMonth.monthRemainder;
    this.averageMonthlyRemainder = this.totalAccumulatedCapital / scopedLedger.length;
  }

  private buildCapitalTrendChart(scopedLedger: MonthlyLedger[]): void {
    const labels = scopedLedger.map((item) => this.monthToLabel(item.monthKey));
    let runningCapital = 0;
    let runningExpense = 0;

    const capitalPoints = scopedLedger.map((item) => {
      runningCapital += item.monthRemainder;
      return runningCapital;
    });

    const expensePoints = scopedLedger.map((item) => {
      runningExpense += item.monthExpense;
      return runningExpense;
    });

    this.capitalTrendData = {
      labels,
      datasets: [
        {
          label: this.selectedYear == null ? 'Capital acumulado (historico)' : `Capital acumulado ${this.selectedYear}`,
          data: capitalPoints,
          borderColor: '#0F766E',
          backgroundColor: 'rgba(15, 118, 110, 0.2)',
          tension: 0.25
        },
        {
          label: this.selectedYear == null ? 'Gastos acumulados (historico)' : `Gastos acumulados ${this.selectedYear}`,
          data: expensePoints,
          borderColor: '#B91C1C',
          backgroundColor: 'rgba(185, 28, 28, 0.15)',
          tension: 0.25
        }
      ]
    };
  }

  private buildCategoryMonthlyBars(): void {
    const chartYear = this.selectedYear ?? this.getLatestYearWithData();
    const months = Array.from({ length: 12 }, (_, index) => index + 1);
    const monthTotals = months.map((month) => this.computeExpenseByFilterForMonth(chartYear, month));

    this.categoryMonthlyBarsData = {
      labels: ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'],
      datasets: [
        {
          data: monthTotals,
          backgroundColor: '#EA580C'
        }
      ]
    };
  }

  private getLatestYearWithData(): number {
    if (!this.allLedger.length) {
      return new Date().getFullYear();
    }

    return Number(this.allLedger[this.allLedger.length - 1].monthKey.slice(0, 4));
  }

  private computeExpenseByFilterForMonth(year: number, month: number): number {
    const monthKey = `${year}-${String(month).padStart(2, '0')}`;

    const variableExpense = this.allMovements
      .filter((item) => item.type === 'expense' && item.date.startsWith(monthKey))
      .filter((item) => !this.selectedCategory || item.categoryId === this.selectedCategory)
      .reduce((sum, item) => sum + Number(item.amount ?? 0), 0);

    const fixedExpense = this.allFixedExpenses
      .filter((item) => item.active && item.startDate === monthKey)
      .filter((item) => !this.selectedCategory || item.category === this.selectedCategory)
      .reduce((sum, item) => sum + Number(item.amount ?? 0), 0);

    return variableExpense + fixedExpense;
  }

  private monthToLabel(monthKey: string): string {
    const [year, month] = monthKey.split('-').map(Number);
    return new Intl.DateTimeFormat('es-DO', { month: 'short', year: '2-digit' }).format(new Date(year, month - 1, 1));
  }
}