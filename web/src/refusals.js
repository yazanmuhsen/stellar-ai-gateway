// What the page says when a question is refused: what happened, and what to do next (NFR-6). The
// gateway sends a code and a sentence. The page knows more, such as a cancel made in this browser.
import { shortAmount } from './meter.js';

export const SESSION_ENDED = 'Your session has ended. Sign in again to go on. Your limit on Stellar and your receipts are still there.';

const NOT_ASKED = 'Refused, nothing charged';

/**
 * `known`: { asset, isDaily, limit, canGetFunds }, where `limit` is what this browser remembers of
 * it. Returns { title, text, tag, actions }, where the actions name what the page can do.
 */
export function explainRefusal({ code, message }, known) {
  const explain = {
    insufficient_permission: tooLittleLimit,
    insufficient_balance: tooLittleMoney,
    unpaid_balance: earlierUnpaid,
    request_too_large: () => ({
      title: 'Your question is too long.',
      text: 'It is larger than 16 KB, which is the most the gateway takes. Shorten it and ask again.',
      tag: NOT_ASKED,
      actions: ['question'],
    }),
    previous_charge_pending: () => ({
      title: 'Your earlier question is not finished yet.',
      text: 'It is still being answered or paid. Wait a few seconds and ask again.',
      tag: NOT_ASKED,
      actions: ['again'],
    }),
    provider_error: () => ({
      title: 'The model gave no answer.',
      text: 'You were not charged. Ask again, or choose another model.',
      tag: 'No answer, nothing charged',
      actions: ['again', 'model'],
    }),
    stellar_unavailable: () => ({
      title: 'Stellar testnet cannot be reached.',
      text: 'Without it, the gateway cannot read your limit, so it did not ask the model. Try again in a minute.',
      tag: NOT_ASKED,
      actions: ['again'],
    }),
    price_unavailable: () => ({
      title: `There is no recent price for ${known.asset} that we can trust.`,
      text: 'So the gateway did not ask the model. Try again in a few minutes, or pay in dollars.',
      tag: NOT_ASKED,
      actions: ['dollars', 'again'],
    }),
  }[code];
  return explain ? explain(message, known) : { title: message, actions: [] };
}

/** The payment came after the answer, and Stellar did not make it. */
export function explainUnpaid({ error, ai_cost: cost, asset }) {
  const owed = `It cost ${shortAmount(cost)} ${asset} plus the network fee. The gateway collects it before it answers your next question.`;
  if (error === 'stellar_unavailable') {
    return { title: 'Stellar could not be reached, so this answer is not paid yet.', text: `${owed} Ask again in a minute.`, actions: ['again'] };
  }
  if (error === 'expired') {
    return { title: 'The payment did not get through on Stellar.', text: `${owed} Ask again to repeat it.`, actions: ['again'] };
  }
  return {
    title: 'Stellar refused the payment for this answer.',
    text: `Your limit or your balance no longer covers it. ${owed} Set your limit again to go on.`,
    tag: 'Refused by Stellar',
    actions: ['limit'],
  };
}

function tooLittleLimit(message, { asset, isDaily, limit }) {
  const [left, most] = amounts(message);
  const isEmpty = Number(left) === 0;
  const next = { tag: NOT_ASKED, actions: ['limit'] };
  if (!isEmpty) {
    return {
      ...next,
      title: 'Your limit is too low for this question.',
      text: `Your limit has ${left} ${asset} left, and this question could cost up to ${most}. Raise your limit, or ask something shorter.`,
      actions: ['limit', 'question'],
    };
  }
  if (limit?.cancelled) {
    return {
      ...next, title: 'You cancelled access.', text: 'So the gateway can take nothing, and it did not ask the model. Set a new limit to ask again.',
    };
  }
  if (limit?.until < Date.now()) {
    return { ...next, title: 'Your limit has ended.', text: 'The days that you chose are over. Set a new limit to ask again.' };
  }
  if (limit) {
    return {
      ...next,
      title: 'Your limit is used up.',
      text: `Stellar lets the gateway take nothing more${isDaily ? ' for now' : ''}. Raise your limit to ask again.`,
    };
  }
  return { ...next, title: 'You have no limit yet.', text: `Set one first. This question could cost up to ${most} ${asset}.` };
}

/** The gateway's sentence names what is owed, between the colon and the full stop. */
function earlierUnpaid(message, { canGetFunds }) {
  const [, owed] = message.match(/: (.+?)\. /) ?? [];
  const isLost = message.includes('did not get through'); // not the user's fault
  return {
    title: 'An earlier answer is not paid yet.',
    text: `${owed ? `You owe ${owed}. ` : ''}${isLost
      ? 'The payment did not get through on Stellar. Ask again to repeat it.'
      : 'Set your limit again, make sure that you hold enough, and ask again.'} The gateway collects this first.`,
    tag: 'Refused until it is paid',
    actions: isLost ? ['again'] : ['limit', ...(canGetFunds ? ['funds'] : [])],
  };
}

function tooLittleMoney(message, { asset, canGetFunds }) {
  const [held, most] = amounts(message);
  return {
    title: 'There is not enough money for this question.',
    text: `Your account holds ${held} ${asset}, and this question could cost up to ${most}. Add ${asset}, or ask something shorter.`,
    tag: NOT_ASKED,
    actions: [...(canGetFunds ? ['funds'] : []), 'question'],
  };
}

/** The first two amounts in the gateway's sentence: what there is, and the highest cost. */
function amounts(message) {
  return (message.match(/\d+\.\d{7}/g) ?? ['0.0000000', '0.0000000']).map(shortAmount);
}
