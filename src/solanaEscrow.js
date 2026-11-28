import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  sendAndConfirmTransaction,
} from '@solana/web3.js';

export function createSolanaClient(rpcUrl, secretKeyJson) {
  const connection = new Connection(rpcUrl, 'confirmed');
  let escrowKeypair = null;

  try {
    const parsed = JSON.parse(secretKeyJson);
    if (Array.isArray(parsed) && parsed.length === 64) {
      escrowKeypair = Keypair.fromSecretKey(Uint8Array.from(parsed));
    }
  } catch {
    escrowKeypair = null;
  }

  return { connection, escrowKeypair };
}

export async function verifySolTransfer(connection, escrowPublicKeyStr, txSignature, expectedSol) {
  if (!escrowPublicKeyStr) {
    return { valid: false, error: 'No hay ESCROW_SECRET_KEY configurada en .env.' };
  }

  const parsedTx = await connection.getParsedTransaction(txSignature, {
    commitment: 'confirmed',
    maxSupportedTransactionVersion: 0,
  });

  if (!parsedTx || parsedTx.meta?.err) {
    return { valid: false, error: 'Transacción no encontrada o fallida en Solana.' };
  }

  const expectedLamports = Math.round(expectedSol * LAMPORTS_PER_SOL);
  const instructions = parsedTx.transaction.message.instructions || [];

  const matched = instructions.some((ix) => {
    if (ix.program === 'system' && ix.parsed?.type === 'transfer') {
      const info = ix.parsed.info;
      return (
        info.destination === escrowPublicKeyStr &&
        Number(info.lamports) >= expectedLamports
      );
    }
    return false;
  });

  if (!matched) {
    return {
      valid: false,
      error: `La transacción no transfirió al menos ${expectedSol} SOL a ${escrowPublicKeyStr}.`,
    };
  }

  return { valid: true };
}

export async function sendPayoutToWinner(connection, escrowKeypair, winnerWalletStr, amountSol) {
  if (!escrowKeypair) {
    return { ok: false, error: 'Escrow keypair no configurado para enviar el premio.' };
  }
  if (!winnerWalletStr || amountSol <= 0) {
    return { ok: false, error: 'Wallet ganadora o monto inválido.' };
  }

  const toPubkey = new PublicKey(winnerWalletStr);
  const lamports = Math.round(amountSol * LAMPORTS_PER_SOL);

  const transaction = new Transaction().add(
    SystemProgram.transfer({
      fromPubkey: escrowKeypair.publicKey,
      toPubkey,
      lamports,
    })
  );

  const signature = await sendAndConfirmTransaction(connection, transaction, [escrowKeypair]);
  return { ok: true, signature };
}