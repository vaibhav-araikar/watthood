import test from 'node:test';
import assert from 'node:assert/strict';
import { paymentFixture } from '../scripts/paymentFixture.mjs';
import { buildTestInvoice, buildTestPosting, buildTestAttempt } from '../src/utils/paymentBilling.js';
import { BillingTerms, Invoice, InvoicePosting, PaymentAttempt } from '../src/models/paymentFoundation.model.js';

function rows() {
  const { booking, session, terms } = paymentFixture();
  const snapshot = new BillingTerms(terms);
  const invoice = new Invoice(buildTestInvoice(booking, session, snapshot));
  return [snapshot, invoice, new InvoicePosting(buildTestPosting(invoice)),
    new PaymentAttempt(buildTestAttempt(invoice, 'b'.repeat(32)))];
}

test('Hydrate and validate four test models with explicit values', async () => {
  for (const row of rows()) {
    await row.validate();
    const hydrated = row.constructor.hydrate(row.toObject());
    await hydrated.validate();
    assert.equal(hydrated.mode, 'test');
    assert.equal(hydrated.currency, 'INR');
    assert.equal(hydrated.isNew, false);
  }
});

test('Require explicit test mode and reject undeclared fields', async () => {
  for (const row of rows()) {
    const Model = row.constructor;
    assert.throws(() => new Model({ ...row.toObject(), secret: 'invalid' }), /strict mode/);
    for (const mode of [undefined, 'live']) {
      await assert.rejects(new Model({ ...row.toObject(), mode }).validate());
    }
  }
});

test('Reject string amounts, booleans, negatives and unsafe integers', async () => {
  const [, invoice, , attempt] = rows();
  for (const value of ['16800', true, -1, 3.5, Number.MAX_SAFE_INTEGER + 1]) {
    await assert.rejects(new Invoice({ ...invoice.toObject(), totalPaise: value }).validate());
    await assert.rejects(new PaymentAttempt({ ...attempt.toObject(), amountPaise: value }).validate());
  }
});

test('Decline modified totals, unbalanced postings and invalid checkout intents', async () => {
  const [, invoice, posting, attempt] = rows();
  for (const key of ['platformFeePaise', 'electricityCostPaise', 'feeTaxPaise', 'totalPaise']) {
    await assert.rejects(new Invoice({ ...invoice.toObject(), [key]: invoice[key] + 1 }).validate());
  }
  posting.hostCreditPaise--;
  await assert.rejects(posting.validate(), /Unbalanced/);
  for (const invalid of [{ amountPaise: 0 }, { provider: 'live' }, { operationId: 'short' }]) {
    await assert.rejects(new PaymentAttempt({ ...attempt.toObject(), ...invalid }).validate());
  }
});

test('Guard existing snapshots against document and query rewrites', async () => {
  for (const row of rows()) {
    const Model = row.constructor;
    const previous = Model.hydrate(row.toObject());
    await assert.rejects(previous.save(), /Append-only/);
    await assert.rejects(previous.deleteOne(), /Append-only/);
    await assert.rejects(Model.updateOne({}, { $set: { currency: 'INR' } }).exec(), /Append-only/);
    await assert.rejects(Model.findOneAndReplace({}, row.toObject()).exec(), /Append-only/);
    await assert.rejects(Model.deleteMany({}).exec(), /Append-only/);
    await assert.rejects(Model.bulkWrite([{ deleteMany: { filter: {} } }]), /Append-only/);
  }
});

test('Declare unique billing and attempt keys', () => {
  for (const [Model, keys] of [[BillingTerms, ['bookingId']], [Invoice, ['sessionId', 'bookingId', 'termsId']],
    [PaymentAttempt, ['mode,provider,operationId']], [InvoicePosting, ['invoiceId,kind']]]) {
    const unique = Model.schema.indexes().filter(([, options]) => options.unique);
    assert.deepEqual(unique.map(([fields]) => Object.keys(fields).join(',')), keys);
  }
});
