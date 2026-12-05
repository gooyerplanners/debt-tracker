import test from 'node:test';
import assert from 'node:assert/strict';
import {initialState,amountInPence,updateBalance,validState} from './model.js';
test('balances track borrowing and repayment independently, using exact pennies',()=>{let s=initialState();s=updateBalance(s,'Flex',amountInPence('1200.25'),'set');s=updateBalance(s,'Lloyd’s',amountInPence('900'),'set');s=updateBalance(s,'Flex',amountInPence('200'),'pay');s=updateBalance(s,'Klarna',amountInPence('30.10'),'add');assert.equal(s.balances.Flex,100025);assert.equal(s.balances['Lloyd’s'],90000);assert.equal(s.balances.Klarna,3010);assert.equal(s.history.length,4);assert.equal(s.history[0].before,0);assert.ok(validState(s));});
test('rejects overpayment and malformed amounts',()=>{assert.throws(()=>updateBalance(initialState(),'Flex',20000,'pay'),/more than/);for(const value of ['-1','1.001','NaN','1e3','0','Infinity'])assert.throws(()=>amountInPence(value));assert.equal(amountInPence('0.29'),29);});
test('full repayment and zero balance are supported',()=>{let s=updateBalance(initialState(),'Flex',20000,'set');s=updateBalance(s,'Flex',20000,'pay');assert.equal(s.balances.Flex,0);assert.equal(s.history[0].before,20000);assert.ok(validState(updateBalance(s,'Klarna',0,'set')));});
test('invalid backup data is rejected',()=>{assert.equal(validState({balances:{},history:[]}),false);const s=initialState();s.history=[{category:'Flex',amount:2}];assert.equal(validState(s),false);});

test('custom debts preserve existing balances and support repayments, borrowing and backups', async () => {
  const {createAccount, migrateState, accountNames} = await import('./model.js');
  const old = updateBalance(initialState(), 'Flex', 12345, 'set');
  let s = createAccount(migrateState(JSON.parse(JSON.stringify(old))), 'Energy bill', 8000);
  assert.equal(s.balances.Flex, 12345);
  assert.deepEqual(s.history.slice(1), old.history);
  s = updateBalance(s, 'Energy bill', 1000, 'pay');
  s = updateBalance(s, 'Energy bill', 250, 'add');
  assert.equal(s.balances['Energy bill'], 7250);
  assert.equal(accountNames(s).reduce((sum, name) => sum + s.balances[name], 0), 19595);
  assert.ok(validState(migrateState(JSON.parse(JSON.stringify(s)))));
  assert.throws(() => updateBalance(s, 'Energy bill', 7251, 'pay'), /more than/);
  assert.ok(validState(createAccount(s, 'Rent', 0)));
  for (const name of ['', ' ', 'flex', 'Energy bill', '__proto__', 'constructor', 'x'.repeat(61)]) assert.throws(() => createAccount(s, name, 1));
  for (const amount of [-1, 0.5, NaN, Infinity]) assert.throws(() => createAccount(s, 'Rent', amount));
});

test('legacy Plana balances and activity migrate without losing custom accounts', async () => {
  const {migrateState, createAccount} = await import('./model.js');
  let s = createAccount(updateBalance(initialState(), 'Klarna', 500, 'set'), 'Council tax', 900);
  s.balances.Plana = s.balances.Klarna;
  delete s.balances.Klarna;
  s.history = s.history.map(h => h.category === 'Klarna' ? {...h, category: 'Plana'} : h);
  const migrated = migrateState(s);
  assert.equal(migrated.balances.Klarna, 500);
  assert.equal(migrated.balances['Council tax'], 900);
  assert.equal(migrated.history[1].category, 'Klarna');
  assert.ok(validState(migrated));
});

test('spending allocations use exact pennies and survive debt updates and backups', async () => {
  const {adjustBudget, createBudget, migrateState} = await import('./model.js');
  let s = adjustBudget({...initialState(), budgets: [{id:'groceries',name:'Groceries',icon:'🛒',remaining:0,allocated:0}]}, 'groceries', 18320, 'add');
  s = adjustBudget(s, 'groceries', 320, 'remove');
  assert.equal(s.budgets[0].remaining, 18000);
  s = adjustBudget(s, 'groceries', 1000, 'add');
  assert.equal(s.budgets[0].remaining, 19000);
  assert.equal(s.budgets[0].allocated, 19320);
  assert.throws(() => adjustBudget(s, 'groceries', 19001, 'remove'), /more than/);
  for (const n of [0, -1, 0.1, Infinity]) assert.throws(() => adjustBudget(s, 'groceries', n, 'add'));
  s = createBudget(s, 'Travel', 5000, '🚌');
  assert.throws(() => createBudget(s, 'travel', 5000), /already exists/);
  const budgets = s.budgets;
  s = updateBalance(s, 'Flex', 100, 'add');
  assert.deepEqual(s.budgets, budgets);
  assert.equal(s.balances.Flex, 100);
  assert.ok(validState(migrateState(JSON.parse(JSON.stringify(s)))));
  assert.ok(validState(initialState()));
  assert.equal(validState({...s, budgets: [{id: 'bad', remaining: -1}]}), false);
});


