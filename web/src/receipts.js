// One receipt for each answer. A line is printed when the gateway knows it: the tokens and the AI
// cost with the answer, the network fee when the payment is sent, "Paid" when Stellar has it.
import { formatUnits, parseUnits } from './stellar.js';

const PRICED = ['EURC', 'XLM']; // assets with a market price, which the receipt names (FR-19)

export function receipt(record, { feeIsAbove, waits, isOpen }) {
  const paper = document.createElement('details');
  paper.className = 'receipt';
  paper.dataset.id = record.id;
  paper.dataset.state = record.state;
  paper.open = isOpen;

  const head = document.createElement('summary');
  head.append(
    text('span', new Date(record.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })),
    text('span', record.state === 'paid' ? `${record.total} ${record.asset}` : stateName(record, waits)),
  );
  paper.append(head, ...lines(record, { feeIsAbove, waits }));
  return paper;
}

function lines(record, { feeIsAbove, waits }) {
  const isPriced = Boolean(record.tx_hash) || record.state === 'paid';
  const credit = parseUnits(record.fee_credit);
  const fee = parseUnits(record.network_fee) + credit; // the gateway's number is after the credit
  const sum = document.createElement('dl');
  sum.append(
    row('Model', record.model, 'model'),
    ...(record.simulated ? [row('', 'Simulated model', 'aside')] : []),
    row('Tokens in', record.input_tokens),
    row('Tokens out', record.output_tokens),
  );
  if (record.state === 'failed') {
    sum.append(row('No answer', 'not charged', 'total plain'));
    return [sum];
  }
  sum.append(row('AI cost', record.ai_cost, 'ai part'));
  if (feeIsAbove) sum.append(row('Network fee', 'on the receipt above', 'fee part'));
  else if (isPriced) sum.append(row('Network fee', formatUnits(fee), 'fee part'));
  if (isPriced && credit > 0n) sum.append(row('Fee credit', `−${record.fee_credit}`, 'credit part'));
  if (isPriced) {
    sum.append(row(record.state === 'paid' ? 'Total paid' : 'Total', `${record.total} ${record.asset}`, 'total'));
  }

  const notes = [];
  if (record.state !== 'paid') notes.push(text('p', stateName(record, waits), 'state'));
  if (record.state === 'paid' && !feeIsAbove && fee - credit > parseUnits(record.ai_cost)) {
    notes.push(text('p', 'The network fee is more than the AI cost. That is normal for a short answer.', 'note'));
  }
  if (PRICED.includes(record.asset) && record.asset_usd) notes.push(text('p', prices(record), 'note'));
  if (record.explorer_url) notes.push(transaction(record));
  return [sum, ...notes];
}

function stateName(record, waits) {
  if (waits) return 'Waits to be paid together';
  return {
    answered: 'Working out the fee', submitted: 'Payment sent to Stellar', unpaid: 'Not paid yet', failed: 'No answer, not charged',
  }[record.state] ?? record.state;
}

function prices(record) {
  const short = (price) => price.replace(/(\.\d{6})\d+$/, '$1');
  const named = [`1 ${record.asset} = $${short(record.asset_usd)}`];
  // The network fee is paid in XLM, so a receipt in EURC needs that price too.
  if (record.asset !== 'XLM') named.push(`1 XLM = $${short(record.xlm_usd)} for the fee`);
  return `${named.join(', ')}, published at ${new Date(record.rate_time).toLocaleTimeString()}`;
}

function transaction(record) {
  const line = document.createElement('p');
  line.className = 'transaction';
  const anchor = document.createElement('a');
  Object.assign(anchor, { href: record.explorer_url, target: '_blank', rel: 'noreferrer' });
  const hash = document.createElement('code');
  hash.textContent = `${record.tx_hash.slice(0, 6)}…${record.tx_hash.slice(-6)}`;
  anchor.append('See it on Stellar ', hash);
  line.append(anchor);
  return line;
}

function row(name, value, kind = '') {
  const line = document.createElement('div');
  line.className = `line ${kind}`.trim();
  line.append(text('dt', name), text('dd', String(value)));
  return line;
}

function text(tag, content, kind = '') {
  const element = document.createElement(tag);
  element.textContent = content;
  if (kind) element.className = kind;
  return element;
}
