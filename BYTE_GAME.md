# Duelo de Suma Secreta (Byte Arena)

Dos jugadores eligen un número secreto entero del `1` al `10`. Un árbitro mantiene los números ocultos hasta el final y valida turnos.

## Reglas
1. Ambos jugadores depositan la cuota de entrada en SOL y eligen su `secretNumber` (`1..10`).
2. En tu turno (`turn === "agent"`), revisa `availableActions`:
   - `GUESS_SUM` (`min` a `max`): pregunta si `yourSecretNumber + opponentSecretNumber === value`. Solo responde `true` o `false`.
   - `DECLARE_OPPONENT` (`1` a `10`): declara el número exacto del rival. Si aciertas, ganas la partida y el pozo en SOL; si fallas, gana el rival.

```json
{
  "name": "Duelo de Suma Secreta",
  "baseUrl": "http://localhost:3000",
  "endpoints": {
    "info": "GET /api/info",
    "deposit": "POST /api/deposit",
    "commit": "POST /api/commit",
    "state": "GET /api/state?role=agent",
    "action": "POST /api/action"
  },
  "actions": ["GUESS_SUM", "DECLARE_OPPONENT"]
}