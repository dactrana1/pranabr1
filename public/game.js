import {
  Connection,
  PublicKey,
  Transaction,
  SystemProgram,
  LAMPORTS_PER_SOL,
} from 'https://esm.sh/@solana/web3.js@1.95.0';

const API_BASE = window.location.origin;
const DEVNET_RPC = 'https://api.devnet.solana.com';

let walletPubkey = null;
let gameInfo = { escrowPublicKey: null, entryFeeSol: 0.05 };
let latestState = null;

const btnConnect = document.getElementById('btnConnect');
const btnDeposit = document.getElementById('btnDeposit');
const btnReset = document.getElementById('btnReset');
const btnCommit = document.getElementById('btnCommit');
const btnGuessSum = document.getElementById('btnGuessSum');
const btnDeclare = document.getElementById('btnDeclare');
const walletStatus = document.getElementById('walletStatus');
const secretInput = document.getElementById('secretInput');
const actionValueInput = document.getElementById('actionValueInput');

async function fetchInfo() {
  const res = await fetch(`${API_BASE}/api/info`);
  gameInfo = await res.json();
  btnDeposit.textContent = `Depositar (${gameInfo.entryFeeSol} SOL)`;
}

async function fetchState() {
  const res = await fetch(`${API_BASE}/api/state?role=human`);
  latestState = await res.json();
}

btnConnect.addEventListener('click', async () => {
  const provider = window.solana || window.phantom?.solana;
  if (!provider?.isPhantom) {
    alert('Instala o abre Phantom Wallet en tu navegador.');
    return;
  }
  const resp = await provider.connect();
  walletPubkey = resp.publicKey.toBase58();
  walletStatus.textContent = `Wallet: ${walletPubkey.slice(0, 6)}...${walletPubkey.slice(-4)}`;
  btnDeposit.disabled = false;
});

btnDeposit.addEventListener('click', async () => {
  try {
    if (!walletPubkey || !gameInfo.escrowPublicKey) return;
    const provider = window.solana || window.phantom?.solana;
    const connection = new Connection(DEVNET_RPC, 'confirmed');

    const tx = new Transaction().add(
      SystemProgram.transfer({
        fromPubkey: new PublicKey(walletPubkey),
        toPubkey: new PublicKey(gameInfo.escrowPublicKey),
        lamports: Math.round(gameInfo.entryFeeSol * LAMPORTS_PER_SOL),
      })
    );

    tx.feePayer = new PublicKey(walletPubkey);
    const { blockhash } = await connection.getLatestBlockhash();
    tx.recentBlockhash = blockhash;

    const signed = await provider.signTransaction(tx);
    const txSignature = await connection.sendRawTransaction(signed.serialize());
    await connection.confirmTransaction(txSignature, 'confirmed');

    const res = await fetch(`${API_BASE}/api/deposit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        role: 'human',
        walletAddress: walletPubkey,
        txSignature,
      }),
    });
    const data = await res.json();
    if (!data.ok) alert(data.error);
    await fetchState();
  } catch (err) {
    alert(`Error en depósito: ${err.message}`);
  }
});

btnCommit.addEventListener('click', async () => {
  const res = await fetch(`${API_BASE}/api/commit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      role: 'human',
      secretNumber: Number(secretInput.value),
    }),
  });
  const data = await res.json();
  if (!data.ok) alert(data.error);
  await fetchState();
});

btnGuessSum.addEventListener('click', async () => {
  const res = await fetch(`${API_BASE}/api/action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      role: 'human',
      action: 'GUESS_SUM',
      value: Number(actionValueInput.value),
    }),
  });
  const data = await res.json();
  if (!data.ok) alert(data.error);
  await fetchState();
});

btnDeclare.addEventListener('click', async () => {
  const res = await fetch(`${API_BASE}/api/action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      role: 'human',
      action: 'DECLARE_OPPONENT',
      value: Number(actionValueInput.value),
    }),
  });
  const data = await res.json();
  if (!data.ok) alert(data.error);
  await fetchState();
});

btnReset.addEventListener('click', async () => {
  await fetch(`${API_BASE}/api/reset`, { method: 'POST' });
  await fetchState();
});

class DuelScene extends Phaser.Scene {
  constructor() {
    super('DuelScene');
  }

  create() {
    this.add.rectangle(450, 240, 880, 450, 0x1e293b).setStrokeStyle(2, 0x334155);
    this.statusText = this.add.text(30, 25, 'Cargando árbitro...', { fontSize: '20px', color: '#38bdf8' });
    this.potText = this.add.text(30, 58, 'Pozo: 0 SOL', { fontSize: '18px', color: '#fbbf24' });
    this.secretText = this.add.text(30, 90, 'Tu número secreto: -', { fontSize: '18px', color: '#a7f3d0' });
    this.turnText = this.add.text(30, 122, 'Turno: -', { fontSize: '18px', color: '#f8fafc' });
    this.historyText = this.add.text(30, 165, 'Historial:', {
      fontSize: '15px',
      color: '#cbd5e1',
      wordWrap: { width: 820 },
    });

    this.time.addEvent({
      delay: 1500,
      loop: true,
      callback: async () => {
        await fetchState();
        this.renderGameState();
      },
    });
  }

  renderGameState() {
    if (!latestState) return;
    this.statusText.setText(`Estado: ${latestState.status}`);
    this.potText.setText(`Pozo acumulado: ${latestState.potSol} SOL`);
    this.secretText.setText(
      `Tu número secreto: ${latestState.yourSecretNumber ?? 'No elegido'}`
    );

    let turnLine = `Turno actual: ${latestState.turn}`;
    if (latestState.status === 'FINISHED') {
      turnLine = `Ganador: ${latestState.winner} — ${latestState.winReason}`;
    }
    this.turnText.setText(turnLine);

    const lines = (latestState.history || []).map((h) => {
      if (h.action === 'GUESS_SUM') {
        return `#${h.turnNumber} [${h.player}] Suma ${h.guessedSum} -> ${h.isCorrect ? 'CORRECTA' : 'INCORRECTA'}`;
      }
      return `#${h.turnNumber} [${h.player}] Declara rival ${h.declaredNumber} -> ${h.isCorrect ? 'ACERTÓ' : 'FALLÓ'}`;
    });

    this.historyText.setText(`Historial:\n${lines.join('\n') || 'Sin jugadas aún.'}`);
  }
}

await fetchInfo();
await fetchState();

new Phaser.Game({
  type: Phaser.AUTO,
  width: 900,
  height: 480,
  parent: 'phaser-container',
  backgroundColor: '#0f172a',
  scene: DuelScene,
});