import { inject, Injectable } from '@angular/core';
import { Auth, authState } from '@angular/fire/auth';
import {
  collection,
  collectionData,
  doc,
  Firestore,
  getDocs,
  orderBy,
  query,
  setDoc
} from '@angular/fire/firestore';
import { Observable, filter, map, switchMap } from 'rxjs';
import { FixedExpense, FixedIncome, MonthlyLedger, Movement } from '../interfaces/movements';

@Injectable({ providedIn: 'root' })
export class MonthlyLedgerService {
  private firestore = inject(Firestore);
  private auth = inject(Auth);

  private ledgerCollection(userId: string) {
    return collection(this.firestore, 'users', userId, 'monthly-ledger');
  }

  getMonthlyLedger$(): Observable<MonthlyLedger[]> {
    return authState(this.auth).pipe(
      filter((user): user is NonNullable<typeof user> => !!user),
      switchMap((user) => {
        const qRef = query(this.ledgerCollection(user.uid), orderBy('monthKey', 'asc'));
        return collectionData(qRef, { idField: 'id' }) as Observable<any[]>;
      }),
      map((docs) =>
        docs.map(
          (d) =>
            ({
              id: d.id,
              monthKey: d.monthKey,
              monthIncome: Number(d.monthIncome ?? 0),
              monthExpense: Number(d.monthExpense ?? 0),
              monthRemainder: Number(d.monthRemainder ?? 0),
              accumulatedCapital: Number(d.accumulatedCapital ?? 0),
              accumulatedExpense: Number(d.accumulatedExpense ?? 0),
              updatedAt: d.updatedAt?.toDate?.() ?? d.updatedAt
            }) as MonthlyLedger
        )
      )
    );
  }

  async syncMonthlyLedgerToCurrent(): Promise<void> {
    const user = this.auth.currentUser;
    if (!user) {
      throw new Error('No hay usuario autenticado');
    }

    const [incomesSnapshot, expensesSnapshot, movementsSnapshot] = await Promise.all([
      getDocs(collection(this.firestore, 'users', user.uid, 'fixed-incomes')),
      getDocs(collection(this.firestore, 'users', user.uid, 'fixed-expenses')),
      getDocs(collection(this.firestore, 'users', user.uid, 'movements'))
    ]);

    const fixedIncomes = incomesSnapshot.docs.map((docRef) => docRef.data() as FixedIncome);
    const fixedExpenses = expensesSnapshot.docs.map((docRef) => docRef.data() as FixedExpense);
    const movements = movementsSnapshot.docs.map((docRef) => docRef.data() as Movement);

    const startMonth = this.findStartMonth(fixedIncomes, fixedExpenses, movements);
    const currentMonth = this.toMonthKey(new Date());
    const months = this.getMonthRange(startMonth, currentMonth);
    const monthStats = new Map<string, { income: number; expense: number }>();

    for (const month of months) {
      monthStats.set(month, { income: 0, expense: 0 });
    }

    for (const income of fixedIncomes.filter((item) => item.active)) {
      const month = this.normalizeMonthKey(income.startDate);
      if (!month || !monthStats.has(month)) {
        continue;
      }
      const stats = monthStats.get(month)!;
      stats.income += Number(income.amount ?? 0);
    }

    for (const expense of fixedExpenses.filter((item) => item.active)) {
      const month = this.normalizeMonthKey(expense.startDate);
      if (!month || !monthStats.has(month)) {
        continue;
      }
      const stats = monthStats.get(month)!;
      stats.expense += Number(expense.amount ?? 0);
    }

    for (const movement of movements) {
      const month = this.normalizeMonthKey(movement.date);
      if (!month || !monthStats.has(month)) {
        continue;
      }
      const stats = monthStats.get(month)!;
      const amount = Number(movement.amount ?? 0);

      if (movement.type === 'income') {
        stats.income += amount;
      } else if (movement.type === 'expense') {
        stats.expense += amount;
      }
    }

    let accumulatedCapital = 0;
    let accumulatedExpense = 0;
    const now = new Date();

    for (const month of months) {
      const stats = monthStats.get(month)!;
      const monthRemainder = stats.income - stats.expense;
      accumulatedCapital += monthRemainder;
      accumulatedExpense += stats.expense;

      const ref = doc(this.firestore, 'users', user.uid, 'monthly-ledger', month);
      await setDoc(
        ref,
        {
          monthKey: month,
          monthIncome: stats.income,
          monthExpense: stats.expense,
          monthRemainder,
          accumulatedCapital,
          accumulatedExpense,
          updatedAt: now
        },
        { merge: true }
      );
    }
  }

  private findStartMonth(incomes: FixedIncome[], expenses: FixedExpense[], movements: Movement[]): string {
    const keys = [
      ...incomes.map((item) => this.normalizeMonthKey(item.startDate)),
      ...expenses.map((item) => this.normalizeMonthKey(item.startDate)),
      ...movements.map((item) => this.normalizeMonthKey(item.date))
    ].filter((item): item is string => !!item);

    if (!keys.length) {
      return this.toMonthKey(new Date());
    }

    return keys.sort()[0];
  }

  private getMonthRange(startMonth: string, endMonth: string): string[] {
    const [startYear, startMonthValue] = startMonth.split('-').map(Number);
    const [endYear, endMonthValue] = endMonth.split('-').map(Number);

    const months: string[] = [];
    const cursor = new Date(startYear, startMonthValue - 1, 1);
    const endDate = new Date(endYear, endMonthValue - 1, 1);

    while (cursor <= endDate) {
      months.push(this.toMonthKey(cursor));
      cursor.setMonth(cursor.getMonth() + 1);
    }

    return months;
  }

  private normalizeMonthKey(value?: string): string | null {
    if (!value) {
      return null;
    }

    const key = value.slice(0, 7);
    return /^\d{4}-\d{2}$/.test(key) ? key : null;
  }

  private toMonthKey(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    return `${year}-${month}`;
  }
}
