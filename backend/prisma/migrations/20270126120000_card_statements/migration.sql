CREATE TABLE card_statements (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  amount INTEGER NOT NULL CHECK (amount > 0),
  due_date TEXT NOT NULL,
  matches JSONB NOT NULL CHECK (jsonb_typeof(matches) = 'array'),
  recorded INTEGER NOT NULL CHECK (recorded >= 0),
  debited INTEGER NOT NULL CHECK (debited BETWEEN 0 AND recorded),
  fresh INTEGER NOT NULL CHECK (fresh >= 0 AND fresh <= amount - recorded),
  request_id TEXT NOT NULL,
  payment JSONB,
  UNIQUE(user_id, request_id)
);
CREATE UNIQUE INDEX statement_payment_once ON card_statements(user_id, (payment->>'transactionId'));
CREATE UNIQUE INDEX statement_confirmation_once ON card_statements(user_id, (payment->>'requestId'));

-- Retain confirmation keys across edits, undo and deletion. Only newly created expenses are owned.
CREATE TABLE statement_requests (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  request_id TEXT NOT NULL,
  transaction_id INTEGER UNIQUE,
  PRIMARY KEY (user_id, request_id)
);

-- Keep statement details and confirmation keys off the public Supabase API.
ALTER TABLE card_statements ENABLE ROW LEVEL SECURITY;
ALTER TABLE statement_requests ENABLE ROW LEVEL SECURITY;
