export const ROLES = {
  HUMAN: 'human',
  AGENT: 'agent',
};

export function createNewGame(entryFeeSol = 0.05) {
  return {
    status: 'SETUP', // 'SETUP' | 'PLAYING' | 'FINISHED'
    entryFeeSol,
    potSol: 0,
    turn: ROLES.HUMAN,
    winner: null,
    winReason: null,
    deposits: {
      [ROLES.HUMAN]: null, // guarda txSignature cuando pague
      [ROLES.AGENT]: null,
    },
    secrets: {
      [ROLES.HUMAN]: null, // 1..10
      [ROLES.AGENT]: null, // 1..10
    },
    wallets: {
      [ROLES.HUMAN]: null, // dirección pública base58
      [ROLES.AGENT]: null,
    },
    history: [],
    payoutTx: null,
  };
}

export function registerDeposit(game, role, walletAddress, txSignature) {
  if (![ROLES.HUMAN, ROLES.AGENT].includes(role)) {
    return { ok: false, error: 'Rol inválido. Usa "human" o "agent".' };
  }
  if (!walletAddress || !txSignature) {
    return { ok: false, error: 'Falta walletAddress o txSignature.' };
  }
  if (game.deposits[role]) {
    return { ok: false, error: `El jugador ${role} ya registró su depósito.` };
  }

  game.wallets[role] = walletAddress;
  game.deposits[role] = txSignature;
  game.potSol = Number((game.potSol + game.entryFeeSol).toFixed(6));

  return { ok: true, game };
}

export function commitSecretNumber(game, role, secretNumber) {
  if (game.status !== 'SETUP') {
    return { ok: false, error: 'Solo se puede elegir número en fase SETUP.' };
  }
  if (![ROLES.HUMAN, ROLES.AGENT].includes(role)) {
    return { ok: false, error: 'Rol inválido.' };
  }
  if (!game.deposits[role]) {
    return { ok: false, error: `Primero debes depositar ${game.entryFeeSol} SOL.` };
  }

  const num = Number(secretNumber);
  if (!Number.isInteger(num) || num < 1 || num > 10) {
    return { ok: false, error: 'El número secreto debe ser un entero entre 1 y 10.' };
  }

  game.secrets[role] = num;

  // Si ambos depositaron y eligieron número, arranca la partida
  const bothReady =
    game.deposits[ROLES.HUMAN] &&
    game.deposits[ROLES.AGENT] &&
    game.secrets[ROLES.HUMAN] !== null &&
    game.secrets[ROLES.AGENT] !== null;

  if (bothReady) {
    game.status = 'PLAYING';
    game.turn = ROLES.HUMAN;
  }

  return { ok: true, game };
}

export function applyTurnAction(game, role, actionType, value) {
  if (game.status !== 'PLAYING') {
    return { ok: false, error: `La partida no está en curso (estado: ${game.status}).` };
  }
  if (game.turn !== role) {
    return { ok: false, error: `No es tu turno. Turno actual: ${game.turn}.` };
  }

  const opponent = role === ROLES.HUMAN ? ROLES.AGENT : ROLES.HUMAN;
  const mySecret = game.secrets[role];
  const oppSecret = game.secrets[opponent];
  const parsedValue = Number(value);

  if (!Number.isInteger(parsedValue)) {
    return { ok: false, error: 'El valor de la jugada debe ser un número entero.' };
  }

  if (actionType === 'GUESS_SUM') {
    const minSum = mySecret + 1;
    const maxSum = mySecret + 10;

    if (parsedValue < minSum || parsedValue > maxSum) {
      return {
        ok: false,
        error: `Suma imposible con tu número (${mySecret}). Rango válido: ${minSum} a ${maxSum}.`,
      };
    }

    const actualSum = mySecret + oppSecret;
    const isCorrect = parsedValue === actualSum;

    game.history.push({
      turnNumber: game.history.length + 1,
      player: role,
      action: 'GUESS_SUM',
      guessedSum: parsedValue,
      isCorrect,
    });

    game.turn = opponent;
    return { ok: true, isCorrect, game };
  }

  if (actionType === 'DECLARE_OPPONENT') {
    if (parsedValue < 1 || parsedValue > 10) {
      return { ok: false, error: 'El número del rival debe estar entre 1 y 10.' };
    }

    const guessedRight = parsedValue === oppSecret;
    game.status = 'FINISHED';
    game.winner = guessedRight ? role : opponent;
    game.winReason = guessedRight
      ? `${role} declaró ${parsedValue} y acertó el número de ${opponent}.`
      : `${role} declaró ${parsedValue}, pero el número de ${opponent} era ${oppSecret}.`;

    game.history.push({
      turnNumber: game.history.length + 1,
      player: role,
      action: 'DECLARE_OPPONENT',
      declaredNumber: parsedValue,
      isCorrect: guessedRight,
    });

    return { ok: true, guessedRight, game };
  }

  return { ok: false, error: 'Acción inválida. Usa "GUESS_SUM" o "DECLARE_OPPONENT".' };
}

export function getFilteredStateForPlayer(game, role) {
  const validRole = [ROLES.HUMAN, ROLES.AGENT].includes(role) ? role : ROLES.HUMAN;
  const mySecret = game.secrets[validRole];
  const isMyTurn = game.status === 'PLAYING' && game.turn === validRole;

  const availableActions =
    isMyTurn && mySecret !== null
      ? [
          {
            action: 'GUESS_SUM',
            min: mySecret + 1,
            max: mySecret + 10,
            description: 'Adivina si la suma de ambos números secretos es igual a value.',
          },
          {
            action: 'DECLARE_OPPONENT',
            min: 1,
            max: 10,
            description: 'Declara el número secreto del rival. Termina la partida.',
          },
        ]
      : [];

  return {
    status: game.status,
    entryFeeSol: game.entryFeeSol,
    potSol: game.potSol,
    turn: game.turn,
    yourRole: validRole,
    yourSecretNumber: mySecret,
    deposited: {
      human: Boolean(game.deposits[ROLES.HUMAN]),
      agent: Boolean(game.deposits[ROLES.AGENT]),
    },
    committedSecret: {
      human: game.secrets[ROLES.HUMAN] !== null,
      agent: game.secrets[ROLES.AGENT] !== null,
    },
    availableActions,
    history: game.history,
    winner: game.winner,
    winReason: game.winReason,
    // Solo se revelan los números secretos al terminar la partida
    revealedSecrets: game.status === 'FINISHED' ? game.secrets : null,
    payoutTx: game.payoutTx,
  };
}