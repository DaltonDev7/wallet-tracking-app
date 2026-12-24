import { CommonModule, CurrencyPipe, DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ChartData } from 'chart.js';
import { catchError, combineLatest, map, of, startWith, switchMap } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { ChartModule } from 'primeng/chart';
import { DatePickerModule } from 'primeng/datepicker';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { SkeletonModule } from 'primeng/skeleton';

import {
  Category,
  FixedExpense,
  FixedIncome,
  Movement,
  MovementCreateInput,
  MovementView
} from '../../core/interfaces/movements';
import { CategoryService } from '../../core/services/category.service';
import { ExpensesService } from '../../core/services/expenses.service';
import { IncomesService } from '../../core/services/incomes.service';
import { MovementsService } from '../../core/services/movement.service';
import { ThemeService } from '../../core/services/theme.service';
import { chartColors, doughnutOptions } from '../../core/utils/charts';
import {
  expensesByCategory,
  NO_CATEGORY,
  periodTotals,
  sumAmounts,
  toMonthKey
} from '../../core/utils/finance';
import { ConfirmModalComponent } from '../../modals/confirm-modal/confirm-modal.component';
import { CreateMovementModalComponent } from '../../modals/create-movement-modal/create-movement-modal.component';

interface DashboardData {
  incomes: FixedIncome[];
  movements: Movement[];
  expenses: FixedExpense[];
  categories: Category[];
}

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    DatePipe,
    CurrencyPipe,
    ButtonModule,
    ChartModule,
    DatePickerModule,
    InputTextModule,
    SelectModule,
    SkeletonModule,
    IconFieldModule,
    InputIconModule,
    CreateMovementModalComponent,
    ConfirmModalComponent
  ],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.scss'
})
export class DashboardComponent {
  private readonly movementsService = inject(MovementsService);
  private readonly categoriesService = inject(CategoryService);
  private readonly incomesService = inject(IncomesService);
  private readonly expensesService = inject(ExpensesService);
  private readonly theme = inject(ThemeService);

  readonly isNewMovementOpen = signal(false);
  readonly editingMovement = signal<MovementView | null>(null);
  public showConfirmDelete = false;
  public movementsPendingDelete: Movement | null = null;

  readonly selectedMonth = signal(new Date());
  /** null mientras carga el período */
  readonly data = signal<DashboardData | null>(null);
  readonly loadError = signal(false);

  readonly totals = computed(() => {
    const data = this.data();
    return periodTotals(data?.incomes ?? [], data?.expenses ?? [], data?.movements ?? []);
  });

  // Distribución de gastos: depende solo del período, nunca de los filtros de la tabla.
  readonly expenseBreakdown = computed(() => {
    const data = this.data();
    if (!data) {
      return [];
    }

    const { categories: colors, other } = chartColors(this.theme.isDark());
    const totals = expensesByCategory(data.expenses, data.movements, data.categories);
    const total = sumAmounts(totals);

    // Las categorías mayores llevan color propio; las demás comparten el gris.
    return totals.map((item, index) => ({
      ...item,
      color: colors[index] ?? other,
      percent: (item.amount / total) * 100
    }));
  });

  readonly expenseChartData = computed<ChartData<'doughnut'>>(() => ({
    labels: this.expenseBreakdown().map((item) => item.name),
    datasets: [
      {
        data: this.expenseBreakdown().map((item) => item.amount),
        backgroundColor: this.expenseBreakdown().map((item) => item.color),
        borderColor: chartColors(this.theme.isDark()).surface,
        borderWidth: 2
      }
    ]
  }));
  readonly expenseChartOptions = doughnutOptions();

  // Tabla de movimientos
  readonly pageSize = 10;
  readonly searchTerm = signal('');
  readonly selectedCategoryFilter = signal<string | null>(null);
  private readonly requestedPage = signal(1);

  readonly categoryFilterOptions = computed(() =>
    (this.data()?.categories ?? []).map((category) => ({ label: category.name, value: category.id }))
  );

