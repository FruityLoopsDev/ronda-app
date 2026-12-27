'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const Module = require('node:module');

// Mock firebase-admin and ethers before loading serverless handlers
function createMockStore() {
  const store = {
    users: new Map(),
    events: new Map(),
    transactions: new Map(),
    payment_alerts: []
  };

  function makeDocRef(colName, docId) {
    return {
      _col: colName,
      _id: docId,
      async get() {
        const data = store[colName].get(docId);
        return { exists: Boolean(data), data: () => data ? { ...data } : undefined };
      },
      async set(data) {
        store[colName].set(docId, { ...data });
      },
      async update(patch) {
        const cur = store[colName].get(docId) || {};
        store[colName].set(docId, { ...cur, ...patch });
      }
    };
  }

  const db = {
    collection(colName) {
      if (colName === 'payment_alerts') {
        return {
          async add(docData) {
            store.payment_alerts.push(docData);
            return { id: `alert-${store.payment_alerts.length}` };
          }
        };
      }
      return {
        doc(docId) {
          return makeDocRef(colName, docId);
        }
      };
    },
    async runTransaction(fn) {
      const txObj = {
        async get(ref) {
          return ref.get();
        },
        set(ref, data) {
          store[ref._col].set(ref._id, { ...data });
        },
        update(ref, patch) {
          const cur = store[ref._col].get(ref._id) || {};
          store[ref._col].set(ref._id, { ...cur, ...patch });
        }
      };
      return fn(txObj);
    }
  };

  return { store, db };
}

function makeRes() {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) { this.headers[k] = v; },
    status(code) { this.statusCode = code; return this; },
    send(payload) { this.body = payload; return this; },
    json(payload) { this.body = payload; return this; },
    end() { return this; }
  };
  return res;
}

