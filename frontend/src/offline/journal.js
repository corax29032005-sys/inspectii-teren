// Plasă de siguranță pentru ultimele milisecunde. Scrierea în IndexedDB este asincronă: dacă pagina se închide
// exact atunci, tranzacția se anulează. localStorage este sincron, deci ciorna există acolo înainte de orice așteptare.
// La următoarea pornire, ce a rămas în jurnal se salvează din nou; repetarea aceleiași ciorne nu schimbă nimic.
export function createJournal(userId, storage = localStorage) {
  const prefix = `inspectii-jurnal-${userId}-`;
  const key = prefix + crypto.randomUUID(); // câte unul pentru fiecare tab
  const drafts = new Set();
  const write = () => {
    try {
      if (drafts.size) storage.setItem(key, JSON.stringify([...drafts]));
      else storage.removeItem(key);
    } catch { /* memoria localStorage e plină: rămâne salvarea obișnuită, în IndexedDB */ }
  };
  return {
    add(draft) { drafts.add(draft); write(); return () => { drafts.delete(draft); write(); }; },
    async recover(save) {
      const left = Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter((k) => k.startsWith(prefix) && k !== key);
      for (const name of left) {
        for (const draft of JSON.parse(storage.getItem(name) ?? '[]')) await save(draft);
        storage.removeItem(name);
      }
    }
  };
}
