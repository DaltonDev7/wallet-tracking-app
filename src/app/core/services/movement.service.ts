import { inject, Injectable } from '@angular/core';
import {
  addDoc,
  CollectionReference,
  collection,
  collectionData,
  deleteDoc,
  doc,
  Firestore,
  query,
  orderBy,
  updateDoc,
  where,
} from '@angular/fire/firestore';
import { Auth, authState } from '@angular/fire/auth';

import { Observable, map, filter, switchMap } from 'rxjs';
import { Movement, MovementCreateInput, MovementUpdateInput } from '../interfaces/movements';


@Injectable({ providedIn: 'root' })
export class MovementsService {
  private firestore = inject(Firestore);
  private auth = inject(Auth);

  /** Referencia a la colección de movimientos del usuario */


  /** Devuelve todos los movimientos del usuario logueado */
  getUserMovements$(): Observable<Movement[]> {
    return authState(this.auth).pipe(
      filter((user): user is NonNullable<typeof user> => !!user),
      switchMap((user) => {
        const colRef = this.movementsCollection(user.uid);
        return collectionData(colRef, { idField: 'id' }) as Observable<any[]>;
      }),
      map((docs) =>
        docs.map((d) => ({
          id: d.id,
          userId: d.userId,
          type: d.type,
          amount: d.amount,
          date: d.date,
          categoryId: d.categoryId,
          note: d.note,
          createdAt: d.createdAt?.toDate?.() ?? d.createdAt,
          updatedAt: d.updatedAt?.toDate?.() ?? d.updatedAt,
        })) as Movement[]
      )
    );
  }

  /** Crea un movimiento para el usuario actual */
  async createMovement(input: MovementCreateInput): Promise<void> {
    const user = this.auth.currentUser;
    if (!user) throw new Error('No hay usuario autenticado');

    const colRef = this.movementsCollection(user.uid);
    const now = new Date();

    await addDoc(colRef, {
      userId: user.uid,
      type: input.type,
      amount: input.amount,
      date: input.date,
      categoryId: input.categoryId,
      description: input.description ?? null,
      createdAt: now,
      updatedAt: now,
    });
  }

  /** Actualiza un movimiento existente del usuario actual */
  async updateMovement(id: string, changes: MovementUpdateInput): Promise<void> {
    const user = this.auth.currentUser;
    if (!user) throw new Error('No hay usuario autenticado');

    const docRef = doc(this.firestore, 'users', user.uid, 'movements', id);
    const now = new Date();

    await updateDoc(docRef, {
      ...changes,
      updatedAt: now,
    } as any);
  }

  /** Elimina un movimiento */
  async deleteMovement(id: string): Promise<void> {
    const user = this.auth.currentUser;
    if (!user) throw new Error('No hay usuario autenticado');

    const docRef = doc(this.firestore, 'users', user.uid, 'movements', id);
    await deleteDoc(docRef);
  }


  private movementsCollection(userId: string): CollectionReference {
    return collection(this.firestore, 'users', userId, 'movements') as CollectionReference;
  }

  /** Movimientos del usuario para un mes 'YYYY-MM' */
  getUserMovementsByMonth$(monthKey: string): Observable<Movement[]> {
    return this.getUserMovementsByRange$(monthKey, monthKey);
  }

  /** Trae varios meses en una sola consulta (meses 'YYYY-MM', ambos incluidos) */
  getUserMovementsByRange$(startMonth: string, endMonth: string): Observable<Movement[]> {
    const start = `${startMonth}-01`;
    const end = `${endMonth}-31`;

    return authState(this.auth).pipe(
      filter((user): user is NonNullable<typeof user> => !!user),
      switchMap((user) => {
        const colRef = this.movementsCollection(user.uid);
        const qRef = query(
          colRef,
          where('date', '>=', start),
          where('date', '<=', end),
          orderBy('date', 'desc')
        );
        return collectionData(qRef, { idField: 'id' }) as Observable<any[]>;
      }),
      map(
        (docs) =>
          docs.map(
            (d) =>
              ({
                id: d.id,
                type: d.type,
                amount: d.amount,
                date: d.date,
                categoryId: d.categoryId,
                description: d.description,
              }) as Movement
          ) as Movement[]
      )
    );
  }
}