async function runTests() {
  const { store, db } = createMockStore();
  let currentAuthToken = { uid: 'admin-1' };

  const mockAdmin = {
    apps: [{}],
    initializeApp() {},
    firestore: Object.assign(() => db, {
      FieldValue: { serverTimestamp: () => 'SERVER_TS' }
    }),
    auth: () => ({
      async verifyIdToken() {
        return currentAuthToken;
      }
    })
  };

  const mockEthers = {
    ethers: {
      providers: { JsonRpcProvider: function () {} },
      Wallet: function () {},
      Contract: function () {
        return {
          async mint() {
            return {
              hash: '0xabc123',
              async wait() {
                return {
                  transactionHash: '0xrealreceipt123',
                  events: [{ event: 'NFTMinted', args: { tokenId: { toString: () => '42' } } }]
                };
              }
            };
          }
        };
      }
    }
  };

  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'firebase-admin') return mockAdmin;
    if (request === 'ethers') return mockEthers;
    return origLoad.apply(this, arguments);
  };

  try {
    process.env.WOMPI_EVENTS_SECRET = 'test_secret_123';
    process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({ project_id: 'ronda-uno' });
    process.env.POLYGON_RPC = 'https://rpc.example';
    process.env.RELAYER_PRIVATE_KEY = '0x' + '1'.repeat(64);
    process.env.NFT_CONTRACT_ADDRESS = '0x' + '2'.repeat(40);

    const wompiWebhook = require('../functions-vercel/api/wompi-webhook.js');
    const mintNft = require('../functions-vercel/api/mint-nft.js');

    // Seed event and user
    store.events.set('evt1', { price: 55000, venueId: 'venue-a', participants: [] });
    store.users.set('u1', { uid: 'u1', role: 'client', paymentPending: true, nfts: [] });
    store.users.set('admin-a', { uid: 'admin-a', role: 'admin', venueId: 'venue-a' });
    store.users.set('admin-b', { uid: 'admin-b', role: 'admin', venueId: 'venue-b' });
    store.users.set('super-1', { uid: 'super-1', role: 'superadmin' });

    function signWompi(tx, timestamp = 1700000000) {
      const properties = ['transaction.id', 'transaction.status', 'transaction.amount_in_cents'];
      const concat = `${tx.id}${tx.status}${tx.amount_in_cents}${timestamp}${process.env.WOMPI_EVENTS_SECRET}`;
      const checksum = crypto.createHash('sha256').update(concat).digest('hex');
      return {
        event: 'transaction.updated',
        data: { transaction: tx },
        signature: { properties, checksum },
        timestamp
      };
    }

    // 1. Wompi invalid signature -> 401
    {
      const req = { method: 'POST', body: { event: 'transaction.updated', data: { transaction: { id: 'tx1', status: 'APPROVED', reference: 'TICKET-u1-evt1' } }, signature: { properties: [], checksum: 'bad' }, timestamp: 1 } };
      const res = makeRes();
      await wompiWebhook(req, res);
      assert.equal(res.statusCode, 401);
      console.log('PASS [wompi]: rejects invalid signature (401)');
    }

    // 2. Wompi underpaid -> 409 + payment_alerts
    {
      const tx = { id: 'tx-under', status: 'APPROVED', reference: 'TICKET-u1-evt1-1', amount_in_cents: 100000, currency: 'COP', payment_method_type: 'NEQUI' };
      const res = makeRes();
      await wompiWebhook({ method: 'POST', body: signWompi(tx) }, res);
      assert.equal(res.statusCode, 409);
      assert.equal(store.payment_alerts.length, 1);
      console.log('PASS [wompi]: rejects underpaid APPROVED webhook (409)');
    }

    // 3. Wompi VOIDED -> 200 + resets paymentPending
    {
      const tx = { id: 'tx-void', status: 'VOIDED', reference: 'TICKET-u1-evt1-1', amount_in_cents: 5500000, currency: 'COP', payment_method_type: 'CARD' };
      const res = makeRes();
      await wompiWebhook({ method: 'POST', body: signWompi(tx) }, res);
      assert.equal(res.statusCode, 200);
      assert.equal(store.users.get('u1').paymentPending, false);
      console.log('PASS [wompi]: handles VOIDED and resets paymentPending');
    }

    // 4. Wompi APPROVED + Idempotency on duplicate tx.id
    {
      const tx = { id: 'tx-ok-1', status: 'APPROVED', reference: 'TICKET-u1-evt1-1', amount_in_cents: 5500000, currency: 'COP', payment_method_type: 'CARD' };
      const res1 = makeRes();
      await wompiWebhook({ method: 'POST', body: signWompi(tx) }, res1);
      assert.equal(res1.statusCode, 200);
      assert.equal(store.users.get('u1').hasTicket, true);
      assert.equal(store.transactions.has('tx-ok-1'), true);
      assert.deepEqual(store.events.get('evt1').participants, ['u1']);

      const res2 = makeRes();
      await wompiWebhook({ method: 'POST', body: signWompi(tx) }, res2);
      assert.equal(res2.statusCode, 200);
      assert.deepEqual(store.events.get('evt1').participants, ['u1']);
      console.log('PASS [wompi]: APPROVED activates ticket and duplicate tx.id is idempotent');
    }

    // 5. mint-nft missing params -> 400 (not 500)
    {
      currentAuthToken = { uid: 'admin-a' };
      const res = makeRes();
      await mintNft({ method: 'POST', headers: { authorization: 'Bearer tok' }, body: { eventId: 'evt1' } }, res);
      assert.equal(res.statusCode, 400);
      console.log('PASS [mint-nft]: missing params returns 400 cleanly');
    }

    // 6. mint-nft admin from wrong venue -> 403
    {
      currentAuthToken = { uid: 'admin-b' };
      const res = makeRes();
      await mintNft({
        method: 'POST',
        headers: { authorization: 'Bearer tok' },
        body: { eventId: 'evt1', targetUid: 'u1', walletAddress: '0x123', ipfsHash: 'Qm123' }
      }, res);
      assert.equal(res.statusCode, 403);
      console.log('PASS [mint-nft]: admin from different venue is rejected (403)');
    }

    // 7. mint-nft admin from same venue -> 200 + real receipt hash
    {
      currentAuthToken = { uid: 'admin-a' };
      const res = makeRes();
      await mintNft({
        method: 'POST',
        headers: { authorization: 'Bearer tok' },
        body: { eventId: 'evt1', targetUid: 'u1', walletAddress: '0x123', ipfsHash: 'Qm123' }
      }, res);
      assert.equal(res.statusCode, 200);
      assert.equal(res.body.transactionHash, '0xrealreceipt123');
      assert.equal(res.body.tokenId, '42');
      console.log('PASS [mint-nft]: admin from owning venue mints with real receipt hash (200)');
    }

    // 8. mint-nft superadmin -> 200 for any venue
    {
      currentAuthToken = { uid: 'super-1' };
      const res = makeRes();
      await mintNft({
        method: 'POST',
        headers: { authorization: 'Bearer tok' },
        body: { eventId: 'evt1', targetUid: 'u1', walletAddress: '0x123', ipfsHash: 'Qm123' }
      }, res);
      assert.equal(res.statusCode, 200);
      console.log('PASS [mint-nft]: superadmin can mint across venues (200)');
    }

    console.log('\n✅ ALL SERVERLESS SECURITY TESTS PASSED (8/8)');
  } finally {
    Module._load = origLoad;
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
