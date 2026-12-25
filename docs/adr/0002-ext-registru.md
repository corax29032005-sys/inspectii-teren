# ADR 0002: livrarea către registrul extern (EXT)

**Problemă.** O inspecție aprobată trebuie raportată unui serviciu care poate întârzia, da erori, limita cererile sau trimite răspunsuri duplicate.

**Alternative**

| Variantă | De ce nu |
|---|---|
| Apel direct în cererea de aprobare | managerul așteaptă registrul; dacă pică, aprobarea și raportul se contrazic |
| Apel după răspuns, în memorie | se pierde la repornirea serverului |
| Coadă externă (RabbitMQ, Redis) | încă un serviciu de instalat, fără câștig la acest volum |

**Decizie.** Outbox: livrarea se scrie în aceeași tranzacție cu aprobarea, iar un lucrător din proces o trimite.

- Timeout de 2 s, cel mult 5 încercări, așteptare exponențială cu jitter, respectarea `Retry-After`.
- Timeout, eroare de rețea, 429 și 5xx se reîncearcă. Celelalte 4xx duc direct la `FAILED`, iar managerul poate relua.
- Aceeași `Idempotency-Key` la fiecare încercare. După un timeout nu știm dacă registrul a salvat; cheia face reîncercarea sigură.
- Răspunsul este acceptat doar dacă are cheia noastră, deci un duplicat al altei cereri nu se atribuie greșit.
- Livrarea aflată în lucru are o rezervare cu expirare. Dacă procesul cade, se reia.

**Verificare.** `backend/__tests__/integration/registry.test.js`, cu ceas controlat, deci fără așteptări reale și fără rezultate întâmplătoare.

**Limite.** Livrarea este „cel puțin o dată”; efectul unic depinde de faptul că registrul respectă cheia. Nu există circuit breaker: la o pană lungă, fiecare livrare își consumă încercările și trebuie reluată de manager.
