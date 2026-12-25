# ADR 0001: sincronizare offline și conflicte (OFF)

**Problemă.** Inspectorii lucrează fără rețea. La revenire, aceleași cereri pot ajunge de mai multe ori, iar aceeași inspecție poate fi modificată și de pe alt dispozitiv.

**Alternative**

| Variantă | De ce nu |
|---|---|
| Ultima scriere câștigă | pierde date fără avertisment |
| Conflict la orice diferență de versiune | corect, dar semnalează și modificări pe întrebări diferite, care nu se contrazic |
| CRDT | complexitate mare pentru un formular folosit, de regulă, de o singură persoană |

**Decizie**

1. Clientul generează UUID-ul inspecției și un `operationId` pentru fiecare acțiune. Serverul salvează efectul și rezultatul operației în aceeași tranzacție; retransmiterea primește rezultatul memorat.
2. Fiecare versiune are un eveniment cu câmpurile modificate și dispozitivul. Se compară câmpurile schimbate după `baseVersion` de alte dispozitive:
   - câmpuri diferite: se îmbină;
   - același câmp, aceeași valoare: nu este conflict;
   - același câmp, valori diferite: `CONFLICT`, nu se aplică nimic, iar utilizatorul alege.
3. `SUBMIT` cere ca dispozitivul să fi văzut toate modificările celorlalte.
4. `baseVersion` spune ce a văzut utilizatorul, nu ce știe aplicația. După rezolvarea unui conflict crește doar pentru câmpurile despre care a fost întrebat.
5. După o operație eșuată, următoarele pentru aceeași inspecție primesc `SKIPPED` și nu se memorează.

**Verificare.** `backend/__tests__/integration/offline.test.js` și `npm run demo`: 20 de retransmisii simultane, răspuns pierdut, restart, conflict rezolvat în ambele feluri.

**Corecție.** Punctul 4 lipsea din prima variantă, care ridica `baseVersion` la toate operațiile rămase. Astfel, după rezolvarea unui conflict pe o întrebare, o ciornă ulterioară suprascria fără avertisment altă întrebare, schimbată de celălalt dispozitiv (pe server, 5 devenea 1). Testul „rezolvarea unui câmp nu suprascrie pe tăcute alt câmp” există acum în ambele părți.

**Limite.** `deviceId` este declarat de client; o valoare falsă ar afecta doar conflictele aceluiași utilizator. Cele 12 ore ale tokenului limitează cât poate sta cineva offline fără o nouă autentificare, dar coada se păstrează și atunci. Fotografiile se trimit separat, înainte de `SUBMIT`.
