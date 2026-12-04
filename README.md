# APS Kiosk API

Servizio Node.js che legge lo stato del PLC via Snap7, lo pubblica via WebSocket e inoltra i comandi del kiosk.

## Configurazione

Crea un file `.env` nella root del progetto. Ricava il numero del DB e gli offset in byte dalla configurazione effettiva in TIA Portal.

| Variabile | Significato |
|---|---|
| `PORT`, `PATHNAME` | Porta di ascolto e prefisso comune per HTTP e WebSocket, ad esempio `9000` e `/kiosk` |
| `IP`, `RACK`, `SLOT` | Indirizzo e parametri di connessione del PLC |
| `DB_NR`, `DB_START`, `DB_AMOUNT` | Numero del DB, offset iniziale di `KIOSK_W` e byte da leggere (almeno 20) |
| `OFFSET_BITS`, `OFFSET_KEY`, `OFFSET_PIN`, `OFFSET_UID` | Offset in byte dei campi `R.BIT`, `R.KEY`, `R.PIN` e `R.UID` |
| `OFFSET_DATA` | Offset in byte di `R.DATA`, richiesto per le tessere in formato `FxxyyyyE` |
| `POLL` | Intervallo di polling in millisecondi. Valore predefinito `200` |

Con il prefisso `/kiosk`, configura `aps-kiosk-app` con `PUBLIC_API=http://<host>:9000/kiosk` e `PUBLIC_WS=ws://<host>:9000/kiosk`.

## Avvio

```sh
npm ci
node index.js
```

Per eseguire il servizio con PM2, installa PM2 sul Raspberry e usa `npm start`. Per lo sviluppo con riavvio automatico usa `npm run dev`.
