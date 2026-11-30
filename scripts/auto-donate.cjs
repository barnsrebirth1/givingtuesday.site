// Every 10 minutes: sends $GIVE's unclaimed creator rewards on to GiveDirectly (pump.fun Charity Coin + donate.gg).
// Same as pressing "Donate rewards" on pump.fun. It's permissionless: the wallet in DONATE_KEY only pays the
// network fee (a fraction of a cent), the rewards themselves can only go to the charity.
const { Connection, Keypair, PublicKey, Transaction, ComputeBudgetProgram, sendAndConfirmTransaction } = require("@solana/web3.js");
const { OnlinePumpSdk, PUMP_SDK, DONATION_RELAY_PROGRAM_ID_MAINNET } = require("@pump-fun/pump-sdk");
const bs58 = require("bs58").default || require("bs58");
(async () => {

const MINT = new PublicKey("B35sJ2J4Zfsgjam3bfGJZHndgcWLKPZe3P7F9etxpump");
const DONATION_PDA = new PublicKey("EbGHybg3c2RPvK3PyA2ApBy7ahG12xiTaBuMjCqoEPvN");
const RAW = (process.env.HELIUS_RPC || "").trim();
const RPC = !RAW ? "https://solana-rpc.publicnode.com" : RAW.startsWith("http") ? RAW : "https://mainnet.helius-rpc.com/?api-key=" + RAW;
const KEY = (process.env.DONATE_KEY || "").trim();
if (!KEY) { console.log("No DONATE_KEY secret set, skipping."); return; }
const payer = Keypair.fromSecretKey(KEY.startsWith("[") ? Uint8Array.from(JSON.parse(KEY)) : bs58.decode(KEY));
const conn = new Connection(RPC, "confirmed");
const sdk = new OnlinePumpSdk(conn);

const bal = await conn.getBalance(payer.publicKey);
console.log("Fee wallet", payer.publicKey.toBase58(), "balance", bal / 1e9, "SOL");
if (bal < 3_000_000) { console.log("Fee wallet needs topping up (keep ~0.01 SOL in it)."); return; }

const ixs = [ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 20_000 })];
const min = await sdk.getMinimumDistributableFee(MINT, payer.publicKey);
console.log("Unclaimed", +min.distributableFees / 1e9, "SOL, can distribute:", min.canDistribute);
if (min.canDistribute) {
  const { instructions } = await sdk.buildDistributeCreatorFeesInstructions(MINT, { payer: payer.publicKey });
  ixs.push(...instructions);
}
const pdaInfo = await conn.getAccountInfo(DONATION_PDA);
const pda = PUMP_SDK.decodeDonationFeePda(pdaInfo);
const rent = await conn.getMinimumBalanceForRentExemption(pdaInfo.data.length);
const parked = pdaInfo.lamports - rent;
if (!min.canDistribute && parked < 1_000_000) { console.log("Nothing to donate yet."); return; }
ixs.push(await PUMP_SDK.crankDonationFeePda({ payer: payer.publicKey, mint: MINT, configId: pda.configId, donationRelayProgramId: DONATION_RELAY_PROGRAM_ID_MAINNET }));
const tx = new Transaction().add(...ixs);
const sim = await conn.simulateTransaction(tx, [payer]);
if (sim.value.err) { console.log("Simulation failed:", JSON.stringify(sim.value.err)); console.log((sim.value.logs || []).slice(-15).join("\n")); process.exit(1); }
const sig = await sendAndConfirmTransaction(conn, tx, [payer], { commitment: "confirmed" });
console.log("Donated. https://solscan.io/tx/" + sig);
})().catch((e) => { console.error(e); process.exit(1); });
