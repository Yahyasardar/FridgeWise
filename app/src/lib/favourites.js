// Epic 8 (F57, FR7.6): favourite recipes, users/{uid}/favourites/{mealId}.
// Writes aren't awaited, so saving works offline and syncs later.
import { collection, deleteDoc, doc, limit, onSnapshot, query, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../firebase';

const col = (uid) => collection(db, 'users', uid, 'favourites');

export function watchFavourites(uid, onChange, onError) {
  return onSnapshot(query(col(uid), limit(200)), (snap) => {
    const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    list.sort((a, b) => ((b.savedAt && b.savedAt.toMillis && b.savedAt.toMillis()) || 0) - ((a.savedAt && a.savedAt.toMillis && a.savedAt.toMillis()) || 0));
    onChange(list);
  }, onError);
}

export function setFavourite(uid, recipe, on) {
  const ref = doc(col(uid), String(recipe.id));
  const p = on
    ? setDoc(ref, { mealId: String(recipe.id), name: String(recipe.name).slice(0, 120), thumb: recipe.thumb || null, category: recipe.category || null, area: recipe.area || null, savedAt: serverTimestamp() })
    : deleteDoc(ref);
  return p.catch(() => {});
}
