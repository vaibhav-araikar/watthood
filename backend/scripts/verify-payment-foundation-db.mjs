import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { paymentFixture } from './paymentFixture.mjs';
import { buildTestInvoice, buildTestPosting, buildTestAttempt } from '../src/utils/paymentBilling.js';
import { BillingTerms, Invoice, InvoicePosting, PaymentAttempt } from '../src/models/paymentFoundation.model.js';

const name = 'wh_test_bill_' + randomBytes(10).toString('hex');
const uri = process.env.WATTHOOD_TEST_MONGO_URI;
let created = false;
let stage = 'environment';

async function concurrentInsert(Model, data) {
  const result = await Promise.allSettled([Model.create({ ...data }), Model.create({ ...data })]);
  assert.equal(result.filter(item => item.status === 'fulfilled').length, 1);
  assert.equal(result.find(item => item.status === 'rejected').reason.code, 11000);
  return result.find(item => item.status === 'fulfilled').value;
}

try {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.match(uri, /^mongodb(\+srv)?:\/\//);
  stage = 'isolated database connection';
  await mongoose.connect(uri, {
    dbName: name, autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 15000
  });
  const db = mongoose.connection.db;
  assert.equal(db.databaseName, name);
  assert.match(name, /^wh_test_bill_[a-f0-9]{20}$/);
  assert.equal((await db.listCollections({}, { nameOnly: true }).toArray()).length, 0);
  created = true;
  stage = 'collection and index creation';
  for (const Model of [BillingTerms, Invoice, InvoicePosting, PaymentAttempt]) {
    await Model.createCollection();
    await Model.createIndexes();
    const indexes = await Model.collection.indexes();
    for (const [key, options] of Model.schema.indexes()) {
      assert.ok(indexes.some(index => JSON.stringify(index.key) === JSON.stringify(key) &&
        !!index.unique === !!options.unique));
    }
  }
  console.log('PASS: Billing collection indexes verified in isolated MongoDB');
  stage = 'terms and invoice uniqueness';
  const { booking, session, terms } = paymentFixture();
  const saved = await BillingTerms.create(terms);
  await assert.rejects(BillingTerms.create({ ...terms, _id: new mongoose.Types.ObjectId() }),
    error => error.code === 11000);
  const draft = buildTestInvoice(booking, session, saved);
  const invoice = await concurrentInsert(Invoice, draft);
  const hydrated = await Invoice.findById(invoice._id);
  await hydrated.validate();
  assert.equal(hydrated.totalPaise, 16800);
  await assert.rejects(Invoice.updateOne({ _id: invoice._id }, { $set: { totalPaise: 1 } }), /Append-only/);
  assert.equal((await Invoice.findById(invoice._id).lean()).totalPaise, 16800);
  console.log('PASS: One agreed snapshot and one invoice under concurrent insertion');
  stage = 'posting and fake attempt uniqueness';
  const posting = await concurrentInsert(InvoicePosting, buildTestPosting(hydrated));
  assert.equal(posting.hostCreditPaise, 16000);
  const attempt = await concurrentInsert(PaymentAttempt, buildTestAttempt(hydrated, randomBytes(16).toString('hex')));
  assert.equal(attempt.amountPaise, posting.receivableDebitPaise);
  assert.equal(await InvoicePosting.countDocuments({}), 1);
  assert.equal(await PaymentAttempt.countDocuments({}), 1);
  console.log('PASS: Duplicate posting and fake operation ID rejected');
  stage = 'transaction rollback (requires replica set or sharded cluster)';
  const other = paymentFixture();
  const secondTerms = await BillingTerms.create(other.terms);
  const secondDraft = buildTestInvoice(other.booking, other.session, secondTerms);
  const abort = new Error('Synthetic rollback');
  await assert.rejects(mongoose.connection.transaction(async transaction => {
    const [issued] = await Invoice.create([secondDraft], { session: transaction });
    await InvoicePosting.create([buildTestPosting(issued)], { session: transaction });
    assert.equal(await InvoicePosting.countDocuments({}).session(transaction), 2);
    throw abort;
  }), error => error === abort);
  assert.equal(await Invoice.countDocuments({}), 1);
  assert.equal(await InvoicePosting.countDocuments({}), 1);
  console.log('PASS: Forced rollback removed both invoice and posting');
} catch (error) {
  // Do not echo driver errors or URI credentials.
  console.error('FAIL: Payment foundation at ' + stage + ' (' +
    (Number.isInteger(error.code) ? 'code ' + error.code : error.name) + ')');
  process.exitCode = 1;
} finally {
  try {
    if (created) {
      const db = mongoose.connection.db;
      assert.equal(db.databaseName, name);
      assert.match(name, /^wh_test_bill_[a-f0-9]{20}$/);
      assert.equal(await db.dropDatabase(), true);
      console.log('PASS: Temporary billing database removed');
    }
  } catch {
    console.error('Cleanup failed. Check only the temporary database ' + name);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}
