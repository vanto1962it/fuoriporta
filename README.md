# Fuoriporta

Piccola web app responsiva in italiano per pianificare un viaggio in auto (con sosta o diretto) oppure per scegliere una città europea da visitare in aereo. La modalità aereo chiede solo la città e mostra alloggi, luoghi e ristoranti: non cerca biglietti, aeroporti, orari o prezzi dei voli. Non richiede account, backend, installazione, API key o dipendenze JavaScript da compilare.

## Avvio

Serve una connessione Internet per consultare i servizi cartografici pubblici. Per evitare le limitazioni dei browser nell'apertura di pagine locali, avvia un server statico dalla cartella dei file:

```powershell
python -m http.server 8000
```

Poi visita [http://localhost:8000](http://localhost:8000). In alternativa, usa un qualsiasi server statico. Per usare l'app dal telefono, computer e telefono devono poter raggiungere lo stesso server sulla rete locale.

**Non aprire `index.html` con un doppio clic:** l'origine `file://` può impedire al browser di contattare i servizi delle mappe. Usa un indirizzo `http://` o `https://`.

La ricerca di hotel, ristoranti e luoghi può richiedere fino a un minuto su rete mobile; lascia aperta la pagina. I risultati vengono mostrati appena arrivano, anche se il calcolo del percorso non è ancora finito. Se Overpass non risponde, Fuoriporta prova una ricerca alternativa per categoria con Nominatim, limitata a un riquadro attorno alla città; questi risultati possono essere meno completi e l'app lo segnala.

## Fonti e limiti

- **Ricerca delle località:** [Nominatim](https://nominatim.org/release-docs/latest/api/Search/), indice OpenStreetMap, con nomi preferibilmente in italiano. Le richieste consecutive sono distanziate per rispettare il limite d'uso pubblico di circa una richiesta al secondo. Nomi ambigui o località non indicizzate possono non essere trovati.
- **Percorsi stradali:** [OSRM demo server](https://project-osrm.org/docs/v5.24.0/api/#route-service) sul profilo auto. Non viene consultato in modalità aereo. Si visualizzano solo i percorsi effettivamente restituiti: la richiesta di alternative non garantisce tre risultati. Le stime non includono traffico in tempo reale, prezzi dei pedaggi o preferenze di guida.
- **Hotel, B&B, ristoranti e luoghi da visitare:** l'istanza pubblica Overpass di [VK Maps](https://maps.vk.com/osm/tools/overpass/) interroga OpenStreetMap entro 8 km dalla città selezionata per la sosta o la visita; questa alternativa evita di dipendere dall'istanza principale, che può essere sovraccarica e scoraggia l'uso diretto da parte di siti e app. La copertura e i tag variano: strutture senza nome non vengono mostrate; gli alloggi compaiono solo se OpenStreetMap riporta esplicitamente almeno 3 stelle. Non si possono garantire cinque ristoranti né certificare stelle, disponibilità, prezzi, recensioni, orari o qualità. L'assenza di risultati non implica che non esistano attività in città. Il servizio resta best-effort; se non risponde, l'app mostra l'errore invece di presentarlo come una ricerca senza risultati.
- **Link e indicazioni:** i nomi aprono la scheda della struttura o del luogo in OpenStreetMap. Gli hotel hanno un link di ricerca disponibilità su Booking.com; i ristoranti hanno una ricerca web per prenotazione e, quando presenti nei dati, sito ufficiale e numero telefonico. Questi link non effettuano né confermano prenotazioni. I luoghi visitabili sono evidenziati sulla mappa: selezionando il segnaposto o "Mostra sulla mappa" si apre il popup con la scheda OSM e link a Google Maps per il percorso a piedi o in auto.
- **Mappa:** [Leaflet](https://leafletjs.com/) e tile pubbliche di [OpenStreetMap.de](https://www.openstreetmap.de/germanstyle/), basate sui dati OpenStreetMap e con attribuzione visibile. Questa fonte alternativa evita il server standard `tile.openstreetmap.org`, che può bloccare richieste non conformi alla propria policy. Il servizio pubblico è best-effort, senza SLA; non scaricare le mappe in massa o per uso offline. Libreria, font web e mappe richiedono accesso a Internet; se la mappa non carica, i risultati testuali restano disponibili.

I servizi pubblici sono condivisi, best-effort e senza garanzia di disponibilità o SLA. Per un prodotto con traffico elevato o uso commerciale continuativo, scegliere servizi con condizioni e capacità adeguate. I dati cartografici sono © OpenStreetMap contributors, distribuiti secondo la [ODbL](https://www.openstreetmap.org/copyright).
