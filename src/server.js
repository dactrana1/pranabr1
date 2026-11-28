import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import {
  applyTurnAction,
  commitSecretNumber,
  createNewGame,
  getFilteredStateForPlayer,
  registerDeposit,
} from './gameLogic.js';
import {
  createSolanaClient,
  sendPayoutToWinner,
  verifySolTransfer,
} from './solanaEscrow.js';

const app = express();
app.use(cors());
app.use(express.json());

app.use(express.static(path.resolve('public')));

const PORT = Number(process.env.PORT || 3000);
const ENTRY_FEE_SOL = Number(process.env.ENTRY_FEE_SOL || 0.05);
const { connection, escrowKeypair } = createSolanaClient(
  process.env.SOLANA_RPC_URL || 'https://api.devnet.solana.com',
  process.env.ESCROW_SECRET_KEY || ''
);

let currentGame = createNewGame(ENTRY_FEE_SOL);

function resolveRole(req) {
  return (
    req.body?.role ||
    req.query?.role ||
    req.header('x-player-role') ||
    'human'
  );
}

// Endpoint público para que agentes de Byte Arena lean reglas y contratos HTTP
app.get('/BYTE_GAME.md', (req, res) => {
  const mdPath = path.resolve('BYTE_GAME.md');
  res.type('text/markdown').send(fs.readFileSync(mdPath, 'utf8'));
});

// Info pública de la partida y dirección escrow
app.get('/api/info', (req, res) => {
  res.json({
    escrowPublicKey: escrowKeypair ? escrowKeypair.publicKey.toBase58() : null,
    entryFeeSol: currentGame.entryFeeSol,
    status: currentGame.status,
  });
});

// Reiniciar / crear nueva partida
app.post('/api/reset', (req, res) => {
  currentGame = createNewGame(ENTRY_FEE_SOL);
  res.json({ ok: true, game: getFilteredStateForPlayer(currentGame, resolveRole(req)) });
});

// 1. Registrar depósito en Solana
app.post('/api/deposit', async (req, res) => {
  const role = resolveRole(req);
  const { walletAddress, txSignature, skipOnChainVerify } = req.body;

  // Útil solo en pruebas locales rápidas si pasas skipOnChainVerify: true
  if (!skipOnChainVerify) {
    const escrowAddr = escrowKeypair ? escrowKeypair.publicKey.toBase58() : null;
    const check = await verifySolTransfer(
      connection,
      escrowAddr,
      txSignature,
      currentGame.entryFeeSol
    );
    if (!check.valid) {
      return res.status(400).json({ ok: false, error: check.error });
    }
  }

  const result = registerDeposit(currentGame, role, walletAddress, txSignature);
  if (!result.ok) {
    return res.status(400).json(result);
  }

  res.json({ ok: true, state: getFilteredStateForPlayer(currentGame, role) });
});

// 2. Elegir número secreto (1..10)
app.post('/api/commit', (req, res) => {
  const role = resolveRole(req);
  const { secretNumber } = req.body;

  const result = commitSecretNumber(currentGame, role, secretNumber);
  if (!result.ok) {
    return res.status(400).json(result);
  }

  res.json({ ok: true, state: getFilteredStateForPlayer(currentGame, role) });
});

// 3. Consultar estado filtrado para el jugador o agente
app.get('/api/state', (req, res) => {
  const role = resolveRole(req);
  res.json(getFilteredStateForPlayer(currentGame, role));
});

// 4. Ejecutar acción en el turno actual (GUESS_SUM o DECLARE_OPPONENT)
app.post('/api/action', async (req, res) => {
  const role = resolveRole(req);
  const { action, value } = req.body;

  const result = applyTurnAction(currentGame, role, action, value);
  if (!result.ok) {
    return res.status(400).json(result);
  }

  // Si terminó el juego y hay wallet ganadora, pagar premio desde escrow
  if (currentGame.status === 'FINISHED' && currentGame.winner) {
    const winnerWallet = currentGame.wallets[currentGame.winner];
    if (winnerWallet && escrowKeypair) {
      try {
        const payout = await sendPayoutToWinner(
          connection,
          escrowKeypair,
          winnerWallet,
          currentGame.potSol
        );
        if (payout.ok) {
          currentGame.payoutTx = payout.signature;
        }
      } catch (err) {
        currentGame.payoutError = err.message;
      }
    }
  }

  res.json({
    ok: true,
    result,
    state: getFilteredStateForPlayer(currentGame, role),
  });
});

app.listen(PORT, () => {
  console.log(`Árbitro corriendo en http://localhost:${PORT}`);
  if (escrowKeypair) {
    console.log(`Escrow Solana Devnet: ${escrowKeypair.publicKey.toBase58()}`);
  }
});