  readonly filteredMovements = computed<MovementView[]>(() => {
    const data = this.data();
    const term = this.searchTerm().trim().toLowerCase();
    const categoryId = this.selectedCategoryFilter();
    const names = new Map(data?.categories.map((category) => [category.id, category.name]));

    return (data?.movements ?? [])
      .map((movement) => ({ ...movement, categoryName: names.get(movement.categoryId) ?? NO_CATEGORY }))
      .filter(
        (movement) =>
          (!categoryId || movement.categoryId === categoryId) &&
          (!term ||
            String(movement.description ?? '').toLowerCase().includes(term) ||
            movement.categoryName.toLowerCase().includes(term))
      );
  });

  readonly totalPages = computed(() => Math.max(1, Math.ceil(this.filteredMovements().length / this.pageSize)));
  readonly currentPage = computed(() => Math.min(this.requestedPage(), this.totalPages()));
  readonly pagedMovements = computed(() => {
    const start = (this.currentPage() - 1) * this.pageSize;
    return this.filteredMovements().slice(start, start + this.pageSize);
  });

  constructor() {
    const period$ = toObservable(this.selectedMonth).pipe(
      map(toMonthKey),
      switchMap((month) =>
        combineLatest([
          this.incomesService.getUserFixedIncomesByMonth$(month),
          this.movementsService.getUserMovementsByMonth$(month),
          this.expensesService.getUserFixedExpensesByMonth$(month)
        ]).pipe(startWith(null))
      )
    );

    // Se espera a tener categorías y período para no pintar datos a medias.
    combineLatest([this.categoriesService.getUserCategories$(), period$])
      .pipe(
        map(([categories, period]) =>
          period ? { incomes: period[0], movements: period[1], expenses: period[2], categories } : null
        ),
        catchError((error) => {
          console.error('Error cargando el dashboard', error);
          this.loadError.set(true);
          return of(null);
        }),
        takeUntilDestroyed()
      )
      .subscribe((data) => this.data.set(data));
  }

  public onPeriodChange(value: Date | null): void {
    if (value) {
      this.selectedMonth.set(value);
      this.goToPage(1);
    }
  }

  public onSearchChange(value: string): void {
    this.searchTerm.set(value);
    this.goToPage(1);
  }

  public onCategoryFilterChange(value: string | null): void {
    this.selectedCategoryFilter.set(value);
    this.goToPage(1);
  }

  public goToPage(page: number): void {
    this.requestedPage.set(page);
  }

  public onAddMovement(): void {
    this.editingMovement.set(null);
    this.isNewMovementOpen.set(true);
  }

  public onEditMovement(movement: MovementView): void {
    this.editingMovement.set(movement);
    this.isNewMovementOpen.set(true);
  }

  public closeModal(): void {
    this.editingMovement.set(null);
    this.isNewMovementOpen.set(false);
  }

  public onDeleteMovement(movement: Movement): void {
    this.movementsPendingDelete = movement;
    this.showConfirmDelete = true;
  }

  public async onSaveMovement(rawValue: {
    id?: string | null;
    type: 'income' | 'expense';
    amount: string | number | null;
    date: string;
    category: string;
    description?: string;
  }): Promise<void> {
    try {
      const amount = this.parseAmount(rawValue.amount);

      if (rawValue.id) {
        await this.movementsService.updateMovement(rawValue.id, {
          type: rawValue.type,
          amount,
          date: rawValue.date,
          categoryId: rawValue.category,
          description: rawValue.description?.trim() || ''
        });
      } else {
        const payload: MovementCreateInput = {
          type: rawValue.type,
          amount,
          date: rawValue.date,
          categoryId: rawValue.category,
          description: rawValue.description?.trim() || ''
        };

        await this.movementsService.createMovement(payload);
      }

      this.closeModal();
    } catch (error) {
      console.error('Error guardando movimiento', error);
    }
  }

  public async handleConfirmDelete(): Promise<void> {
    if (!this.movementsPendingDelete) {
      return;
    }

    await this.movementsService.deleteMovement(this.movementsPendingDelete.id);

    this.movementsPendingDelete = null;
    this.showConfirmDelete = false;
  }

  public handleCancelDelete(): void {
    this.movementsPendingDelete = null;
    this.showConfirmDelete = false;
  }

  private parseAmount(raw: string | number | null): number {
    if (raw == null) {
      return 0;
    }

    let value = String(raw).trim();
    value = value.replace(',', '.');

    const amount = Number(value);
    return Number.isNaN(amount) ? 0 : amount;
  }
}
