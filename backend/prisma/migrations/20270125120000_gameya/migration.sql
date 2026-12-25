CREATE TABLE gameyas (
  plan_id INTEGER PRIMARY KEY REFERENCES installment_plans(id) ON DELETE CASCADE ON UPDATE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  frequency TEXT NOT NULL CHECK (frequency IN ('monthly','weekly')),
  expected_gross INTEGER CHECK (expected_gross > 0),
  turn_date TEXT,
  completed_gross INTEGER CHECK (completed_gross >= 0),
  request_id TEXT NOT NULL,
  UNIQUE(user_id,request_id)
);

CREATE TABLE gameya_payouts (
  id SERIAL PRIMARY KEY,
  plan_id INTEGER NOT NULL REFERENCES gameyas(plan_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  date TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount >= 0),
  spending_channel_id INTEGER REFERENCES spending_channels(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  withheld_row_id INTEGER UNIQUE REFERENCES scheduled_installments(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  withheld_amount INTEGER NOT NULL,
  request_id TEXT NOT NULL,
  UNIQUE(user_id,request_id),
  CHECK ((withheld_row_id IS NULL AND withheld_amount = 0) OR (withheld_row_id IS NOT NULL AND withheld_amount > 0))
);

-- Only the backend should access financial records through the owning role.
ALTER TABLE gameyas ENABLE ROW LEVEL SECURITY;
ALTER TABLE gameya_payouts ENABLE ROW LEVEL SECURITY;
