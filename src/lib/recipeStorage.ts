import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from './firebase';

// 遞迴移除 undefined 欄位，避免 Firestore 寫入時拋錯
export function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map(item => stripUndefined(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const cleaned: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        cleaned[k] = stripUndefined(v);
      }
    }
    return cleaned as T;
  }
  return value;
}

export function subscribeUserRecipes<T extends { id: string }>(
  uid: string,
  onData: (recipes: T[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  if (!db) return () => {};
  const colRef = collection(db, 'users', uid, 'recipes');
  const q = query(colRef, orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    snapshot => {
      const list = snapshot.docs.map(d => ({ ...(d.data() as T), id: d.id }));
      onData(list);
    },
    err => onError(err)
  );
}

export async function saveUserRecipe<T extends { id: string }>(
  uid: string,
  recipe: T
): Promise<void> {
  if (!db) throw new Error('Firestore 尚未初始化');
  const ref = doc(db, 'users', uid, 'recipes', recipe.id);
  await setDoc(ref, stripUndefined(recipe), { merge: true });
}

export async function deleteUserRecipe(uid: string, recipeId: string): Promise<void> {
  if (!db) throw new Error('Firestore 尚未初始化');
  const ref = doc(db, 'users', uid, 'recipes', recipeId);
  await deleteDoc(ref);
}

export async function migrateLocalRecipesToCloud<T extends { id: string }>(
  uid: string,
  recipesToMigrate: T[]
): Promise<number> {
  if (!db || recipesToMigrate.length === 0) return 0;
  // Firestore writeBatch 單批上限 500 筆，以 400 為單位分批寫入，使用原 recipe.id 確保冪等
  const CHUNK_SIZE = 400;
  let migrated = 0;
  for (let i = 0; i < recipesToMigrate.length; i += CHUNK_SIZE) {
    const batch = writeBatch(db);
    const chunk = recipesToMigrate.slice(i, i + CHUNK_SIZE);
    for (const recipe of chunk) {
      const ref = doc(db, 'users', uid, 'recipes', recipe.id);
      batch.set(ref, stripUndefined(recipe), { merge: true });
    }
    await batch.commit();
    migrated += chunk.length;
  }
  return migrated;
}