test('allocation edits preserve money and deletion persists without affecting debts', async () => {
  const {createBudget, editBudget, deleteBudget, initialBudgets} = await import('./model.js');
  assert.deepEqual(initialBudgets(), []);
  let s = createBudget(initialState(), 'Example', 18320, '🛒');
  const id = s.budgets[0].id;
  s = editBudget(s, id, 'Transport', '🚆');
  assert.deepEqual(s.budgets[0], {id, name:'Transport', icon:'🚆', remaining:18320, allocated:18320});
  assert.throws(() => editBudget(s, id, 'Transport', 'abc'), /emoji/);
  s = editBudget(s, id, 'Family', '👨‍👩‍👧‍👦');
  assert.ok(validState(JSON.parse(JSON.stringify(s))));
  s = deleteBudget(s, id);
  assert.deepEqual(s.budgets, []);
  assert.equal(s.balances.Flex, 0);
  assert.ok(validState(s));
});

test('sub-budget spending reduces the main budget and preserves sibling pots', async () => {
  const { createBudget, adjustBudget, deleteBudget, unassignedBudget, mainBudgets } = await import('./model.js');
  let state = createBudget(initialState(), 'Main', 150000);
  const main = state.budgets[0];
  state = createBudget(state, 'Manchester', 25000, '⚽', main.id);
  state = createBudget(state, 'Bills', 50000, '🧾', main.id);
  const [, manchester, bills] = state.budgets;
  assert.equal(unassignedBudget(state.budgets, main), 75000);
  assert.throws(() => createBudget(state, 'Too much', 75001, '🧾', main.id), /unassigned/);
  assert.throws(() => createBudget(state, 'Too deep', 100, '🧾', manchester.id), /main budget/);
  assert.throws(() => adjustBudget(state, main.id, 75001, 'remove'), /unassigned/);
  assert.throws(() => adjustBudget(state, manchester.id, 25001, 'remove'), /remaining/);

  state = adjustBudget(state, manchester.id, 15559, 'remove');
  assert.deepEqual(state.budgets.map(b => b.remaining), [134441, 9441, 50000]);
  assert.equal(state.budgets[2], bills);
  assert.deepEqual(mainBudgets(state.budgets).map(b => b.remaining), [134441]);
  state = adjustBudget(state, manchester.id, 1000, 'add');
  assert.deepEqual(state.budgets.map(b => b.remaining), [134441, 10441, 50000]);
  assert.equal(unassignedBudget(state.budgets, state.budgets[0]), 74000);
  assert.ok(validState(JSON.parse(JSON.stringify(state))));
  assert.equal(validState({...state, budgets: state.budgets.slice(1)}), false);
  state = deleteBudget(state, manchester.id);
  assert.equal(state.budgets[0].remaining, 134441);
  assert.equal(unassignedBudget(state.budgets, state.budgets[0]), 84441);
  assert.deepEqual(deleteBudget(state, main.id).budgets, []);
});

test('budget transfers rebalance allocations without recording spending', async () => {
  const { createBudget, adjustBudget, transferBudget, unassignedBudget } = await import('./model.js');
  let state = createBudget(initialState(), 'Main', 75000);
  const [main] = state.budgets;
  state = createBudget(state, 'Bills', 50000, '🧾', main.id);
  state = createBudget(state, 'Manchester', 25000, '⚽', main.id);
  const [, bills, manchester] = state.budgets;
  state = adjustBudget(state, bills.id, 5000, 'remove');
  assert.throws(() => transferBudget(state, main.id, manchester.id, 1), /available/);
  assert.throws(() => transferBudget(state, bills.id, manchester.id, 45001), /available/);
  assert.throws(() => transferBudget(state, bills.id, bills.id, 1), /different/);
  state = transferBudget(state, bills.id, manchester.id, 10000);
  assert.deepEqual(state.budgets.map(b => [b.remaining, b.allocated]), [[70000, 75000], [35000, 40000], [35000, 35000]]);
  assert.deepEqual(state.budgets.slice(1).map(b => b.startingAmount), [50000, 25000]);
  state = transferBudget(state, manchester.id, main.id, 2000);
  assert.equal(unassignedBudget(state.budgets, state.budgets[0]), 2000);
  state = transferBudget(state, main.id, bills.id, 2000);
  assert.equal(unassignedBudget(state.budgets, state.budgets[0]), 0);

  state = createBudget(state, 'Other main', 10000);
  const other = state.budgets.at(-1);
  state = createBudget(state, 'Other pot', 5000, '🧾', other.id);
  state = transferBudget(state, bills.id, state.budgets.at(-1).id, 2000);
  assert.deepEqual(state.budgets.map(b => b.remaining), [68000, 35000, 33000, 12000, 7000]);
  assert.ok(validState(JSON.parse(JSON.stringify(state))));
});
