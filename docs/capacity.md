# Capacitate

**Obiectiv:** p95 sub 300 ms și sub 1% erori.
**Date:** 500 de inspecții, 5 inspectori.
**Amestec:** 50% listă, 25% detaliu, 20% salvare prin sincronizare, 5% descărcarea datelor offline.
**Mediu:** Apple M4 (10 nuclee), macOS, Node v24.18.0; clientul de test rulează pe aceeași mașină. 20 de secunde pe nivel.

Refacere: `npm run load`. Cifrele nu sunt comparabile între mașini.

## Rezultate

| Utilizatori virtuali | Cereri/s | p50 (ms) | p95 (ms) | Erori | CPU | Memorie | Obiectiv |
|---:|---:|---:|---:|---:|---:|---:|---|
| 5 | 712 | 6 | 13 | 0% | 123% | 232 MB | da |
| 20 | 740 | 26 | 41 | 0% | 120% | 239 MB | da |
| 60 | 756 | 76 | 110 | 0% | 120% | 261 MB | da |

Date brute: [load-apple-m4.json](evidence/load-apple-m4.json). Utilizatorii virtuali nu fac pauze între cereri, deci unul singur încarcă serverul mult mai mult decât un inspector real.

## Blocajul actual

**Procesorul.** Node execută JavaScript pe un singur fir, iar acesta este ocupat complet (peste 100%, fiindcă SQLite folosește și alte fire). De la 5 la 60 de utilizatori virtuali, throughput-ul crește cu doar 6%, iar latența de 12 ori: cererile stau la coadă. Al doilea candidat este scrierea, serializată de SQLite.

## Estimare

Aplicația trimite o ciornă după o pauză de 4 secunde în completare, apoi descarcă din nou datele. O sincronizare înseamnă deci două cereri: 11 ms și 10 ms (p50) cu 5 utilizatori virtuali în paralel, adică circa 4,2 ms de server pentru fiecare pereche și 238 de perechi pe secundă.

Presupunând o sincronizare la 15 secunde de inspector activ și o rezervă de 50%, rezultă în jur de **1.800 de inspectori activi simultan**. Este o extrapolare, nu o măsurătoare: nu am testat cu atâtea conexiuni, iar costul descărcării crește cu numărul de inspecții ale fiecăruia (aici, circa 100).

La reconectarea multor telefoane deodată, vârful ar fi mai mare. Trimiterea în loturi de cel mult 50 de operații îl limitează, dar nu îl elimină.

## Blocajul găsit și reparat

Prima versiune citea fiecare inspecție separat la descărcarea datelor offline (N+1). Ambele măsurători sunt din același container Linux cu 2 nuclee, Node v22.24.0.

| Utilizatori virtuali | Înainte: cereri/s | Înainte: p95 (ms) | După: cereri/s | După: p95 (ms) |
|---:|---:|---:|---:|---:|
| 5 | 93 | 654 | 243 | 40 |
| 20 | 97 | 1634 | 309 | 94 |
| 60 | 90 | 6609 | 302 | 264 |

Pentru descărcarea datelor offline, la 5 utilizatori virtuali, p50 a scăzut de la 745 ms la 25 ms. Date brute: [înainte](evidence/load-linux-inainte.json), [după](evidence/load-linux-dupa.json).
